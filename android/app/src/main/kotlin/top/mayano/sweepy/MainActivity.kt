package top.mayano.sweepy

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.pm.PackageInfoCompat
import androidx.core.graphics.Insets
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import top.mayano.sweepy.core.JsonCodec
import top.mayano.sweepy.core.buildSafeReleaseUrl
import java.io.ByteArrayInputStream
import java.net.URI
import java.util.Locale
import kotlin.math.round

class MainActivity : ComponentActivity() {
    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var firstPaintReady = false
    private var initialLoadComplete = false
    private var backInFlight = false
    @Volatile private var activityResumed = false
    private var notifPromptedThisSession = false
    @Volatile private var currentWebViewUrl: String? = null
    private var insetTopCssPx = 0f
    private var insetRightCssPx = 0f
    private var insetBottomCssPx = 0f
    private var insetLeftCssPx = 0f

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            SweepyForegroundService.syncState(this)
        }
    }

    private val saveJsonLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri: Uri? -> writePendingExport(uri) }

    private val updateConfirmLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { _ ->
        SweepyApplication.withRuntime(this) { rt ->
            rt.updater.onConfirmActivityReturned()
        }
    }

    internal fun launchUpdateConfirmIntent(intent: Intent): Boolean {
        if (!activityResumed || isFinishing || isDestroyed) return false
        return runCatching {
            if ((intent.flags and Intent.FLAG_ACTIVITY_NEW_TASK) == 0) {
                updateConfirmLauncher.launch(intent)
            } else {
                startActivity(intent)
            }
            true
        }.getOrDefault(false)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        val splashStartMs = SystemClock.uptimeMillis()
        splashScreen.setKeepOnScreenCondition {
            !firstPaintReady && (SystemClock.uptimeMillis() - splashStartMs) < SPLASH_MAX_HOLD_MS
        }
        splashScreen.setOnExitAnimationListener { provider ->
            provider.remove()
        }
        configureEdgeToEdgeChrome()
        super.onCreate(savedInstanceState)

        SweepyApplication.ensureRuntimeAsync(this)

        val initialBg = if (savedInstanceState == null) SPLASH_BG_COLOR else BG_COLOR
        webView = createWebView(initialBg)
        val upgraded = clearWebViewCacheIfUpgraded(webView)
        initialLoadComplete = !upgraded && savedInstanceState != null
        container = FrameLayout(this).apply {
            setBackgroundColor(initialBg)
            layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
            addView(webView)
        }
        ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
            handleWindowInsets(view, insets)
        }
        setContentView(container)
        ViewCompat.requestApplyInsets(container)

        restoreOrLoadWebView(if (upgraded) null else savedInstanceState)
        registerBackNavigation()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyDarkSystemBars()
        if (::container.isInitialized) {
            ViewCompat.requestApplyInsets(container)
        }
    }

    override fun onResume() {
        super.onResume()
        activityResumed = true
        backInFlight = false
        if (::webView.isInitialized) webView.onResume()
        SweepyApplication.setAutomationStartedHandler(this, this) {
            if (activityResumed && !isFinishing && !isDestroyed) {
                requestNotificationsIfNeeded()
            }
        }
        SweepyForegroundService.syncState(this)
        if (runtimeIfReady()?.engine?.automationRunning == true) {
            requestNotificationsIfNeeded()
        }
        SweepyApplication.withRuntime(this) { rt ->
            if (activityResumed && !isFinishing && !isDestroyed) {
                rt.updater.onActivityResumed(this)
            }
        }
    }

    override fun onPause() {
        activityResumed = false
        runtimeIfReady()?.updater?.onActivityPaused(this)
        SweepyApplication.clearAutomationStartedHandler(this, this)
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        activityResumed = false
        currentWebViewUrl = null
        runtimeIfReady()?.updater?.onActivityPaused(this)
        SweepyApplication.clearAutomationStartedHandler(this, this)
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.removeJavascriptInterface("SweepyAndroid")
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        val serverUrl = runtimeIfReady()?.server?.url
        if (::webView.isInitialized && serverUrl != null) {
            outState.putString(STATE_SERVER_URL, serverUrl)
            webView.saveState(outState)
        }
    }

    private fun runtimeIfReady(): SweepyRuntime? = SweepyApplication.runtimeIfReady(this)

    private fun clearWebViewCacheIfUpgraded(view: WebView): Boolean {
        val prefs = getSharedPreferences(WEBVIEW_META_PREFS, MODE_PRIVATE)
        val pkgInfo = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, 0)
            }
        }.getOrNull() ?: return false
        val stamp = "${PackageInfoCompat.getLongVersionCode(pkgInfo)}:${pkgInfo.lastUpdateTime}"
        val prev = prefs.getString(KEY_LAST_APK_STAMP, null)
        if (prev == stamp) return false
        view.clearCache(true)
        prefs.edit().putString(KEY_LAST_APK_STAMP, stamp).apply()
        return true
    }

    private fun isLoopbackWebUrl(url: String?, expectedPort: Int): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = runCatching { URI(url) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase(Locale.US)
        if (scheme != "http") return false
        if (!uri.rawUserInfo.isNullOrEmpty()) return false
        val host = uri.host?.lowercase(Locale.US) ?: return false
        if (host.endsWith(".")) return false
        return (host == "127.0.0.1" || host == "localhost") &&
            uri.port == expectedPort
    }

    private fun isSafeBridgeCaller(requireForeground: Boolean): Boolean {
        val rt = runtimeIfReady() ?: return false
        if (isFinishing || isDestroyed || !::webView.isInitialized) return false
        if (requireForeground && !activityResumed) return false
        val url = if (Looper.myLooper() == Looper.getMainLooper()) webView.url else currentWebViewUrl
        return isLoopbackWebUrl(url, rt.server.port)
    }

    private fun configureEdgeToEdgeChrome() {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        applyDarkSystemBars()
    }

    private fun applyDarkSystemBars() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    private fun handleWindowInsets(view: View, insets: WindowInsetsCompat): WindowInsetsCompat {
        val safeBars = insets.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
        val imeVisible = imeInsets.bottom > 0
        val imeBottom = if (imeVisible) imeInsets.bottom else 0

        if (view.paddingLeft != 0 || view.paddingTop != 0 || view.paddingRight != 0 || view.paddingBottom != imeBottom) {
            view.setPadding(0, 0, 0, imeBottom)
        }

        val density = resources.displayMetrics.density.coerceAtLeast(1f)
        insetTopCssPx = safeBars.top / density
        insetRightCssPx = safeBars.right / density
        insetBottomCssPx = if (imeVisible) 0f else safeBars.bottom / density
        insetLeftCssPx = safeBars.left / density
        injectAndroidInsets()

        val forwarded = WindowInsetsCompat.Builder(insets)
            .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        if (imeVisible) {
            val navBars = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            forwarded.setInsets(
                WindowInsetsCompat.Type.navigationBars(),
                Insets.of(navBars.left, navBars.top, navBars.right, 0),
            )
            forwarded.setInsets(
                WindowInsetsCompat.Type.displayCutout(),
                Insets.of(cutout.left, cutout.top, cutout.right, 0),
            )
        }
        return forwarded.build()
    }

    private fun injectAndroidInsets(target: WebView? = if (::webView.isInitialized) webView else null) {
        val view = target ?: return
        if (isFinishing || isDestroyed) return
        val top = formatCssPx(insetTopCssPx)
        val right = formatCssPx(insetRightCssPx)
        val bottom = formatCssPx(insetBottomCssPx)
        val left = formatCssPx(insetLeftCssPx)
        val script = "(function(){var r=document.documentElement;if(!r)return;" +
            "r.style.setProperty('--android-inset-top','$top');" +
            "r.style.setProperty('--android-inset-right','$right');" +
            "r.style.setProperty('--android-inset-bottom','$bottom');" +
            "r.style.setProperty('--android-inset-left','$left');})();"
        view.evaluateJavascript(script, null)
    }

    private fun formatCssPx(value: Float): String {
        val rounded = round(value * 100f) / 100f
        return if (rounded == 0f) "0px" else String.format(Locale.US, "%.2fpx", rounded)
    }

    private fun createWebView(initialBgColor: Int): WebView {
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        WebView.setWebContentsDebuggingEnabled(isDebuggable)

        return WebView(this).also { view ->
            view.setBackgroundColor(initialBgColor)
            view.overScrollMode = View.OVER_SCROLL_NEVER
            view.layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
            configureWebSettings(view.settings)
            view.addJavascriptInterface(AndroidJsBridge(), "SweepyAndroid")
            view.webViewClient = LoopbackWebClient()
            if (isDebuggable) {
                view.webChromeClient = object : WebChromeClient() {
                    override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                        if (consoleMessage != null) {
                            val msg = "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})"
                            when (consoleMessage.messageLevel()) {
                                ConsoleMessage.MessageLevel.ERROR -> Log.e(LOG_TAG, msg)
                                ConsoleMessage.MessageLevel.WARNING -> Log.w(LOG_TAG, msg)
                                else -> Log.d(LOG_TAG, msg)
                            }
                        }
                        return true
                    }
                }
            }
            view.setDownloadListener { url, _, _, _, _ ->
                val serverUrl = runtimeIfReady()?.server?.url
                if (serverUrl != null && url.startsWith(serverUrl) && "/api/career/final-turn-export" in url) {
                    launchExportPicker()
                } else if (serverUrl != null && url.startsWith(serverUrl) && "/api/export/veterans" in url) {
                    launchVeteransExportPicker()
                } else {
                    openExternalUri(Uri.parse(url))
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebSettings(settings: WebSettings) {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.setSupportMultipleWindows(false)
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.isAlgorithmicDarkeningAllowed = false
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            @Suppress("DEPRECATION")
            settings.forceDark = WebSettings.FORCE_DARK_OFF
        }
    }

    private fun restoreOrLoadWebView(savedInstanceState: Bundle?) {
        val savedUrl = savedInstanceState?.getString(STATE_SERVER_URL)
        val savedBundle = savedInstanceState?.let { Bundle(it) }
        SweepyApplication.withRuntime(this) { rt ->
            if (isFinishing || isDestroyed || !::webView.isInitialized) return@withRuntime
            val restored = savedBundle != null &&
                savedUrl == rt.server.url &&
                webView.restoreState(savedBundle) != null
            if (restored) {
                currentWebViewUrl = webView.url ?: savedUrl
                firstPaintReady = true
                injectAndroidInsets()
            } else {
                currentWebViewUrl = rt.server.url
                webView.loadUrl(rt.server.url)
            }
        }
    }

    private fun recreateWebViewAfterCrash(crashed: WebView) {
        crashed.removeJavascriptInterface("SweepyAndroid")
        (crashed.parent as? ViewGroup)?.removeView(crashed)
        crashed.destroy()
        if (isFinishing || isDestroyed || !::container.isInitialized) return

        initialLoadComplete = true
        val fresh = createWebView(BG_COLOR)
        webView = fresh
        container.setBackgroundColor(BG_COLOR)
        container.addView(fresh)
        ViewCompat.requestApplyInsets(container)

        SweepyApplication.withRuntime(this) { rt ->
            if (!isFinishing && !isDestroyed && ::webView.isInitialized && webView === fresh) {
                currentWebViewUrl = rt.server.url
                fresh.loadUrl(rt.server.url)
            }
        }
    }

    private fun registerBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (backInFlight) return
                    if (!::webView.isInitialized) {
                        moveTaskToBack(true)
                        return
                    }
                    backInFlight = true
                    val activeWebView = webView
                    activeWebView.evaluateJavascript(BACK_DISMISS_JS) { handled ->
                        backInFlight = false
                        if (isFinishing || isDestroyed) return@evaluateJavascript
                        if (handled != "true") {
                            val automationRunning = runtimeIfReady()?.engine?.automationRunning == true
                            when {
                                ::webView.isInitialized && webView === activeWebView && webView.canGoBack() -> webView.goBack()
                                automationRunning -> moveTaskToBack(true)
                                else -> moveTaskToBack(true)
                            }
                        }
                    }
                }
            },
        )
    }

    private inner class LoopbackWebClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            if (request == null || !request.method.equals("GET", ignoreCase = true)) return null
            val uri = request.url ?: return null
            val rt = runtimeIfReady() ?: return null
            val host = uri.host?.lowercase(Locale.US)
            if ((host != "127.0.0.1" && host != "localhost") || uri.port != rt.server.port) return null
            val path = uri.path ?: return null
            val resolved: Pair<String, String> = when {
                path == "/sweepy3.webp" -> "sweepy3.webp" to "image/webp"
                path == "/sweepy-gm.webp" -> "sweepy-gm.webp" to "image/webp"
                path == "/sweepy-gl.webp" -> "sweepy-gl.webp" to "image/webp"
                path == "/sweepy2.png" || path == "/favicon.ico" -> "sweepy2.png" to "image/png"
                path.startsWith("/assets/parent/races/") -> {
                    val f = path.substring(21)
                    if (!SAFE_ASSET_NAME_RE.matches(f) || ".." in f || !f.endsWith(".webp")) return null
                    "assets/parent/races/$f" to "image/webp"
                }
                path.startsWith("/assets/parent/icons/") -> {
                    val f = path.substring(21)
                    if (!SAFE_ASSET_NAME_RE.matches(f) || ".." in f || !f.endsWith(".webp")) return null
                    "assets/parent/icons/$f" to "image/webp"
                }
                path.startsWith("/assets/sweepy_art/") -> {
                    val f = path.substring(19)
                    if (!SAFE_ASSET_NAME_RE.matches(f) || ".." in f || !f.endsWith(".webp")) return null
                    "assets/sweepy_art/$f" to "image/webp"
                }
                path.startsWith("/fonts/") -> {
                    val f = path.substring(7)
                    if (!SAFE_ASSET_NAME_RE.matches(f) || ".." in f || !f.endsWith(".woff2")) return null
                    "fonts/$f" to "font/woff2"
                }
                path.startsWith("/chara/") -> {
                    val f = path.substring(7)
                    if (!SAFE_ASSET_NAME_RE.matches(f) || ".." in f || !f.endsWith(".png")) return null
                    "chara/$f" to "image/png"
                }
                else -> return null
            }
            val bytes = rt.engine.assets.readBytes(resolved.first) ?: return null
            return WebResourceResponse(
                resolved.second,
                null,
                200,
                "OK",
                STATIC_ASSET_HEADERS,
                ByteArrayInputStream(bytes),
            )
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
            val uri = request?.url ?: return false
            val host = uri.host?.lowercase(Locale.US)
            val scheme = uri.scheme?.lowercase(Locale.US)
            val localPort = runtimeIfReady()?.server?.port
            val isLocalServer = localPort != null &&
                (scheme == "http" || scheme == "https") &&
                (host == "127.0.0.1" || host == "localhost") &&
                uri.port == localPort
            if (isLocalServer) return false
            openExternalUri(uri)
            return true
        }

        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
            super.onPageStarted(view, url, favicon)
            if (view == null || !::webView.isInitialized || view !== webView) return
            currentWebViewUrl = url
        }

        override fun onPageCommitVisible(view: WebView?, url: String?) {
            super.onPageCommitVisible(view, url)
            if (view == null || !::webView.isInitialized || view !== webView) return
            currentWebViewUrl = url
            firstPaintReady = true
            injectAndroidInsets(view)
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            super.onPageFinished(view, url)
            if (view == null || !::webView.isInitialized || view !== webView) return
            currentWebViewUrl = url
            firstPaintReady = true
            if (!initialLoadComplete) {
                initialLoadComplete = true
                view.setBackgroundColor(BG_COLOR)
                if (::container.isInitialized) {
                    container.setBackgroundColor(BG_COLOR)
                }
            }
            injectAndroidInsets(view)
        }

        override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
            if (view == null || !::webView.isInitialized || view !== webView) {
                return true
            }
            backInFlight = false
            firstPaintReady = true
            recreateWebViewAfterCrash(view)
            return true
        }
    }

    private fun openExternalUri(uri: Uri) {
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return
        if (scheme !in EXTERNAL_SCHEMES) return
        val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
        }
    }

    private fun launchVeteransExportPicker() {
        val rt = runtimeIfReady() ?: return
        rt.ioExecutor.execute {
            val exp = runCatching { rt.engine.veteransExport(refresh = false) }.getOrNull() ?: return@execute
            val name = sanitizeExportName(exp["filename"]?.toString())
            val bytes = JsonCodec.encodePretty(exp["json"]).toByteArray(Charsets.UTF_8)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                rt.pendingExport = PendingExport(name, bytes)
                try {
                    saveJsonLauncher.launch(name)
                } catch (_: ActivityNotFoundException) {
                    rt.pendingExport = null
                    Toast.makeText(this, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun launchExportPicker(filenameOverride: String? = null, rawJsonText: String? = null) {
        val rt = runtimeIfReady() ?: return
        rt.ioExecutor.execute {
            val resolved = if (!rawJsonText.isNullOrBlank()) {
                sanitizeExportName(filenameOverride) to rawJsonText
            } else {
                val exp = runCatching { rt.engine.finalTurnExport() }.getOrNull() ?: return@execute
                sanitizeExportName(exp["filename"]?.toString()) to JsonCodec.encodePretty(exp["json"])
            }
            val bytes = resolved.second.toByteArray(Charsets.UTF_8)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                rt.pendingExport = PendingExport(resolved.first, bytes)
                try {
                    saveJsonLauncher.launch(resolved.first)
                } catch (_: ActivityNotFoundException) {
                    rt.pendingExport = null
                    Toast.makeText(this, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun writePendingExport(uri: Uri?) {
        val rt = runtimeIfReady() ?: return
        val pending = rt.pendingExport
        rt.pendingExport = null
        if (uri == null || pending == null) return
        val bytes = pending.bytes
        val name = pending.name

        rt.ioExecutor.execute {
            val saved = runCatching {
                val out = contentResolver.openOutputStream(uri) ?: error("Unable to open destination")
                out.use { stream ->
                    stream.write(bytes)
                    stream.flush()
                }
            }.isSuccess
            runOnUiThread {
                val msg = if (saved) getString(R.string.msg_export_saved, name) else getString(R.string.msg_export_failed)
                Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun sanitizeExportName(raw: String?): String {
        val cleaned = (raw ?: "umadump.json").replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "umadump.json" }
        return if (cleaned.endsWith(".json")) cleaned else "$cleaned.json"
    }

    private fun requestNotificationsIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (notifPromptedThisSession) return
        if (isFinishing || isDestroyed) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            return
        }
        notifPromptedThisSession = true
        notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    internal inner class AndroidJsBridge {
        @JavascriptInterface
        fun saveJson(filename: String?, jsonText: String?) {
            if (!isSafeBridgeCaller(requireForeground = true)) return
            if (!jsonText.isNullOrBlank()) {
                launchExportPicker(filenameOverride = filename, rawJsonText = jsonText)
            }
        }

        @JavascriptInterface
        fun requestNotifications() {
            runOnUiThread {
                if (isSafeBridgeCaller(requireForeground = true)) {
                    requestNotificationsIfNeeded()
                }
            }
        }

        @JavascriptInterface
        fun getBridgeToken(): String {
            val rt = runtimeIfReady() ?: return ""
            if (!isSafeBridgeCaller(requireForeground = false)) return ""
            return rt.bridgeToken
        }

        @JavascriptInterface
        fun openUnknownSourcesSettings() {
            runOnUiThread {
                if (!isSafeBridgeCaller(requireForeground = true)) return@runOnUiThread
                val updater = runtimeIfReady()?.updater
                updater?.markPendingPermissionGrant()
                val intent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName"),
                )
                try {
                    startActivity(intent)
                } catch (_: Exception) {
                    updater?.rollbackPendingPermissionGrant()
                    Toast.makeText(this@MainActivity, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun openLatestReleasePage() {
            runOnUiThread {
                if (!isSafeBridgeCaller(requireForeground = true)) return@runOnUiThread
                val tag = runtimeIfReady()?.engine?.verifiedLatestReleaseTag()
                val safeUrl = buildSafeReleaseUrl(tag)
                val uri = Uri.parse(safeUrl)
                if (uri.scheme == "https" && uri.host == "github.com") {
                    openExternalUri(uri)
                }
            }
        }
    }

    companion object {
        private const val LOG_TAG = "SweepyWebView"
        private const val STATE_SERVER_URL = "sweepyServerUrl"
        private const val WEBVIEW_META_PREFS = "sweepy_webview_meta"
        private const val KEY_LAST_APK_STAMP = "last_apk_stamp"
        private const val SPLASH_MAX_HOLD_MS = 1200L
        private const val BG_COLOR = 0xFF0A0709.toInt()
        private const val SPLASH_BG_COLOR = 0xFF910028.toInt()
        private const val BACK_DISMISS_JS =
            "(function(){try{return typeof window.dismissSweepyPanel==='function'?Boolean(window.dismissSweepyPanel()):false;}catch(_){return false;}})()"
        private val EXTERNAL_SCHEMES = setOf("https", "http", "steam")
        private val SAFE_ASSET_NAME_RE = Regex("^[A-Za-z0-9._-]+$")
        private val STATIC_ASSET_HEADERS = mapOf(
            "Cache-Control" to "public, max-age=86400, immutable",
            "X-Content-Type-Options" to "nosniff",
            "Cross-Origin-Resource-Policy" to "same-origin",
        )
    }
}

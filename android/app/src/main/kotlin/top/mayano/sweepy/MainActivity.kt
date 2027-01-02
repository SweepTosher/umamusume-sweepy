package top.mayano.sweepy

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import androidx.webkit.WebViewFeature
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.RenderProcessGoneDetail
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
import androidx.core.graphics.Insets
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import top.mayano.sweepy.core.buildSafeReleaseUrl
import java.util.Locale
import kotlin.math.round

class MainActivity : ComponentActivity() {
    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var firstPaintReady = false
    private var bridge: PageBridge? = null
    private var backInFlight = false
    @Volatile private var activityResumed = false
    private var notifPromptedThisSession = false
    private var insetTopCssPx = 0f
    private var insetRightCssPx = 0f
    private var insetBottomCssPx = 0f
    private var insetLeftCssPx = 0f
    private var keyboardVisible = false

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

        val initialBg = if (savedInstanceState == null) SPLASH_BG_COLOR else BG_COLOR
        webView = createWebView(initialBg) ?: return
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

        openPage(webView)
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
        bridge?.close()
        bridge = null
        runtimeIfReady()?.updater?.onActivityPaused(this)
        SweepyApplication.clearAutomationStartedHandler(this, this)
        if (::webView.isInitialized) {
            webView.stopLoading()
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun runtimeIfReady(): SweepyRuntime? = SweepyApplication.runtimeIfReady(this)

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
        val reservedTypes = WindowInsetsCompat.Type.navigationBars() or WindowInsetsCompat.Type.ime()
        val reserved = insets.getInsets(reservedTypes)
        keyboardVisible = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom > 0
        if (view.paddingLeft != reserved.left || view.paddingRight != reserved.right || view.paddingBottom != reserved.bottom) {
            view.setPadding(reserved.left, 0, reserved.right, reserved.bottom)
        }

        val density = resources.displayMetrics.density.coerceAtLeast(1f)
        insetTopCssPx = safeBars.top / density
        insetRightCssPx = (safeBars.right - reserved.right).coerceAtLeast(0) / density
        insetBottomCssPx = (safeBars.bottom - reserved.bottom).coerceAtLeast(0) / density
        insetLeftCssPx = (safeBars.left - reserved.left).coerceAtLeast(0) / density
        injectAndroidInsets()

        return WindowInsetsCompat.Builder(insets)
            .setInsets(reservedTypes, Insets.NONE)
            .build()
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
            "r.style.setProperty('--android-inset-left','$left');" +
            "r.toggleAttribute('data-ime',$keyboardVisible);" +
            "if(typeof syncLoginKeyboardState==='function')syncLoginKeyboardState();})();"
        view.evaluateJavascript(script, null)
    }

    private fun formatCssPx(value: Float): String {
        val rounded = round(value * 100f) / 100f
        return if (rounded == 0f) "0px" else String.format(Locale.US, "%.2fpx", rounded)
    }

    private fun createWebView(initialBgColor: Int): WebView? {
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val candidate = try {
            WebView.setWebContentsDebuggingEnabled(isDebuggable)
            WebView(this)
        } catch (error: RuntimeException) {
            Log.e(LOG_TAG, "WebView unavailable", error)
            showWebViewRecovery()
            return null
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            candidate.destroy()
            showWebViewRecovery()
            return null
        }

        return candidate.also { view ->
            view.setDefaultFocusHighlightEnabled(false)
            view.setBackgroundColor(initialBgColor)
            view.overScrollMode = View.OVER_SCROLL_NEVER
            view.layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
            configureWebSettings(view.settings)
        }
    }

    private fun openPage(view: WebView) {
        SweepyApplication.withRuntime(this, ::showStartupFailure) { runtime ->
            if (isFinishing || isDestroyed || view !== webView) return@withRuntime
            val connection = PageBridge(runtime, ::handleAction)
            bridge = connection
            val page = AppPage(
                this,
                view,
                connection,
                overlayFilesProvider = runtime.catalogStore::overlayFilesForWeb,
                releasesRoot = runtime.catalogStore.releasesDir,
            )
            LegacyPreferences(view, PageClient(page), runtime.store).load()
        }
    }

    private fun showWebViewRecovery() {
        firstPaintReady = true
        AlertDialog.Builder(this)
            .setMessage(R.string.webview_required)
            .setPositiveButton(R.string.webview_settings) { _, _ ->
                try {
                    startActivity(Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
                }
                finish()
            }
            .setNegativeButton(android.R.string.cancel) { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .show()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebSettings(settings: WebSettings) {
        settings.javaScriptEnabled = true
        settings.blockNetworkLoads = true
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

    private fun showStartupFailure() {
        if (isFinishing || isDestroyed) return
        firstPaintReady = true
        AlertDialog.Builder(this)
            .setMessage(R.string.startup_failed)
            .setPositiveButton(R.string.startup_retry) { _, _ ->
                SweepyApplication.retryStartup(this)
                recreate()
            }
            .setNegativeButton(android.R.string.cancel) { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .show()
    }

    private fun recreateWebViewAfterCrash(crashed: WebView) {
        bridge?.close()
        bridge = null
        (crashed.parent as? ViewGroup)?.removeView(crashed)
        crashed.destroy()
        if (isFinishing || isDestroyed || !::container.isInitialized) return

        val fresh = createWebView(BG_COLOR) ?: return
        webView = fresh
        container.setBackgroundColor(BG_COLOR)
        container.addView(fresh)
        ViewCompat.requestApplyInsets(container)

        openPage(fresh)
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
                        if (webView === activeWebView && handled != "true") moveTaskToBack(true)
                    }
                }
            },
        )
    }

    private inner class PageClient(private val page: AppPage) : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
            page.load(request)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.isForMainFrame && request.hasGesture()) openExternalUri(request.url)
            return true
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (view !== webView || url != APP_PAGE || isDestroyed || isFinishing) return
            firstPaintReady = true
            view.clearHistory()
            view.setBackgroundColor(BG_COLOR)
            container.setBackgroundColor(BG_COLOR)
            injectAndroidInsets(view)
            view.evaluateJavascript("Boolean(window.SweepyAndroid && typeof bootstrapSession === 'function')") {
                if (view === webView && it != "true") showWebViewRecovery()
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
            if (request.isForMainFrame && view === webView) showStartupFailure()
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

    private fun handleAction(message: Map<String, Any?>) {
        if (!activityResumed || isFinishing || isDestroyed) return
        val rt = runtimeIfReady() ?: return
        when (message["action"]) {
            "save" -> {
                val text = message["json"] as? String ?: return
                val name = sanitizeExportName(message["filename"] as? String)
                if (rt.pendingExport != null) return
                rt.pendingExport = PendingExport(name, text.toByteArray(Charsets.UTF_8))
                try {
                    saveJsonLauncher.launch(name)
                } catch (_: ActivityNotFoundException) {
                    rt.pendingExport = null
                    Toast.makeText(this, R.string.err_no_external_app, Toast.LENGTH_SHORT).show()
                }
            }
            "release" -> openExternalUri(Uri.parse(buildSafeReleaseUrl(rt.engine.verifiedLatestReleaseTag())))
            "settings" -> {
                rt.updater.markPendingPermissionGrant()
                try {
                    startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
                } catch (_: ActivityNotFoundException) {
                    rt.updater.rollbackPendingPermissionGrant()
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

    companion object {
        private const val LOG_TAG = "SweepyWebView"
        private const val SPLASH_MAX_HOLD_MS = 1200L
        private const val BG_COLOR = 0xFF0A0709.toInt()
        private const val SPLASH_BG_COLOR = 0xFF910028.toInt()
        private const val BACK_DISMISS_JS =
            "(function(){try{return typeof window.dismissSweepyPanel==='function'?Boolean(window.dismissSweepyPanel()):false;}catch(_){return false;}})()"
        private val EXTERNAL_SCHEMES = setOf("https", "http", "steam")
    }
}

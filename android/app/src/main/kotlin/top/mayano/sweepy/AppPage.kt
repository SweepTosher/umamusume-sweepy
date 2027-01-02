package top.mayano.sweepy

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import top.mayano.sweepy.core.CatalogStore
import java.io.ByteArrayInputStream
import java.nio.file.Files
import java.nio.file.Path

internal const val APP_ORIGIN = "https://appassets.androidplatform.net"
internal const val APP_PAGE = "$APP_ORIGIN/index.html"

private class CatalogOverlayPathHandler(
    private val overlayFilesProvider: () -> Map<String, Path>,
    private val releasesRoot: Path,
) : WebViewAssetLoader.PathHandler {
    private val normalizedRoot = releasesRoot.toAbsolutePath().normalize()

    override fun handle(path: String): WebResourceResponse? {
        val clean = path.trimStart('/')
        if (clean.isEmpty() || clean.contains('/') || clean.contains('\\') || clean.contains('\u0000')) {
            return null
        }
        val relPath = "data/$clean"
        if (relPath !in CatalogStore.WEB_OVERLAY_ALLOWLIST) {
            return null
        }
        val candidate = overlayFilesProvider()[relPath] ?: return null
        return try {
            val resolved = candidate.toAbsolutePath().normalize()
            if (!resolved.startsWith(normalizedRoot) || Files.isSymbolicLink(resolved) || !Files.isRegularFile(resolved)) {
                return null
            }
            val realRoot = normalizedRoot.toRealPath()
            val realFile = resolved.toRealPath()
            if (!realFile.startsWith(realRoot)) {
                return null
            }
            WebResourceResponse("application/json", "UTF-8", Files.newInputStream(realFile))
        } catch (_: Exception) {
            null
        }
    }
}

internal class AppPage(
    context: Context,
    webView: WebView,
    bridge: PageBridge,
    overlayFilesProvider: () -> Map<String, Path> = { emptyMap() },
    releasesRoot: Path? = null,
) {
    private val loader = WebViewAssetLoader.Builder().apply {
        if (releasesRoot != null) {
            addPathHandler("/data/", CatalogOverlayPathHandler(overlayFilesProvider, releasesRoot))
        }
        addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(context))
    }.build()
    private val headers = mapOf(
        "Cache-Control" to "no-store",
        "X-Content-Type-Options" to "nosniff",
        "Referrer-Policy" to "no-referrer",
        "Content-Security-Policy" to "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    )

    init {
        WebViewCompat.addWebMessageListener(webView, "SweepyPort", setOf(APP_ORIGIN), bridge)
    }

    fun load(request: WebResourceRequest): WebResourceResponse {
        val url = request.url
        if (request.method == "GET" && (!request.isForMainFrame || url.toString() == APP_PAGE)) {
            loader.shouldInterceptRequest(url)?.let { response ->
                response.responseHeaders = headers
                if (url.path?.endsWith(".js") == true) response.mimeType = "application/javascript"
                return response
            }
        }
        return WebResourceResponse("text/plain", "UTF-8", 404, "Not found", headers, ByteArrayInputStream(byteArrayOf()))
    }
}

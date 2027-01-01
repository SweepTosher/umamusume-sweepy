package top.mayano.sweepy

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import java.io.ByteArrayInputStream

internal const val APP_ORIGIN = "https://appassets.androidplatform.net"
internal const val APP_PAGE = "$APP_ORIGIN/index.html"

internal class AppPage(context: Context, webView: WebView, bridge: PageBridge) {
    private val loader = WebViewAssetLoader.Builder()
        .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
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

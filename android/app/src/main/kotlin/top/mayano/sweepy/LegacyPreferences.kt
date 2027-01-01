package top.mayano.sweepy

import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import top.mayano.sweepy.core.JsonCodec
import top.mayano.sweepy.core.RuntimeStore

internal class LegacyPreferences(
    private val view: WebView,
    private val next: WebViewClient,
    private val store: RuntimeStore,
) : WebViewClient() {
    private val prefs = view.context.getSharedPreferences("sweepy_webview_meta", 0)
    private var saved: String? = null

    fun load() {
        if (prefs.contains("last_apk_stamp")) {
            view.webViewClient = this
            view.loadDataWithBaseURL("http://127.0.0.1:18765/", EMPTY, "text/html", "UTF-8", null)
        } else open()
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean =
        next.onRenderProcessGone(view, detail)

    override fun onPageFinished(webView: WebView, url: String) {
        if (webView.webViewClient !== this) return
        val values = saved
        if (values == null) {
            val backedUp = listOf(
                "sweepy_steam_token" to store.refreshFile,
                "sweepy_brain_key" to store.apiKeyFile,
                "sweepy_device_state" to store.deviceFile,
            ).filter { it.second.toFile().length() > 0 }.map { it.first }
            webView.evaluateJavascript("$READ(${JsonCodec.encode(backedUp)})") { data ->
                if (webView.webViewClient !== this) return@evaluateJavascript
                val valid = runCatching { JsonCodec.decodeMap(data) }.getOrNull()
                if (valid == null) return@evaluateJavascript open()
                saved = JsonCodec.encode(valid)
                webView.loadDataWithBaseURL("$APP_ORIGIN/", EMPTY, "text/html", "UTF-8", null)
            }
        } else {
            webView.evaluateJavascript("""(() => {
                for (const [key, value] of Object.entries($values)) {
                    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
                }
                return true;
            })()""") { result ->
                if (webView.webViewClient !== this) return@evaluateJavascript
                if (result == "true") prefs.edit().remove("last_apk_stamp").apply()
                open()
            }
        }
    }

    private fun open() {
        view.webViewClient = next
        view.loadUrl(APP_PAGE)
    }

    private companion object {
        const val EMPTY = "<!doctype html><meta charset=utf-8>"
        const val READ = """(backedUp => {
            const saved = {};
            for (const key of Object.keys(localStorage)) {
                if (key === "sweepy.uql.saved.v1" || key === "sweepy_daily_tasks" ||
                    key.startsWith("sweepy_parent_min_apt") || key.startsWith("sweepy.veteran.") ||
                    key.startsWith("sweepy_update_")) saved[key] = localStorage.getItem(key);
            }
            for (const key of backedUp) localStorage.removeItem(key);
            return saved;
        })"""
    }
}

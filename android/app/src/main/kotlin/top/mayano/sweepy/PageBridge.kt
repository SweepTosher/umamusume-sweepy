package top.mayano.sweepy

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import okhttp3.Call
import top.mayano.sweepy.core.ApiReply
import top.mayano.sweepy.core.JsonCodec
import java.util.concurrent.ConcurrentHashMap

internal class PageBridge(
    private val runtime: SweepyRuntime,
    private val onAction: (Map<String, Any?>) -> Unit,
) : WebViewCompat.WebMessageListener {
    private val main = Handler(Looper.getMainLooper())
    private val pending = ConcurrentHashMap<Long, Request>()

    private inner class Request(val id: Long, val reply: JavaScriptReplyProxy) {
        @Volatile var call: Call? = null

        fun send(message: Map<String, Any?>, complete: Boolean) {
            val text = JsonCodec.encodeWithNulls(message)
            main.post {
                if (pending[id] !== this) return@post
                if (complete) pending.remove(id)
                reply.postMessage(text)
            }
        }

        fun run(path: String, message: Map<String, Any?>) {
            if (pending[id] !== this && path != "/api/logout" && path != "/api/auth/cancel") return
            val response = try {
                val body = (message["body"] as? String)?.let(JsonCodec::decodeMap).orEmpty()
                runtime.api.request(
                    message["method"] as? String ?: "GET", path, body,
                    fresh = message["fresh"] == true,
                    onCall = {
                        call = it
                        if (pending[id] !== this) it.cancel()
                    },
                    onEvent = { send(mapOf("id" to id, "event" to it), false) },
                )
            } catch (_: IllegalArgumentException) {
                ApiReply.error(400, "Invalid request")
            }
            send(mapOf("id" to id, "status" to response.status, "body" to response.body), true)
        }
    }

    override fun onPostMessage(
        view: WebView, message: WebMessageCompat, sourceOrigin: Uri,
        isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isMainFrame || sourceOrigin.toString() != APP_ORIGIN) return
        val data = message.data ?: return
        val payload = runCatching { JsonCodec.decodeMap(data) }.getOrNull() ?: return
        if (payload["action"] != null) return onAction(payload)
        JsonCodec.asLongOrNull(payload["cancel"])?.let { id ->
            pending.remove(id)?.call?.cancel()
            return
        }
        val id = JsonCodec.asLongOrNull(payload["id"]) ?: return
        val path = payload["path"] as? String ?: return
        val request = Request(id, replyProxy)
        if (pending.putIfAbsent(id, request) != null) return
        val signIn = path.startsWith("/api/auth/") || path == "/api/logout"
        val worker = if (signIn) runtime.signInExecutor else runtime.ioExecutor
        worker.execute { request.run(path, payload) }
    }

    fun close() {
        val requests = pending.values.toList()
        pending.clear()
        requests.forEach { it.call?.cancel() }
    }
}

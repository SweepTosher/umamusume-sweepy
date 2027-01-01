package top.mayano.sweepy.core

import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal class UqlClient(private val store: RuntimeStore, http: OkHttpClient, private val url: String) {
    private val client = http.newBuilder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()
    private val uqlCache = LinkedHashMap<String, Pair<Long, LinkedHashMap<String, Any?>>>()
    private val uqlKeyLastAtMs = LinkedHashMap<String, Long>()

    @Synchronized fun clear() {
        uqlCache.clear()
        uqlKeyLastAtMs.clear()
    }

    private fun uqlCacheKey(payload: Map<String, Any?>): String {
        val p = (payload["prompt"] ?: "").toString().trim().lowercase().replace(Regex("\\s+"), " ")
        val prev = (payload["previous_uql"] ?: "").toString().trim()
        val fb = (payload["feedback"] ?: "").toString().trim().lowercase().replace(Regex("\\s+"), " ")
        return "$p\u0000$prev\u0000$fb"
    }

    private fun uqlTrimResponse(parsed: Map<String, Any?>, cachedOverride: Boolean? = null): LinkedHashMap<String, Any?> = linkedMapOf(
        "ok" to (parsed["ok"] != false),
        "mode" to "uql",
        "valid" to parsed["valid"],
        "refusal" to (parsed["refusal"] == true),
        "uql" to parsed["uql"],
        "answer" to (parsed["answer"] ?: "").toString(),
        "target" to parsed["target"],
        "sort_by" to parsed["sort_by"],
        "cached" to (cachedOverride ?: (parsed["cached"] == true)),
    )

    private fun uqlCacheGet(payload: Map<String, Any?>): LinkedHashMap<String, Any?>? {
        val key = uqlCacheKey(payload)
        val nowMs = System.nanoTime() / 1_000_000L
        synchronized(this) {
            val entry = uqlCache[key] ?: return null
            if (nowMs >= entry.first) {
                uqlCache.remove(key)
                return null
            }
            return LinkedHashMap(entry.second).apply { put("cached", true) }
        }
    }

    private fun uqlCachePut(payload: Map<String, Any?>, parsed: Map<String, Any?>) {
        val uqlStr = (parsed["uql"] ?: "").toString().trim()
        if (parsed["valid"] != true || uqlStr.isEmpty()) return
        val key = uqlCacheKey(payload)
        val nowMs = System.nanoTime() / 1_000_000L
        val trimmed = uqlTrimResponse(parsed, cachedOverride = false)
        synchronized(this) {
            val it = uqlCache.entries.iterator()
            while (it.hasNext()) {
                if (nowMs >= it.next().value.first) it.remove()
            }
            if (uqlCache.size >= 64 && key !in uqlCache) {
                val oldest = uqlCache.entries.minByOrNull { it.value.first }?.key
                if (oldest != null) uqlCache.remove(oldest)
            }
            uqlCache[key] = (nowMs + 3_600_000L) to trimmed
        }
    }

    private fun sha256Hex(raw: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun uqlAcquireKeySlot(): Pair<String, Int> {
        val apiKey = store.loadSettings().apiKey.trim()
        if (apiKey.isEmpty()) return "" to -1
        val kh = sha256Hex(apiKey)
        val nowMs = System.nanoTime() / 1_000_000L
        synchronized(this) {
            val prev = uqlKeyLastAtMs[kh]
            if (prev != null) {
                val elapsed = nowMs - prev
                if (elapsed < 10_000L) {
                    val rem = ((10_000L - elapsed + 999L) / 1000L).toInt().coerceAtLeast(1)
                    return apiKey to rem
                }
            }
            uqlKeyLastAtMs[kh] = nowMs
            if (uqlKeyLastAtMs.size > 64) {
                uqlKeyLastAtMs.entries.removeIf { (nowMs - it.value) >= 60_000L }
            }
        }
        return apiKey to 0
    }

    private fun uqlSyncKeyCooldown(apiKey: String, retryAfter: Int) {
        if (apiKey.isEmpty() || retryAfter <= 0) return
        val kh = sha256Hex(apiKey)
        val nowMs = System.nanoTime() / 1_000_000L
        val clampedMs = (retryAfter.coerceAtMost(10)) * 1000L
        synchronized(this) {
            uqlKeyLastAtMs[kh] = nowMs - (10_000L - clampedMs).coerceAtLeast(0L)
        }
    }

    private fun buildUqlPayload(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        val prompt = (body["prompt"] ?: "").toString().trim()
        if (prompt.isEmpty()) throw IllegalArgumentException("Enter a prompt to translate")
        if (prompt.length > UQL_MAX_PROMPT_CHARS) {
            throw IllegalArgumentException("Prompt exceeds $UQL_MAX_PROMPT_CHARS characters")
        }
        val payload = linkedMapOf<String, Any?>(
            "prompt" to prompt,
            "mode" to "uql",
        )
        val prev = (body["previous_uql"] ?: "").toString().trim()
        if (prev.isNotEmpty()) {
            if (prev.length > UQL_MAX_PREVIOUS_CHARS) {
                throw IllegalArgumentException("Previous UQL exceeds $UQL_MAX_PREVIOUS_CHARS characters")
            }
            payload["previous_uql"] = prev
        }
        val fb = (body["feedback"] ?: "").toString().trim()
        if (fb.isNotEmpty()) {
            if (fb.length > UQL_MAX_FEEDBACK_CHARS) {
                throw IllegalArgumentException("Tweak exceeds $UQL_MAX_FEEDBACK_CHARS characters")
            }
            payload["feedback"] = fb
        }
        return payload
    }

    private fun uqlUpstreamError(code: Int, rawText: String, retryHeader: String = "", apiKey: String = ""): ApiReply {
        val parsed = runCatching { JsonCodec.decodeMap(rawText) }.getOrNull()
        val detail = (parsed?.get("detail") ?: parsed?.get("error") ?: "").toString().trim()
        val errCode = (parsed?.get("error") ?: "").toString().trim()
        var retryAfter = JsonCodec.asInt(parsed?.get("retry_after"), 0)
        if (retryAfter <= 0) retryAfter = retryHeader.trim().toIntOrNull() ?: 0
        return when (code) {
            401 -> ApiReply(401, mapOf(
                "ok" to false,
                "error" to errCode.ifEmpty { "invalid_api_key" },
                "detail" to detail.ifEmpty { "Invalid or revoked API key." },
            ))
            429 -> {
                if (retryAfter > 0 && apiKey.isNotEmpty()) uqlSyncKeyCooldown(apiKey, retryAfter)
                val bodyMap = linkedMapOf<String, Any?>(
                    "ok" to false,
                    "error" to errCode.ifEmpty { "rate_limited" },
                    "detail" to detail.ifEmpty {
                        if (retryAfter > 0) "Wait ${retryAfter}s before your next prompt."
                        else "Slow down. Wait a moment or type raw UQL locally."
                    },
                )
                if (retryAfter > 0) bodyMap["retry_after"] = retryAfter
                ApiReply(429, bodyMap)
            }
            400 -> ApiReply(400, mapOf(
                "ok" to false,
                "error" to "bad_request",
                "detail" to detail.ifEmpty { "Could not understand that query." },
            ))
            503 -> ApiReply(503, mapOf(
                "ok" to false,
                "error" to "uql_busy",
                "detail" to detail.ifEmpty { "UQL translator is busy right now. Try again shortly or type raw UQL locally." },
            ))
            504 -> ApiReply(504, mapOf(
                "ok" to false,
                "error" to "uql_timeout",
                "detail" to detail.ifEmpty { "UQL translation timed out. Try a shorter prompt or raw UQL." },
            ))
            else -> ApiReply(502, mapOf(
                "ok" to false,
                "error" to "uql_upstream",
                "detail" to detail.ifEmpty { "UQL translator error (HTTP $code). Raw UQL still works locally." },
            ))
        }
    }

    private companion object {
        private const val UQL_MAX_PROMPT_CHARS = 512
        private const val UQL_MAX_PREVIOUS_CHARS = 4096
        private const val UQL_MAX_FEEDBACK_CHARS = 400
        private const val UQL_MAX_RESPONSE_BYTES = 256 * 1024
        private const val UQL_USER_AGENT = "Sweepy/2.0"
    }

    fun translate(
        body: Map<String, Any?>,
        stream: Boolean,
        onCall: (Call) -> Unit,
        onEvent: (String) -> Unit,
    ): ApiReply {
        if (!AppConstants.UQL_ENABLED) return ApiReply.error(403, "uql_sealed", "UQL is not available")
        val payload = buildUqlPayload(body)
        uqlCacheGet(payload)?.let { return ApiReply(it) }
        val (key, wait) = uqlAcquireKeySlot()
        if (wait < 0) return ApiReply.error(401, "api_key_required", "Add an API key for natural-language UQL. Raw UQL still works offline.")
        if (wait > 0) return ApiReply(429, mapOf(
            "ok" to false, "error" to "key_rate_limited", "retry_after" to wait,
            "detail" to "Wait ${wait}s before your next prompt.",
        ))
        val request = Request.Builder()
            .url("$url/v1/" + if (stream) "stream" else "query")
            .header("Accept", if (stream) "text/event-stream, application/json" else "application/json")
            .header("Authorization", "Bearer $key")
            .header("User-Agent", UQL_USER_AGENT)
            .post(JsonCodec.encode(payload).toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        val call = client.newCall(request)
        onCall(call)
        return try {
            call.execute().use { response ->
                if (!response.isSuccessful) {
                    val text = response.peekBody(UQL_MAX_RESPONSE_BYTES.toLong()).string()
                    return uqlUpstreamError(response.code, text, response.header("Retry-After").orEmpty(), key)
                }
                val source = response.body.source()
                if (!stream || response.header("Content-Type").orEmpty().startsWith("application/json", true)) {
                    if (source.request(UQL_MAX_RESPONSE_BYTES + 1L)) return ApiReply.error(502, "uql_upstream", "UQL response too large.")
                    val parsed = JsonCodec.decodeMap(source.readUtf8())
                    uqlCachePut(payload, parsed)
                    return ApiReply(uqlTrimResponse(parsed))
                }
                var remaining = UQL_MAX_RESPONSE_BYTES * 2L
                while (!source.exhausted()) {
                    val line = source.readUtf8LineStrict(remaining)
                    remaining -= line.toByteArray().size + 1
                    if (remaining < 0) return ApiReply.error(502, "uql_upstream", "UQL response too large.")
                    if (!line.startsWith("data:")) continue
                    val event = JsonCodec.decodeMap(line.substring(5).trim())
                    when (event["type"]) {
                        "stage" -> continue
                        "done" -> {
                            val result = JsonCodec.asMap(event["response"]) ?: error("Missing UQL result")
                            uqlCachePut(payload, result)
                            onEvent(JsonCodec.encode(mapOf("type" to "done", "response" to uqlTrimResponse(result))))
                            break
                        }
                        else -> onEvent(JsonCodec.encode(event))
                    }
                }
                ApiReply(emptyMap())
            }
        } catch (_: SocketTimeoutException) {
            ApiReply.error(504, "uql_timeout", "UQL translation timed out. Try a shorter prompt or raw UQL.")
        } catch (_: Exception) {
            ApiReply.error(502, "uql_offline", "Could not reach UQL translator. Raw UQL still works offline.")
        }
    }
}

package top.mayano.sweepy.core

import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.Closeable
import java.nio.file.Path
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.util.Collections
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.ceil

class StateRecoveryException(
    message: String,
    val code: Int? = null,
    val endpoint: String? = null,
    val ambiguous: Boolean = false,
    val recovery: String? = null,
    cause: Throwable? = null,
) : RuntimeException(message, cause)

data class RecoveryPolicy(
    val retryReadOnly: Boolean = false,
    val retryEndpoints: Set<String> = emptySet(),
    val ticketRefresh: Boolean = false,
    val recovery: String = "raise",
    val maxRetries: Int = 0,
)

class UmaClient(
    private val http: OkHttpClient,
    val udidStr: String,
    val deviceId: String,
    val deviceName: String,
    val graphicsDevice: String,
    val ipAddress: String,
    val platformOs: String,
    @Volatile var viewerId: Long,
    @Volatile var authKeyHex: String,
    @Volatile var steamId: String,
    @Volatile var steamTicket: String,
    @Volatile var appVer: String,
    @Volatile var resVer: String,
    @Volatile var provider: SteamTicketProvider?,
    val timing: TimingDna?,
) : Closeable {
    private val callLock = ReentrantLock()
    private val closeLock = Object()
    @Volatile private var closed: Boolean = false
    private var activeCall: Call? = null
    @Volatile private var retryNotBeforeSec = Double.NEGATIVE_INFINITY
    @Volatile private var lastResponseMonoMs: Long = 0L
    @Volatile private var serverTimeSec: Double = 0.0
    @Volatile private var serverTimeMonoSec: Double = 0.0
    private var consecutiveLoginFailures: Int = 0
    private var consecutiveLoginRcFailures: Int = 0
    private var lastLoginFailureSec: Double = 0.0
    private var inLogin: Boolean = false
    var onDeviceStateUpdated: ((DeviceStateRecord) -> Unit)? = null
    private var deviceStatePath: Path? = null
    private val rpcHttp: OkHttpClient = http.newBuilder()
        .callTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    val unityVer = DEFAULT_UNITY_VER
    val locale = DeviceIdentity.DEFAULT_LOCALE

    @Volatile var sid: ByteArray = ByteArray(16)
    @Volatile var lastResponseHeader: ByteArray? = null
    @Volatile var currentScenarioId: Int? = null
    @Volatile var apiPrefix: String? = null
    @Volatile var lastRawCallMonoMs: Long = 0L
        internal set

    var deviceState: DeviceStateRecord? = null
    val cachedLoadData = LinkedHashMap<String, Any?>()
    val tpInfo = LinkedHashMap<String, Any?>()
    val coinInfo = LinkedHashMap<String, Any?>()
    val itemMap: MutableMap<Int, Int> = Collections.synchronizedMap(LinkedHashMap<Int, Int>())

    fun retryAfterSeconds(): Double {
        val rem = retryNotBeforeSec - System.nanoTime() / 1e9
        return if (rem > 0.0) rem else 0.0
    }

    fun serverTimeNow(): Double {
        val base = serverTimeSec
        val mono = serverTimeMonoSec
        if (base > 0.0 && mono > 0.0) {
            val elapsed = maxOf(0.0, System.nanoTime() / 1e9 - mono)
            return base + elapsed
        }
        return System.currentTimeMillis() / 1000.0
    }

    private fun updateServerTime(dh: Map<String, Any?>) {
        val raw = dh["servertime"] ?: return
        if (raw is Boolean) return
        val ts = when (raw) {
            is Number -> raw.toDouble()
            is String -> raw.trim().toDoubleOrNull()
            else -> null
        } ?: return
        if (ts.isFinite() && ts > 0.0) {
            serverTimeSec = ts
            serverTimeMonoSec = System.nanoTime() / 1e9
        }
    }

    private fun syncDeviceStateFields() {
        val cur = deviceState ?: return
        val nextVid = if (viewerId > 0L) viewerId.toString() else cur.viewerId
        val nextAuth = authKeyHex.ifEmpty { cur.authKeyHex }
        val nextRv = resVer.ifEmpty { cur.resourceVersion }
        if (nextVid == cur.viewerId && nextAuth == cur.authKeyHex && nextRv == cur.resourceVersion) return
        val updated = cur.copy(
            viewerId = nextVid,
            authKeyHex = nextAuth,
            resourceVersion = nextRv,
            resourceVersionKnown = true,
        )
        deviceState = updated
        deviceStatePath?.let { path ->
            runCatching { DeviceIdentity.writeDeviceState(path, updated) }
        }
        onDeviceStateUpdated?.invoke(updated)
    }

    private fun sleepInterruptible(waitMs: Long, endpoint: String? = null) {
        if (waitMs <= 0L) return
        val endNs = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(waitMs)
        synchronized(closeLock) {
            while (!closed) {
                val remMs = (endNs - System.nanoTime() + 999_999L) / 1_000_000L
                if (remMs <= 0L) return
                try {
                    closeLock.wait(remMs)
                } catch (exc: InterruptedException) {
                    Thread.currentThread().interrupt()
                    throw StateRecoveryException("UMA client interrupted", endpoint = endpoint, recovery = "abort", cause = exc)
                }
            }
        }
        throw StateRecoveryException("UMA client closed", endpoint = endpoint, recovery = "abort")
    }

    fun regenSid() = callLock.withLock {
        sid = UmaCrypto.makeSid(viewerId.toString(), udidStr)
    }

    fun setScenario(scenarioId: Int) {
        val prefix = SCENARIO_API_PREFIXES[scenarioId] ?: "single_mode_venus"
        currentScenarioId = scenarioId
        apiPrefix = prefix
    }

    fun scenarioEndpoint(op: String): String {
        val prefix = apiPrefix ?: SCENARIO_API_PREFIXES[currentScenarioId ?: 5] ?: "single_mode_venus"
        return "$prefix/${op.trimStart('/')}"
    }

    fun authBytes(): ByteArray =
        if (authKeyHex.isEmpty()) ByteArray(0) else UmaCrypto.hexToBytes(authKeyHex)

    private fun currentSteamCredentials(): Pair<String, String> {
        if (closed) throw StateRecoveryException("UMA client closed", recovery = "abort")
        val prov = provider ?: return steamId to steamTicket
        try {
            val fresh = prov.ensureLease()
            if (fresh.isNotEmpty()) {
                steamId = prov.steamId
                steamTicket = fresh
                return steamId to steamTicket
            }
            throw SteamTicketException("Empty Steam session ticket", stage = "lease")
        } catch (exc: SteamTicketException) {
            steamTicket = ""
            val closedErr = closed || (exc.message ?: "").contains("closed", ignoreCase = true)
            throw StateRecoveryException(
                "Steam ticket lease recovery failed: ${exc.message}",
                recovery = if (closedErr) "abort" else "refresh_ticket_and_reconcile",
                cause = exc,
            )
        }
    }

    fun buildCommon(viewerOverride: Long? = null): LinkedHashMap<String, Any?> {
        val (sId, sTicket) = currentSteamCredentials()
        val vid = viewerOverride ?: viewerId
        return linkedMapOf(
            "viewer_id" to vid,
            "device" to 4,
            "device_id" to deviceId,
            "device_name" to deviceName,
            "graphics_device_name" to graphicsDevice,
            "ip_address" to ipAddress,
            "platform_os_version" to platformOs,
            "carrier" to "",
            "keychain" to 0,
            "locale" to locale,
            "button_info" to "",
            "dmm_viewer_id" to null,
            "dmm_onetime_token" to null,
            "steam_id" to sId,
            "steam_session_ticket" to sTicket,
        )
    }

    fun refreshCachedAccountState(data: Map<String, Any?>?, replaceItems: Boolean = false) {
        if (data == null) return
        cachedLoadData.putAll(data)
        JsonCodec.asMap(data["tp_info"])?.let { tp ->
            tpInfo.clear()
            tpInfo.putAll(tp)
        }
        JsonCodec.asMap(data["coin_info"])?.let { coin ->
            coinInfo.clear()
            coinInfo.putAll(coin)
        }
        val fullItemList = if (replaceItems) JsonCodec.asList(data["item_list"]) else null
        synchronized(itemMap) {
            if (fullItemList != null) {
                val nextItems = LinkedHashMap<Int, Int>()
                for (item in fullItemList) {
                    val entry = JsonCodec.asMap(item) ?: continue
                    val iid = JsonCodec.asLongOrNull(entry["item_id"])?.toInt() ?: continue
                    val num = JsonCodec.asLongOrNull(entry["number"])?.toInt() ?: continue
                    nextItems[iid] = num
                }
                itemMap.clear()
                itemMap.putAll(nextItems)
            }
            for (key in listOf("user_item", "user_item_array", "item_list", "item_info_array", "update_item_array", "current_item_data_array")) {
                if (fullItemList != null && key == "item_list") continue
                val single = JsonCodec.asMap(data[key])
                if (single != null) {
                    val iid = JsonCodec.asLongOrNull(single["item_id"])?.toInt()
                    val num = JsonCodec.asLongOrNull(single["number"])?.toInt()
                    if (iid != null && num != null) itemMap[iid] = num
                    continue
                }
                val items = JsonCodec.asList(data[key]) ?: continue
                for (item in items) {
                    val entry = JsonCodec.asMap(item) ?: continue
                    val iid = JsonCodec.asLongOrNull(entry["item_id"])?.toInt() ?: continue
                    val num = JsonCodec.asLongOrNull(entry["number"])?.toInt() ?: continue
                    itemMap[iid] = num
                }
            }
        }
    }

    private fun enforceCallFloor(endpoint: String? = null) {
        val nowMs = System.nanoTime() / 1_000_000L
        val waitMs = timing?.enforceFloorWaitMs(lastRawCallMonoMs, nowMs)
            ?: if (lastRawCallMonoMs > 0L) {
                val rem = ((TimingDna.HARD_CALL_FLOOR_SECONDS - (nowMs - lastRawCallMonoMs) / 1000.0) * 1000.0).toLong()
                if (rem > 0L) rem else 0L
            } else {
                0L
            }
        if (waitMs > 0L) sleepInterruptible(waitMs, endpoint)
        if (lastRawCallMonoMs > 0L && lastResponseMonoMs > 0L) {
            val postNowMs = System.nanoTime() / 1_000_000L
            val respRem = ((TimingDna.HARD_CALL_FLOOR_SECONDS - (postNowMs - lastResponseMonoMs) / 1000.0) * 1000.0).toLong()
            if (respRem > 0L) sleepInterruptible(respRem, endpoint)
        }
        lastRawCallMonoMs = System.nanoTime() / 1_000_000L
    }

    fun probeResourceVersion(payload: Map<String, Any?>? = null): Map<String, Any?> = callLock.withLock {
        val savedSid = sid.copyOf()
        val savedViewer = viewerId
        val savedHeader = lastResponseHeader
        val probe = LinkedHashMap<String, Any?>().apply {
            put("button_info", "")
            put("carrier", "")
            put("dmm_onetime_token", null)
            put("dmm_viewer_id", null)
            put("device", 4)
            put("device_id", deviceId)
            put("device_name", deviceName)
            put("graphics_device_name", graphicsDevice)
            put("ip_address", ipAddress)
            put("platform_os_version", platformOs)
            put("keychain", 0)
            put("locale", locale)
            put("steam_id", steamId)
            put("steam_session_ticket", steamTicket)
            if (payload != null) {
                for (k in listOf(
                    "button_info", "carrier", "dmm_onetime_token",
                    "dmm_viewer_id", "device", "device_id", "device_name", "graphics_device_name",
                    "ip_address", "platform_os_version", "keychain", "locale", "steam_id", "steam_session_ticket"
                )) {
                    if (payload.containsKey(k)) put(k, payload[k])
                }
            }
            put("viewer_id", 0)
        }
        try {
            sid = UmaCrypto.makeSid("0", udidStr)
            val res = call(
                PRE_DOWNLOAD_RESOURCE_VERSION_ENDPOINT,
                probe,
                anonymous = true,
                versionProbe = true,
                appVersionRetryBudget = 1,
                resourceVersionRetryBudget = 0,
            )
            extractResourceVersion(res)?.let { rv ->
                resVer = rv
                syncDeviceStateFields()
            }
            res
        } finally {
            sid = savedSid
            viewerId = savedViewer
            lastResponseHeader = savedHeader
        }
    }

    private fun refreshAppVersion(hint: String? = null) {
        if (hint != null && hint != appVer && APP_VER_RE.matches(hint.trim())) {
            appVer = hint.trim()
            return
        }
        val (ok, resolved) = lookupAppleAppVersion(http, forceRefresh = true)
        if (ok) {
            appVer = resolved
            return
        }
        if (hint != null && APP_VER_RE.matches(hint.trim())) {
            appVer = hint.trim()
            return
        }
        throw StateRecoveryException("App-version heal lookup failed")
    }

    private fun refreshResourceVersion(payload: Map<String, Any?>, hint: String? = null) {
        val validHint = hint?.trim()?.takeIf { RES_VER_RE.matches(it) && (it.toLongOrNull() ?: 0L) > 0L }
        if (validHint != null && validHint != resVer) {
            resVer = validHint
            syncDeviceStateFields()
            return
        }
        val probeRes = try {
            probeResourceVersion(payload)
        } catch (exc: Exception) {
            if (validHint != null) {
                resVer = validHint
                syncDeviceStateFields()
                return
            }
            throw StateRecoveryException("Resource-version heal failed", cause = exc)
        }
        val refreshed = extractResourceVersion(probeRes)
        if (refreshed != null) {
            resVer = refreshed
            syncDeviceStateFields()
        } else if (validHint != null) {
            resVer = validHint
            syncDeviceStateFields()
        } else {
            throw StateRecoveryException("Resource-version heal: no valid version")
        }
    }

    private fun parseRetryAfter(header: String?): Double? {
        val text = header?.trim() ?: return null
        if (text.isEmpty()) return null
        val direct = text.toDoubleOrNull()
        val value = direct ?: run {
            val nowSec = System.currentTimeMillis() / 1000.0
            val epoch = runCatching {
                ZonedDateTime.parse(text, DateTimeFormatter.RFC_1123_DATE_TIME).toEpochSecond()
            }.getOrNull() ?: runCatching {
                ZonedDateTime.parse(text.replace(Regex("\\s+UTC$"), " GMT"), DateTimeFormatter.RFC_1123_DATE_TIME).toEpochSecond()
            }.getOrNull() ?: runCatching {
                ZonedDateTime.parse(text, RFC_850_DATE_TIME).toEpochSecond()
            }.getOrNull() ?: runCatching {
                LocalDateTime.parse(text, ASCTIME_DATE_TIME).toEpochSecond(ZoneOffset.UTC)
            }.getOrNull()
            epoch?.let { it - nowSec }
        }
        return value?.takeIf { it.isFinite() && it > 0.0 }?.let { minOf(it, MAX_RETRY_AFTER_SECONDS) }
    }

    private fun checkCooldown(endpoint: String) {
        val remaining = retryNotBeforeSec - System.nanoTime() / 1e9
        if (remaining > 0) throw StateRecoveryException(
            "Game server busy. Try again in ${ceil(remaining).toLong()}s.",
            code = 429, endpoint = endpoint, recovery = "abort",
        )
    }

    private fun sleepErrorRetry(kind: String = "dialog", attempt: Int = 0, retryAfterSec: Double? = null) {
        val waitMs = timing?.sampleErrorRetryDelayMs(kind, attempt, retryAfterSec)
            ?: run {
                val idx = maxOf(0, attempt)
                val baseSec = when (kind) {
                    "cooltime" -> minOf(8.0, 1.15 * Math.pow(1.55, minOf(idx, 4).toDouble()))
                    "day_change", "session" -> minOf(14.0, 2.4 * Math.pow(1.6, minOf(idx, 3).toDouble()))
                    "version", "ticket" -> 1.1
                    else -> minOf(16.0, 2.1 * Math.pow(1.65, minOf(idx, 4).toDouble()))
                }
                ceil(maxOf(baseSec, retryAfterSec ?: 0.0) * 1000.0).toLong()
            }
        if (waitMs > 0L) sleepInterruptible(waitMs)
    }

    fun call(
        ep: String,
        args: Map<String, Any?> = emptyMap(),
        retry208: Int = 2,
        retry205: Int = 0,
        transportRetries: Int? = null,
        ticketRefreshBudget: Int = 1,
        payloadOverride: Map<String, Any?>? = null,
        appVersionRetryBudget: Int = 1,
        resourceVersionRetryBudget: Int = 1,
        versionProbe: Boolean = false,
        anonymous: Boolean = false,
        authOverride: ByteArray? = null,
        viewerHeaderOverride: String? = null,
        skipCommon: Boolean = false,
        transientRcBudget: Int = 2,
    ): LinkedHashMap<String, Any?> = callLock.withLock {
        val cleanEp = ep.trim()
        if (closed) throw StateRecoveryException("UMA client closed", endpoint = cleanEp, recovery = "abort")
        if (!API_ENDPOINT_RE.matches(cleanEp)) {
            throw StateRecoveryException("Invalid API endpoint: $cleanEp")
        }
        val apiUrl = BASE_URL + cleanEp
        checkCooldown(cleanEp)
        enforceCallFloor(cleanEp)
        if (closed) throw StateRecoveryException("UMA client closed", endpoint = cleanEp, recovery = "abort")

        val payload = if (payloadOverride != null) {
            LinkedHashMap(payloadOverride)
        } else {
            LinkedHashMap<String, Any?>(args).apply {
                val reqButtonInfo = get("button_info")
                if (!anonymous && !skipCommon) {
                    putAll(buildCommon())
                    if (reqButtonInfo != null && reqButtonInfo != "") {
                        put("button_info", reqButtonInfo)
                    }
                }
                if (
                    !anonymous &&
                    (cleanEp.endsWith("/race_out") || cleanEp.endsWith("/venus_race_out")) &&
                    get("button_info").let { it == null || it == "" }
                ) {
                    val scen = currentScenarioId ?: 3
                    put(
                        "button_info",
                        timing?.makeRaceOutButtonInfo(viewerId, scen)
                            ?: TimingDna.makeRaceOutFallback(viewerId, scen),
                    )
                }
            }
        }

        val stateChanging = cleanEp.trimEnd('/') !in READ_ONLY_RETRY_ENDPOINTS
        val maxAttempts = (transportRetries?.plus(1)) ?: if (stateChanging) 1 else 4
        val authMaterial = when {
            anonymous -> ByteArray(0)
            authOverride != null -> authOverride
            else -> authBytes()
        }
        val udidRaw = UmaCrypto.getRawUdid(udidStr)

        lastResponseHeader = null
        var httpStatus = 0
        var respBytes = ByteArray(0)
        for (attempt in 0 until maxAttempts) {
            val wireBody = UmaCrypto.pack(sid, udidRaw, authMaterial, payload, udidStr)
            val reqBuilder = Request.Builder()
                .url(apiUrl)
                .header("User-Agent", "UnityPlayer/$unityVer (UnityWebRequest/1.0, libcurl/8.10.1-DEV)")
                .header("X-Unity-Version", unityVer)
                .header("Accept", "*/*")
                .header("SID", UmaCrypto.bytesToHex(sid))
                .header("Device", "4")
                .header("Device-SubType", "1")
                .header("APP-VER", appVer)
                .header("RES-VER", resVer)
                .post(wireBody.toRequestBody(MSGPACK_MEDIA))
            if (viewerHeaderOverride != null) {
                if (viewerHeaderOverride.isNotEmpty()) reqBuilder.header("ViewerID", viewerHeaderOverride)
            } else if (!anonymous) {
                reqBuilder.header("ViewerID", viewerId.toString())
            }

            var retryAfterSec: Double? = null
            var rawRetryAfter: String? = null
            val call = rpcHttp.newCall(reqBuilder.build())
            synchronized(closeLock) {
                if (closed) throw StateRecoveryException("UMA client closed", endpoint = cleanEp, recovery = "abort")
                activeCall = call
            }
            try {
                call.execute().use { r ->
                    httpStatus = r.code
                    rawRetryAfter = r.header("Retry-After")?.trim()?.takeIf { it.isNotEmpty() }
                    retryAfterSec = parseRetryAfter(rawRetryAfter)
                    if (httpStatus == 200 || (httpStatus != 429 && retryAfterSec == null)) {
                        respBytes = r.body.bytes()
                    }
                }
            } catch (exc: Exception) {
                if (closed) {
                    throw StateRecoveryException(
                        "UMA client closed",
                        endpoint = cleanEp,
                        recovery = "abort",
                        cause = exc,
                    )
                }
                if (attempt < maxAttempts - 1) {
                    sleepErrorRetry("dialog", attempt)
                    continue
                }
                throw StateRecoveryException(
                    "Transport error on $cleanEp: ${exc.message}",
                    endpoint = cleanEp,
                    ambiguous = stateChanging,
                    recovery = if (stateChanging) "reconcile" else "retry_read_only",
                    cause = exc,
                )
            } finally {
                lastResponseMonoMs = System.nanoTime() / 1_000_000L
                synchronized(closeLock) {
                    if (activeCall === call) activeCall = null
                }
            }
            val canRetry = httpStatus in RETRYABLE_HTTP_STATUSES && attempt < maxAttempts - 1
            val hold = retryAfterSec
            if (httpStatus == 429 || (httpStatus != 200 && hold != null && (!canRetry || hold > 28.0))) {
                val wait = hold ?: 30.0
                retryNotBeforeSec = System.nanoTime() / 1e9 + wait
                throw StateRecoveryException(
                    "Game server busy. Try again in ${ceil(wait).toLong()}s.",
                    code = httpStatus,
                    endpoint = cleanEp,
                    ambiguous = stateChanging && httpStatus != 429,
                    recovery = "abort",
                )
            }
            if (canRetry) {
                sleepErrorRetry("dialog", attempt, retryAfterSec)
                continue
            }
            break
        }

        if (httpStatus != 200) {
            val preview = respBytes.toString(Charsets.UTF_8).take(500)
            val (appIssue, resIssue) = versionIssue(preview)
            if ((appIssue && appVersionRetryBudget > 0) || (resIssue && !versionProbe && resourceVersionRetryBudget > 0)) {
                var nextApp = appVersionRetryBudget
                var nextRes = resourceVersionRetryBudget
                if (appIssue && appVersionRetryBudget > 0) {
                    refreshAppVersion()
                    nextApp--
                }
                if (resIssue && !versionProbe && resourceVersionRetryBudget > 0) {
                    refreshResourceVersion(payload)
                    nextRes--
                }
                sleepErrorRetry("version", 0)
                return call(
                    cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget, payload,
                    nextApp, nextRes, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget
                )
            }
            val nonRetryable4xx = httpStatus in 400..499 && httpStatus != 408 && httpStatus != 429
            val httpRecovery = when {
                nonRetryable4xx -> "abort"
                stateChanging || httpStatus in RETRYABLE_HTTP_STATUSES -> "reconcile"
                else -> "raise"
            }
            throw StateRecoveryException(
                "HTTP $httpStatus on $cleanEp: $preview",
                code = httpStatus,
                endpoint = cleanEp,
                ambiguous = stateChanging && !nonRetryable4xx,
                recovery = httpRecovery,
            )
        }

        val (decodedAny, protoHdr) = UmaCrypto.unpack(respBytes, udidStr)
        lastResponseHeader = protoHdr
        @Suppress("UNCHECKED_CAST")
        val res = (decodedAny as? LinkedHashMap<String, Any?>)
            ?: (decodedAny as? Map<*, *>)?.let { LinkedHashMap<String, Any?>().apply { it.forEach { (k, v) -> if (k != null) put(k.toString(), v) } } }
            ?: throw StateRecoveryException("Decoded UMA response on $cleanEp is not a map", endpoint = cleanEp)

        extractResponseSid(res)?.let { rsid ->
            sid = when (rsid) {
                is ByteArray -> UmaCrypto.nextSid(rsid)
                else -> UmaCrypto.nextSid(rsid.toString())
            }
        }

        val rc = extractResponseCode(res)
        val dh = JsonCodec.asMap(res["data_headers"]) ?: emptyMap()
        val data = JsonCodec.asMap(res["data"]) ?: emptyMap()
        val normalizedEp = cleanEp.trimEnd('/')

        updateServerTime(dh)

        if (normalizedEp in setOf(PRE_DOWNLOAD_RESOURCE_VERSION_ENDPOINT, "tool/start_session", "load/index") && rc == 1) {
            val rvField = findResourceVersionField(res)
            if (rvField.first) {
                val validRv = rvField.second?.toString()?.trim()
                    ?.takeIf { RES_VER_RE.matches(it) && (it.toLongOrNull() ?: 0L) > 0L }
                    ?: throw StateRecoveryException("bad resource_version from $cleanEp", endpoint = cleanEp)
                resVer = validRv
                syncDeviceStateFields()
            }
        }
        if (data.isNotEmpty()) {
            refreshCachedAccountState(data, replaceItems = (normalizedEp == "load/index"))
            JsonCodec.asMap(data["chara_info"])?.let { ci ->
                val sc = JsonCodec.asInt(ci["scenario_id"], -1)
                if (sc in SCENARIO_API_PREFIXES) setScenario(sc)
            }
        }

        if (rc == 204 && appVersionRetryBudget > 0) {
            refreshAppVersion(hint = extractAppVersionHint(res))
            sleepErrorRetry("version", 0)
            return call(
                cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget, payload,
                appVersionRetryBudget - 1, resourceVersionRetryBudget, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget
            )
        }
        if (rc == 214 && !versionProbe && resourceVersionRetryBudget > 0) {
            refreshResourceVersion(payload, hint = extractResourceVersion(res))
            sleepErrorRetry("version", 0)
            return call(
                cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget, payload,
                appVersionRetryBudget, resourceVersionRetryBudget - 1, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget
            )
        }

        val (appIssue, resIssue) = versionIssue(res)
        if ((appIssue && appVersionRetryBudget > 0) || (resIssue && !versionProbe && resourceVersionRetryBudget > 0)) {
            var nextApp = appVersionRetryBudget
            var nextRes = resourceVersionRetryBudget
            if (appIssue && appVersionRetryBudget > 0) {
                refreshAppVersion()
                nextApp--
            }
            if (resIssue && !versionProbe && resourceVersionRetryBudget > 0) {
                refreshResourceVersion(payload)
                nextRes--
            }
            sleepErrorRetry("version", 0)
            return call(
                cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget, payload,
                nextApp, nextRes, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget
            )
        }

        val prov = provider
        val canTicketRefresh = ticketRefreshBudget > 0 && prov != null && (
            (rc == 394 && (!stateChanging || normalizedEp in AUTH_TICKET_REFRESH_ENDPOINTS)) ||
                (rc == 501 && normalizedEp in AUTH_TICKET_REFRESH_ENDPOINTS)
            )
        if (canTicketRefresh) {
            val refreshed = try {
                prov.refresh()
            } catch (exc: Exception) {
                val closedErr = closed || (exc.message ?: "").contains("closed", ignoreCase = true)
                throw StateRecoveryException(
                    "Steam session ticket refresh failed on $cleanEp: ${exc.message}",
                    code = rc,
                    endpoint = cleanEp,
                    recovery = if (closedErr) "abort" else "refresh_ticket_and_reconcile",
                    cause = exc,
                )
            }
            steamTicket = refreshed
            val retryPayload = LinkedHashMap(payload)
            if (retryPayload.containsKey("steam_session_ticket")) {
                retryPayload["steam_id"] = steamId
                retryPayload["steam_session_ticket"] = refreshed
            }
            if (retryPayload.containsKey("authentication_token")) {
                retryPayload["authentication_token"] = refreshed
            }
            sleepErrorRetry("ticket", 0)
            return call(
                cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget - 1, retryPayload,
                appVersionRetryBudget, resourceVersionRetryBudget, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget
            )
        }

        if (rc == null) throw StateRecoveryException("Missing or contradictory result_code on $cleanEp", endpoint = cleanEp)

        if (rc == 709) {
            throw StateRecoveryException(
                "Steam account linked to different user data (rc=709) on $cleanEp",
                code = 709,
                endpoint = cleanEp,
                recovery = "abort",
            )
        }

        if (rc != 1) {
            val eid = JsonCodec.asLongOrNull(payload["event_id"]) ?: 0L
            if (rc == 205 && cleanEp.endsWith("/check_event") && eid == 0L) return res
            if (
                !stateChanging &&
                maxAttempts > 1 &&
                transientRcBudget > 0 &&
                (rc in TRANSIENT_SERVER_RESULT_CODES || (rc == 102 && normalizedEp in SAFE_102_READ_ONLY_ENDPOINTS))
            ) {
                sleepErrorRetry("dialog", maxOf(0, 2 - transientRcBudget))
                return call(cleanEp, args, retry208, retry205, transportRetries, ticketRefreshBudget, payload, appVersionRetryBudget, resourceVersionRetryBudget, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget - 1)
            }
            if (rc == 205 && retry205 > 0 && !stateChanging) {
                sleepErrorRetry("cooltime", maxOf(0, 1 - retry205))
                return call(cleanEp, args, retry208, retry205 - 1, transportRetries, ticketRefreshBudget, payload, appVersionRetryBudget, resourceVersionRetryBudget, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget)
            }
            if (rc == 208 && retry208 > 0 && !stateChanging) {
                val limit = 2
                val remaining = minOf(retry208, limit)
                sleepErrorRetry("cooltime", limit - remaining)
                return call(cleanEp, args, remaining - 1, retry205, transportRetries, ticketRefreshBudget, payload, appVersionRetryBudget, resourceVersionRetryBudget, versionProbe, anonymous, authOverride, viewerHeaderOverride, skipCommon, transientRcBudget)
            }
            val errMsg = (dh["error_message"] ?: data["error_message"] ?: "").toString()
            val policy = RECOVERY_POLICIES[rc]
            val rec = when {
                rc == 202 && normalizedEp == "tool/start_session" -> "abort"
                rc == 501 && normalizedEp in AUTH_TICKET_REFRESH_ENDPOINTS -> "abort"
                policy != null -> policy.recovery
                rc in FEATURE_MAINTENANCE_RESULT_CODES || rc in TERMINAL_RESULT_CODES -> "abort"
                else -> "reconcile"
            }
            throw StateRecoveryException(
                "UMA API error rc=$rc on $cleanEp" + if (errMsg.isNotEmpty()) " ($errMsg)" else "",
                code = rc,
                endpoint = cleanEp,
                recovery = rec,
            )
        }
        if (!inLogin && normalizedEp != "tool/start_session") {
            consecutiveLoginFailures = 0
            consecutiveLoginRcFailures = 0
        }
        return res
    }

    fun readInfo(): LinkedHashMap<String, Any?> = call(
        "read_info/index",
        mapOf(
            "add_home_story_data_array" to emptyList<Any?>(),
            "add_short_episode_data_array" to emptyList<Any?>(),
            "add_home_poster_data_array" to emptyList<Any?>(),
            "add_tutorial_guide_data_array" to emptyList<Any?>(),
            "add_released_episode_data_array" to emptyList<Any?>(),
            "add_home_banner_data_array" to emptyList<Any?>(),
            "add_campaign_walking_data" to null,
            "add_viewed_story_array" to emptyList<Any?>(),
        ),
    )

    fun refreshAccount(): LinkedHashMap<String, Any?> = callLock.withLock {
        try {
            call("load/index", mapOf("adid" to ""))
        } catch (exc: StateRecoveryException) {
            if (exc.recovery == "abort" || exc.code !in setOf(201, 202, 217, 1503)) throw exc
            sleepErrorRetry(if (exc.code == 1503) "day_change" else "session")
            login(maxRetries = 0, readInfo = false)
        }
    }

    fun loadTrainedCharas(): LinkedHashMap<String, Any?> = callLock.withLock {
        try {
            call("trained_chara/load", emptyMap())
        } catch (exc: StateRecoveryException) {
            if (exc.recovery == "abort" || exc.code !in setOf(201, 202, 217, 1503)) throw exc
            sleepErrorRetry(if (exc.code == 1503) "day_change" else "session")
            login(maxRetries = 0, readInfo = false)
            call("trained_chara/load", emptyMap())
        }
    }

    private fun adoptSessionIdentity(res: Map<String, Any?>) {
        val rotatedAuth = extractServerAuth(this, res)
        val returnedVid = extractViewerId(res)
        var changed = false
        if (rotatedAuth != null && rotatedAuth.size == 48) {
            val newHex = UmaCrypto.bytesToHex(rotatedAuth)
            if (newHex != authKeyHex) {
                authKeyHex = newHex
                changed = true
            }
        }
        returnedVid?.toLongOrNull()?.let { newVid ->
            if (newVid > 0L && newVid != viewerId) {
                viewerId = newVid
                changed = true
            }
        }
        if (changed) syncDeviceStateFields()
    }

    fun login(maxRetries: Int = 0, readInfo: Boolean = false): LinkedHashMap<String, Any?> = callLock.withLock {
        if (closed) throw StateRecoveryException("UMA client closed", endpoint = "tool/start_session", recovery = "abort")
        checkCooldown("tool/start_session")
        if (viewerId <= 0L || authKeyHex.isEmpty()) {
            throw HeadlessAuthException("Login needs viewer_id and auth_key")
        }
        val nowSec = System.nanoTime() / 1e9
        if (lastLoginFailureSec > 0.0 && (nowSec - lastLoginFailureSec) > 120.0) {
            consecutiveLoginFailures = 0
            consecutiveLoginRcFailures = 0
        }
        if (consecutiveLoginRcFailures >= 2 || consecutiveLoginFailures >= 3) {
            throw StateRecoveryException(
                "Repeated login failures; wait before retrying",
                endpoint = "tool/start_session",
                recovery = "abort",
            )
        }
        val prevInLogin = inLogin
        inLogin = true
        try {
            for (attempt in 0..maxRetries) {
                try {
                    regenSid()
                    val startRes = call("tool/start_session", mapOf("attestation_type" to 0, "device_token" to null))
                    adoptSessionIdentity(startRes)
                    val res = call("load/index", mapOf("adid" to ""))
                    adoptSessionIdentity(res)
                    refreshCachedAccountState(JsonCodec.asMap(res["data"]), replaceItems = true)
                    if (readInfo) {
                        try {
                            readInfo()
                        } catch (exc: StateRecoveryException) {
                            if (exc.code != 102 || exc.endpoint != "read_info/index") throw exc
                        }
                    }
                    consecutiveLoginFailures = 0
                    consecutiveLoginRcFailures = 0
                    lastLoginFailureSec = 0.0
                    return res
                } catch (exc: StateRecoveryException) {
                    val code = exc.code
                    if (code in TERMINAL_RESULT_CODES || exc.recovery == "abort") throw exc
                    val retryable = code in setOf(201, 202, 217, 1503)
                    if (retryable && attempt < maxRetries) {
                        sleepErrorRetry(if (code == 1503) "day_change" else "session", attempt)
                        continue
                    }
                    consecutiveLoginFailures += 1
                    if (code != null && code !in RETRYABLE_HTTP_STATUSES) {
                        consecutiveLoginRcFailures += 1
                    }
                    lastLoginFailureSec = System.nanoTime() / 1e9
                    if (consecutiveLoginRcFailures >= 2 || consecutiveLoginFailures >= 3) {
                        throw StateRecoveryException(
                            exc.message ?: "Login failed repeatedly",
                            code = exc.code,
                            endpoint = exc.endpoint,
                            ambiguous = exc.ambiguous,
                            recovery = "abort",
                            cause = exc,
                        )
                    }
                    throw exc
                }
            }
            throw StateRecoveryException("Login retries exhausted", endpoint = "load/index", recovery = "abort")
        } finally {
            inLogin = prevInLogin
        }
    }

    fun preSingleMode(): LinkedHashMap<String, Any?> = call("pre_single_mode/index", emptyMap())

    fun preSingleModeReloadFriends(excludeViewerIds: List<Long> = emptyList()): LinkedHashMap<String, Any?> =
        call(
            "pre_single_mode/friend_support_card_reload",
            mapOf("exclude_viewer_id_array" to excludeViewerIds),
        )

    fun startCareer(
        cardId: Int,
        supportCardIds: List<Int>,
        friendViewerId: Long,
        friendCardId: Int,
        parentId1: Long,
        parentId2: Long,
        scenarioId: Int = 3,
        deckId: Int = 1,
        useTp: Int = 30,
        tpInfoOverride: Map<String, Any?>? = null,
        currentMoney: Int = 0,
        successionRankPoint: Int = 0,
        rentalViewerId: Long = 0L,
        rentalTrainedCharaId: Long = 0L,
        rentalIsCircleMember: Boolean = false,
        rentalIsEventRental: Boolean = false,
        difficultyId: Int = 0,
        difficulty: Int = 0,
        isBoost: Int = 0,
        boostStoryEventId: Int = 0,
        runningStyle: Int? = null,
    ): LinkedHashMap<String, Any?> {
        setScenario(scenarioId)
        val resolvedTp: LinkedHashMap<String, Any?> = when {
            tpInfoOverride != null -> LinkedHashMap(tpInfoOverride)
            tpInfo.isNotEmpty() -> LinkedHashMap(tpInfo)
            else -> linkedMapOf("current_tp" to 100, "max_tp" to 100, "max_recovery_time" to 0)
        }
        val startChara = linkedMapOf<String, Any?>(
            "card_id" to cardId,
            "support_card_ids" to supportCardIds.toList(),
            "friend_support_card_info" to linkedMapOf(
                "viewer_id" to friendViewerId,
                "support_card_id" to friendCardId,
            ),
            "succession_trained_chara_id_1" to parentId1,
            "succession_trained_chara_id_2" to parentId2,
            "rental_succession_trained_chara" to linkedMapOf(
                "viewer_id" to rentalViewerId,
                "trained_chara_id" to rentalTrainedCharaId,
                "is_circle_member" to rentalIsCircleMember,
                "is_event_rental" to rentalIsEventRental,
            ),
            "scenario_id" to scenarioId,
            "selected_difficulty_info" to linkedMapOf(
                "difficulty_id" to difficultyId,
                "difficulty" to difficulty,
                "is_boost" to isBoost,
            ),
            "select_deck_id" to deckId,
            "boost_story_event_id" to boostStoryEventId,
            "boost_factor_research_event_id" to 0,
            "is_play_training_challenge" to false,
            "training_challenge_mode" to 0,
            "running_style" to (runningStyle ?: 0),
        )
        val startPayload = linkedMapOf<String, Any?>(
            "start_chara" to startChara,
            "tp_info" to resolvedTp,
            "current_money" to currentMoney,
            "use_tp" to useTp,
            "current_succession_rank_point" to successionRankPoint,
        )
        return call(scenarioEndpoint("start"), startPayload)
    }

    fun recoverTp(count: Int = 1, clientOwnNum: Int? = null): LinkedHashMap<String, Any?> {
        val ownNum = clientOwnNum ?: (JsonCodec.asInt(coinInfo["fcoin"], 0) + JsonCodec.asInt(coinInfo["coin"], 0))
        val res = call(
            "user/recovery_trainer_point",
            mapOf("count" to count, "client_own_num" to ownNum),
            retry208 = 0,
            retry205 = 0,
            transportRetries = 0,
            ticketRefreshBudget = 0,
            appVersionRetryBudget = 0,
            resourceVersionRetryBudget = 0,
            transientRcBudget = 0,
        )
        JsonCodec.asMap(res["data"])?.let { refreshCachedAccountState(it) }
        return res
    }

    fun useTpBottles(count: Int = 1, clientOwnNum: Int? = null): LinkedHashMap<String, Any?> {
        require(count > 0) { "count must be positive" }
        val ownNum = clientOwnNum ?: synchronized(itemMap) { itemMap[TOUGHNESS_30_ITEM_ID] ?: 0 }
        require(ownNum >= count) { "Insufficient Toughness 30 bottles ($ownNum/$count)" }
        val res = call(
            "item/use_recovery_item",
            mapOf(
                "item_id" to TOUGHNESS_30_ITEM_ID,
                "client_own_num" to ownNum,
                "item_num" to count,
            ),
            retry208 = 0,
            retry205 = 0,
            transportRetries = 0,
            ticketRefreshBudget = 0,
            appVersionRetryBudget = 0,
            resourceVersionRetryBudget = 0,
            transientRcBudget = 0,
        )
        JsonCodec.asMap(res["data"])?.let { refreshCachedAccountState(it) }
        synchronized(itemMap) {
            itemMap[TOUGHNESS_30_ITEM_ID] = maxOf(0, ownNum - count)
        }
        return res
    }

    fun loadCareer(scenarioId: Int? = null): LinkedHashMap<String, Any?> {
        if (scenarioId != null) setScenario(scenarioId)
        else if (currentScenarioId == null) setScenario(3)
        return call(scenarioEndpoint("load"), emptyMap())
    }

    fun gainSkills(items: List<Map<String, Any?>>, currentTurn: Int): LinkedHashMap<String, Any?> {
        val norm = items.map {
            mapOf(
                "skill_id" to JsonCodec.asInt(it["skill_id"]),
                "level" to JsonCodec.asInt(it["level"] ?: it["skill_level"], 1),
            )
        }
        return call(scenarioEndpoint("gain_skills"), mapOf("gain_skill_info_array" to norm, "current_turn" to currentTurn))
    }

    fun factorSelect(skillIdArray: List<Int>? = null, currentTurn: Int? = null): LinkedHashMap<String, Any?> {
        val payload = linkedMapOf<String, Any?>("skill_id_array" to skillIdArray)
        if (currentTurn != null) {
            payload["current_turn"] = currentTurn
        }
        return call(scenarioEndpoint("factor_select"), payload)
    }

    fun finishCareer(
        currentTurn: Int,
        isForceDelete: Boolean = false,
        factorLotteryId: Int? = 1,
    ): LinkedHashMap<String, Any?> {
        val payload = linkedMapOf<String, Any?>(
            "is_force_delete" to isForceDelete,
            "current_turn" to currentTurn,
        )
        if (factorLotteryId != null) {
            payload["factor_lottery_id"] = factorLotteryId
        }
        return call(scenarioEndpoint("finish"), payload)
    }

    fun changeRunningStyle(
        runningStyle: Int,
        currentTurn: Int,
        programId: Int? = null,
    ): LinkedHashMap<String, Any?> {
        val payload = linkedMapOf<String, Any?>(
            "running_style" to runningStyle,
            "current_turn" to currentTurn,
        )
        if (programId != null && programId > 0) {
            payload["program_id"] = programId
        }
        return call(scenarioEndpoint("change_running_style"), payload)
    }

    fun spiritUse(currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("spirit_use"), mapOf("current_turn" to currentTurn))

    fun venusSpiritHistory(currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("spirit_history"), mapOf("current_turn" to currentTurn))

    fun venusRaceEntry(currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("venus_race_entry"), mapOf("current_turn" to currentTurn))

    fun venusRaceStart(isShort: Int, currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("venus_race_start"), mapOf("is_short" to isShort, "current_turn" to currentTurn))

    fun venusRaceEnd(currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("venus_race_end"), mapOf("current_turn" to currentTurn))

    fun venusRaceOut(currentTurn: Int): LinkedHashMap<String, Any?> =
        call(scenarioEndpoint("venus_race_out"), mapOf("current_turn" to currentTurn))

    fun venusRaceContinue(currentTurn: Int, continueType: Int): LinkedHashMap<String, Any?> =
        call(
            scenarioEndpoint("venus_race_continue"),
            mapOf("current_turn" to currentTurn, "continue_type" to continueType),
        )

    override fun close() {
        val callToCancel: Call?
        val provToClose: SteamTicketProvider?
        synchronized(closeLock) {
            closed = true
            callToCancel = activeCall
            activeCall = null
            provToClose = provider
            provider = null
            closeLock.notifyAll()
        }
        callToCancel?.cancel()
        provToClose?.close()
    }

    companion object {
        const val BASE_URL = "https://api.games.umamusume.com/umamusume/"
        const val APP_LOOKUP_URL = "https://itunes.apple.com/lookup?id=6480433538"
        const val DEFAULT_APP_VER = "1.36.0"
        const val DEFAULT_UNITY_VER = "2022.3.62f2"
        const val PRE_DOWNLOAD_RESOURCE_VERSION_ENDPOINT = "tool/get_pre_download_resource_version"
        const val MAX_RETRY_AFTER_SECONDS = 3600.0
        const val TOUGHNESS_30_ITEM_ID = 32

        private val RFC_850_DATE_TIME: DateTimeFormatter = DateTimeFormatterBuilder()
            .parseCaseInsensitive()
            .appendPattern("EEEE, dd-MMM-yy HH:mm:ss zzz")
            .toFormatter(Locale.US)
        private val ASCTIME_DATE_TIME: DateTimeFormatter = DateTimeFormatterBuilder()
            .parseCaseInsensitive()
            .appendPattern("EEE MMM ")
            .padNext(2)
            .appendPattern("d HH:mm:ss yyyy")
            .toFormatter(Locale.US)

        val SCENARIO_API_PREFIXES = mapOf(
            1 to "single_mode",
            2 to "single_mode_team",
            3 to "single_mode_live",
            4 to "single_mode_free",
            5 to "single_mode_venus",
        )

        private val MSGPACK_MEDIA = "application/x-msgpack".toMediaType()
        private val API_ENDPOINT_RE = Regex("^[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*$")
        private val APP_VER_RE = Regex("^[0-9]+(?:\\.[0-9]+)+$")
        private val RES_VER_RE = Regex("^[0-9]{1,32}$")
        private val NON_ALNUM = Regex("[^a-z0-9]")

        val READ_ONLY_RETRY_ENDPOINTS = setOf(
            "load/index", "read_info/index",
            "single_mode/load", "single_mode_team/load", "single_mode_live/load", "single_mode_free/load",
            "single_mode_venus/load",
            "single_mode_live/get_choice_reward", "single_mode/get_choice_reward",
            "single_mode_team/get_choice_reward", "single_mode_free/get_choice_reward",
            "single_mode_venus/get_choice_reward", "single_mode_venus/spirit_history",
            "pre_single_mode/index", "account/get_by_social_account", "tool/pre_signup",
            "trained_chara/load", "present/index", "mission/index",
            "daily_race/index", "daily_legend_race/index", "team_stadium/index",
            "circle_item_request/get_request_data",
            PRE_DOWNLOAD_RESOURCE_VERSION_ENDPOINT,
        )
        val GLOBAL_208_RETRY_ENDPOINTS = emptySet<String>()
        val AUTH_TICKET_REFRESH_ENDPOINTS = setOf(
            "tool/start_session",
            "account/get_by_social_account",
            "tool/pre_signup",
            "tool/signup",
            "load/index",
        )
        val FEATURE_MAINTENANCE_RESULT_CODES = (900..967).toSet()
        val TERMINAL_RESULT_CODES = setOf(
            101, 104, 203, 206, 209, 210, 211, 212, 215, 216, 338,
            703, 704, 705, 706, 708, 709, 917,
            1203, 1204, 1205, 1206, 1207, 2004, 2505, 2512,
            7001, 8001, 90001, 90002, 99999,
        )
        val TRANSIENT_SERVER_RESULT_CODES = setOf(100, 103, 105, 106)
        val RACE_SIMULATOR_RETRY_CODES = setOf(2000, 2001, 2002, 2003)
        val RETRYABLE_HTTP_STATUSES = setOf(429, 500, 502, 503, 504)
        val SAFE_102_READ_ONLY_ENDPOINTS = setOf(
            "load/index",
            "single_mode/load", "single_mode_team/load", "single_mode_live/load", "single_mode_free/load",
            "single_mode_venus/load",
            "single_mode_live/get_choice_reward", "single_mode/get_choice_reward",
            "single_mode_team/get_choice_reward", "single_mode_free/get_choice_reward",
            "single_mode_venus/get_choice_reward", "single_mode_venus/spirit_history",
            "pre_single_mode/index",
            "trained_chara/load", "present/index", "mission/index",
            "daily_race/index", "team_stadium/index", "circle_item_request/get_request_data",
        )
        val RECOVERY_POLICIES = mapOf(
            100 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            101 to RecoveryPolicy(recovery = "abort"),
            102 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            103 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            104 to RecoveryPolicy(recovery = "abort"),
            105 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            106 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            200 to RecoveryPolicy(recovery = "reconcile"),
            201 to RecoveryPolicy(recovery = "rebootstrap_and_reconcile"),
            202 to RecoveryPolicy(recovery = "rebootstrap_and_reconcile"),
            203 to RecoveryPolicy(recovery = "abort"),
            204 to RecoveryPolicy(recovery = "abort"),
            205 to RecoveryPolicy(recovery = "reconcile", maxRetries = 0),
            206 to RecoveryPolicy(recovery = "abort"),
            207 to RecoveryPolicy(recovery = "abort"),
            208 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            209 to RecoveryPolicy(recovery = "abort"),
            210 to RecoveryPolicy(recovery = "abort"),
            211 to RecoveryPolicy(recovery = "abort"),
            212 to RecoveryPolicy(recovery = "abort"),
            213 to RecoveryPolicy(recovery = "reconcile"),
            214 to RecoveryPolicy(recovery = "abort"),
            215 to RecoveryPolicy(recovery = "abort"),
            216 to RecoveryPolicy(recovery = "abort"),
            217 to RecoveryPolicy(recovery = "rebootstrap_and_reconcile"),
            338 to RecoveryPolicy(recovery = "abort"),
            394 to RecoveryPolicy(retryReadOnly = true, ticketRefresh = true, recovery = "refresh_ticket_and_reconcile", maxRetries = 1),
            500 to RecoveryPolicy(recovery = "abort"),
            501 to RecoveryPolicy(recovery = "reconcile"),
            703 to RecoveryPolicy(recovery = "abort"),
            704 to RecoveryPolicy(recovery = "abort"),
            705 to RecoveryPolicy(recovery = "abort"),
            706 to RecoveryPolicy(recovery = "abort"),
            708 to RecoveryPolicy(recovery = "abort"),
            709 to RecoveryPolicy(recovery = "abort"),
            917 to RecoveryPolicy(recovery = "abort"),
            918 to RecoveryPolicy(recovery = "abort"),
            919 to RecoveryPolicy(recovery = "abort"),
            920 to RecoveryPolicy(recovery = "abort"),
            958 to RecoveryPolicy(recovery = "abort"),
            1203 to RecoveryPolicy(recovery = "abort"),
            1204 to RecoveryPolicy(recovery = "abort"),
            1205 to RecoveryPolicy(recovery = "abort"),
            1206 to RecoveryPolicy(recovery = "abort"),
            1207 to RecoveryPolicy(recovery = "abort"),
            1503 to RecoveryPolicy(recovery = "rebootstrap_and_reconcile"),
            2000 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            2001 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            2002 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            2003 to RecoveryPolicy(retryReadOnly = true, recovery = "reconcile", maxRetries = 2),
            2004 to RecoveryPolicy(recovery = "abort"),
            2101 to RecoveryPolicy(recovery = "reconcile"),
            2501 to RecoveryPolicy(recovery = "reconcile"),
            2502 to RecoveryPolicy(recovery = "reconcile"),
            2505 to RecoveryPolicy(recovery = "abort"),
            2512 to RecoveryPolicy(recovery = "abort"),
            2800 to RecoveryPolicy(recovery = "reconcile"),
            2801 to RecoveryPolicy(recovery = "reconcile"),
            7001 to RecoveryPolicy(recovery = "abort"),
            8001 to RecoveryPolicy(recovery = "abort"),
            90001 to RecoveryPolicy(recovery = "abort"),
            90002 to RecoveryPolicy(recovery = "abort"),
            99999 to RecoveryPolicy(recovery = "abort"),
        )

        @Volatile private var cachedAppVer: String? = null

        fun lookupAppleAppVersion(http: OkHttpClient, forceRefresh: Boolean = false): Pair<Boolean, String> {
            if (!forceRefresh) cachedAppVer?.let { return true to it }
            val client = http.newBuilder().callTimeout(5, TimeUnit.SECONDS).build()
            val req = Request.Builder().url(APP_LOOKUP_URL).get().build()
            return try {
                client.newCall(req).execute().use { resp ->
                    if (resp.code != 200) return false to (cachedAppVer ?: DEFAULT_APP_VER)
                    val parsed = JsonCodec.decodeMap(resp.body.string())
                    if (JsonCodec.asInt(parsed["resultCount"]) != 1) return false to (cachedAppVer ?: DEFAULT_APP_VER)
                    val results = JsonCodec.asList(parsed["results"]) ?: return false to (cachedAppVer ?: DEFAULT_APP_VER)
                    val entry = JsonCodec.asMap(results.firstOrNull()) ?: return false to (cachedAppVer ?: DEFAULT_APP_VER)
                    if (JsonCodec.asLong(entry["trackId"]) != 6480433538L || entry["bundleId"] != "com.cygames.umamusume") {
                        return false to (cachedAppVer ?: DEFAULT_APP_VER)
                    }
                    val ver = (entry["version"] as? String)?.trim()
                    if (ver != null && ver.length <= 64 && APP_VER_RE.matches(ver)) {
                        cachedAppVer = ver
                        true to ver
                    } else {
                        false to (cachedAppVer ?: DEFAULT_APP_VER)
                    }
                }
            } catch (_: Exception) {
                false to (cachedAppVer ?: DEFAULT_APP_VER)
            }
        }

        private fun extractResponseSid(res: Map<String, Any?>): Any? {
            for (c in listOf(JsonCodec.asMap(res["data_headers"]), res)) {
                if (c == null) continue
                for ((k, v) in c) {
                    if (k.equals("sid", ignoreCase = true) && v != null) {
                        if (v is ByteArray && v.isNotEmpty()) return v
                        val s = v.toString().trim()
                        if (s.isNotEmpty()) return s
                    }
                }
            }
            return null
        }

        private fun extractResponseCode(res: Map<String, Any?>): Int? {
            val dh = JsonCodec.asMap(res["data_headers"])
            val nested = dh?.entries?.firstOrNull { it.key.equals("result_code", ignoreCase = true) }?.value
            val vals = mutableSetOf<Int>()
            for (c in listOf(res["response_code"], res["result_code"], nested)) {
                if (c == null || c is Boolean) continue
                val n = JsonCodec.asLongOrNull(c) ?: return null
                vals.add(n.toInt())
            }
            return if (vals.size == 1) vals.first() else null
        }

        private fun findResourceVersionField(value: Any?, depth: Int = 0): Pair<Boolean, Any?> {
            if (depth > 4) return false to null
            when (value) {
                is Map<*, *> -> {
                    for ((k, v) in value) {
                        val norm = NON_ALNUM.replace((k ?: "").toString().lowercase(), "")
                        if (norm in setOf("resourceversion", "resversion", "resver")) {
                            return true to v
                        }
                    }
                    for (sub in listOf("data_headers", "data", "result", "payload")) {
                        if (value.containsKey(sub)) {
                            val subFound = findResourceVersionField(value[sub], depth + 1)
                            if (subFound.first) return subFound
                        }
                    }
                }
                is List<*> -> {
                    for (item in value.take(32)) {
                        val subFound = findResourceVersionField(item, depth + 1)
                        if (subFound.first) return subFound
                    }
                }
            }
            return false to null
        }

        private fun extractResourceVersion(value: Any?, depth: Int = 0): String? {
            val (found, raw) = findResourceVersionField(value, depth)
            if (!found) return null
            val rv = raw?.toString()?.trim() ?: return null
            return rv.takeIf { RES_VER_RE.matches(it) && (it.toLongOrNull() ?: 0L) > 0L }
        }

        private fun extractAppVersionHint(value: Any?, depth: Int = 0): String? {
            if (depth > 4 || value !is Map<*, *>) return null
            val targets = setOf("appver", "appversion", "requiredappver", "requiredappversion", "requiredversion", "clientversion")
            for ((k, v) in value) {
                val norm = NON_ALNUM.replace((k ?: "").toString().lowercase(), "")
                if (norm in targets) {
                    val s = (v as? String)?.trim()
                    if (s != null && APP_VER_RE.matches(s)) return s
                }
            }
            for (sub in listOf("data_headers", "data", "result", "payload")) {
                if (value.containsKey(sub)) extractAppVersionHint(value[sub], depth + 1)?.let { return it }
            }
            return null
        }

        private fun extractViewerId(res: Map<String, Any?>): String? {
            val keys = listOf("viewer_id", "ViewerId", "viewerId", "newViewerId", "new_viewer_id")
            for (c in listOf(res, JsonCodec.asMap(res["data_headers"]), JsonCodec.asMap(res["data"]))) {
                if (c == null) continue
                for (k in keys) {
                    val v = JsonCodec.asLongOrNull(c[k]) ?: continue
                    if (v > 0L) return v.toString()
                }
            }
            return null
        }

        private fun extractServerAuth(client: UmaClient, res: Map<String, Any?>): ByteArray? =
            UmaCrypto.issuedAuthFromHeader(client.lastResponseHeader) ?: UmaCrypto.authFromResponse(res)

        private fun versionIssue(value: Any?, depth: Int = 0): Pair<Boolean, Boolean> {
            if (depth > 4 || value == null) return false to false
            var app = false
            var res = false
            val terms = listOf("version mismatch", "version invalid", "unsupported version", "version outdated")
            when (value) {
                is Map<*, *> -> for ((k, v) in value) {
                    val norm = NON_ALNUM.replace((k ?: "").toString().lowercase(), "")
                    if (norm in setOf("invalidappver", "invalidappversion", "unsupportedappver", "unsupportedappversion")) app = true
                    else if (norm in setOf("invalidresver", "invalidresourceversion", "unsupportedresver", "unsupportedresourceversion")) res = true
                    else if (norm in setOf("versionmismatch", "versionerror")) { app = true; res = true }
                    else if (v is String) {
                        val low = v.lowercase()
                        if ("version" in low && terms.any { it in low }) { app = true; res = true }
                    }
                    val (sa, sr) = versionIssue(v, depth + 1)
                    app = app || sa
                    res = res || sr
                }
                is List<*> -> for (item in value.take(32)) {
                    val (sa, sr) = versionIssue(item, depth + 1)
                    app = app || sa
                    res = res || sr
                }
                is String -> {
                    val low = value.lowercase()
                    if (terms.any { it in low }) { app = true; res = true }
                }
            }
            return app to res
        }

        fun bootstrapHeadlessAuth(
            store: RuntimeStore,
            http: OkHttpClient,
            provider: SteamTicketProvider,
            deviceState: DeviceStateRecord? = null,
            persistDevice: Boolean = true,
        ): Pair<UmaClient, LinkedHashMap<String, Any?>> {
            val ticket = try {
                provider.ensureLease()
            } catch (exc: SteamTicketException) {
                throw HeadlessAuthException("Steam ticket failed during bootstrap: ${exc.message}", cause = exc)
            }
            return bootstrapWithTicket(
                store = store,
                http = http,
                steamId = provider.steamId,
                ticket = ticket,
                provider = provider,
                deviceState = deviceState,
                persistDevice = persistDevice,
            )
        }

        internal fun bootstrapWithTicket(
            store: RuntimeStore,
            http: OkHttpClient,
            steamId: String,
            ticket: String,
            provider: SteamTicketProvider? = null,
            deviceState: DeviceStateRecord? = null,
            persistDevice: Boolean = true,
        ): Pair<UmaClient, LinkedHashMap<String, Any?>> {
            val steamIdHash = DeviceIdentity.computeSteamIdHash(steamId)
            val stable = deviceState?.takeIf { it.steamIdHash == steamIdHash }
                ?: runCatching { DeviceIdentity.readDeviceState(store.deviceFile, expectedSteamIdHash = steamIdHash) }.getOrNull()

            val timing = TimingDna(store.timingSeedFile)
            val freshIdentity = stable == null

            val udid = stable?.udid ?: UUID.randomUUID().toString()
            val device = DeviceIdentity.runtimeDeviceFields(udid, stable?.deviceId, store)
            val resVer = stable?.resourceVersion ?: DeviceIdentity.DEFAULT_RES_VER
            val needsProbe = stable == null || !stable.resourceVersionKnown
            val stableViewer = stable?.viewerId
            val stableAuth = if (stable == null) ByteArray(0) else UmaCrypto.hexToBytes(stable.authKeyHex)

            val (_, appVer) = lookupAppleAppVersion(http)
            val client = UmaClient(
                http = http,
                udidStr = udid,
                deviceId = device["device_id"].toString(),
                deviceName = device["device_name"].toString(),
                graphicsDevice = device["graphics_device_name"].toString(),
                ipAddress = device["ip_address"].toString(),
                platformOs = device["platform_os_version"].toString(),
                viewerId = stableViewer?.toLong() ?: 0L,
                authKeyHex = if (stableAuth.isNotEmpty()) UmaCrypto.bytesToHex(stableAuth) else "",
                steamId = steamId,
                steamTicket = ticket,
                appVer = appVer,
                resVer = resVer,
                provider = provider,
                timing = timing,
            )

            var succeeded = false
            try {
                if (needsProbe) {
                    runCatching {
                        client.probeResourceVersion(LinkedHashMap(device).apply {
                            put("steam_id", client.steamId)
                            put("steam_session_ticket", client.steamTicket)
                        })
                    }
                }

                var issuedViewer: String
                var issuedAuth: ByteArray

                if (freshIdentity) {
                    client.sid = UmaCrypto.makeSid("0", udid)
                    val socialViewer = try {
                        val socialRes = client.call(
                            "account/get_by_social_account",
                            mapOf(
                                "openid" to client.steamId,
                                "openid_type" to 5,
                                "authentication_token" to client.steamTicket,
                                "not_return_error" to true,
                                "steam_id" to client.steamId,
                                "steam_session_ticket" to client.steamTicket,
                            ),
                            authOverride = ByteArray(0),
                            viewerHeaderOverride = "0",
                            skipCommon = true,
                        )
                        extractViewerId(socialRes)
                    } catch (exc: StateRecoveryException) {
                        if (exc.code == 708) null else {
                            throw HeadlessAuthException(
                                "Social account lookup failed: ${exc.message}",
                                code = exc.code,
                                endpoint = "account/get_by_social_account",
                                cause = exc,
                            )
                        }
                    }
                    if (socialViewer != null) {
                        client.sid = UmaCrypto.makeSid(socialViewer, udid)
                        val startPayload = client.buildCommon(viewerOverride = 0L).apply {
                            remove("viewer_id")
                            put("attestation_type", 0)
                            put("device_token", null)
                        }
                        val startRes = try {
                            client.call(
                                "tool/start_session",
                                startPayload,
                                authOverride = ByteArray(0),
                                viewerHeaderOverride = socialViewer,
                                skipCommon = true,
                            )
                        } catch (exc: StateRecoveryException) {
                            throw HeadlessAuthException(
                                "Fresh start_session failed: ${exc.message}",
                                code = exc.code,
                                endpoint = "tool/start_session",
                                cause = exc,
                            )
                        }
                        requireNonTutorialStart(startRes)
                        issuedAuth = extractServerAuth(client, startRes)?.takeIf { it.size == 48 }
                            ?: throw HeadlessAuthException("start_session: no 164-byte auth_key", code = 1, endpoint = "tool/start_session")
                        issuedViewer = extractViewerId(startRes) ?: socialViewer
                    } else {
                        client.sid = UmaCrypto.makeSid("0", udid)
                        val prePayload = linkedMapOf<String, Any?>(
                            "attestation_type" to 0,
                            "button_info" to "",
                            "carrier" to "",
                            "device_token" to null,
                            "dmm_onetime_token" to null,
                            "dmm_viewer_id" to null,
                        ).apply {
                            putAll(device)
                            put("keychain", 0)
                            put("steam_id", client.steamId)
                            put("steam_session_ticket", client.steamTicket)
                            put("viewer_id", 0)
                        }
                        val preRes = try {
                            client.call(
                                "tool/pre_signup",
                                prePayload,
                                authOverride = ByteArray(0),
                                viewerHeaderOverride = "",
                                skipCommon = true,
                            )
                        } catch (exc: StateRecoveryException) {
                            throw HeadlessAuthException("pre_signup failed: ${exc.message}", code = exc.code, endpoint = "tool/pre_signup", cause = exc)
                        }
                        val preData = JsonCodec.asMap(preRes["data"])
                        if (preData == null || preData["enable_steam_account"] != true) {
                            throw HeadlessAuthException("pre_signup: enrollment not enabled", code = 1, endpoint = "tool/pre_signup")
                        }
                        var country = ""
                        for (entry in JsonCodec.asList(preData["country_list"]) ?: emptyList()) {
                            val cand = when (entry) {
                                is Map<*, *> -> (entry["country"] ?: "").toString().trim()
                                else -> (entry ?: "").toString().trim()
                            }
                            if (cand.isNotEmpty()) {
                                country = cand
                                break
                            }
                        }
                        if (country.isEmpty()) {
                            throw HeadlessAuthException("pre_signup: country_list empty", code = 1, endpoint = "tool/pre_signup")
                        }
                        client.sid = UmaCrypto.makeSid("0", udid)
                        val signupPayload = linkedMapOf<String, Any?>(
                            "credential" to "",
                            "error_code" to 0,
                            "error_message" to "",
                            "attestation_type" to 0,
                            "optin_user_birth" to 199001,
                            "dma_state" to 0,
                            "country" to country,
                            "viewer_id" to 0,
                        ).apply {
                            putAll(device)
                            put("steam_id", client.steamId)
                            put("steam_session_ticket", client.steamTicket)
                        }
                        val signupRes = try {
                            client.call(
                                "tool/signup",
                                signupPayload,
                                authOverride = ByteArray(0),
                                viewerHeaderOverride = "0",
                                skipCommon = true,
                            )
                        } catch (exc: StateRecoveryException) {
                            throw HeadlessAuthException("signup failed: ${exc.message}", code = exc.code, endpoint = "tool/signup", cause = exc)
                        }
                        val signupViewer = extractViewerId(signupRes)
                        val signupAuth = extractServerAuth(client, signupRes)?.takeIf { it.size == 48 }
                        if (signupViewer == null || signupAuth == null) {
                            throw HeadlessAuthException("signup: no viewer_id or 48-byte auth_key", code = 1, endpoint = "tool/signup")
                        }
                        client.viewerId = signupViewer.toLong()
                        client.authKeyHex = UmaCrypto.bytesToHex(signupAuth)
                        client.sid = UmaCrypto.makeSid(signupViewer, udid)
                        val startRes = try {
                            client.call(
                                "tool/start_session",
                                mapOf("attestation_type" to 0, "device_token" to null),
                            )
                        } catch (exc: StateRecoveryException) {
                            throw HeadlessAuthException(
                                "Post-signup start_session failed: ${exc.message}",
                                code = exc.code,
                                endpoint = "tool/start_session",
                                cause = exc,
                            )
                        }
                        requireNonTutorialStart(startRes)
                        val rotated = extractServerAuth(client, startRes)?.takeIf { it.size == 48 }
                        issuedAuth = rotated ?: signupAuth
                        issuedViewer = extractViewerId(startRes) ?: signupViewer
                    }
                } else {
                    client.viewerId = stableViewer!!.toLong()
                    client.authKeyHex = UmaCrypto.bytesToHex(stableAuth)
                    client.regenSid()
                    val startRes = try {
                        client.call("tool/start_session", mapOf("attestation_type" to 0, "device_token" to null))
                    } catch (exc: StateRecoveryException) {
                        throw HeadlessAuthException(
                            "start_session failed: ${exc.message}",
                            code = exc.code,
                            endpoint = "tool/start_session",
                            cause = exc,
                        )
                    }
                    val returnedVid = extractViewerId(startRes)
                    val rotatedAuth = extractServerAuth(client, startRes)
                    if (returnedVid != null && returnedVid != stableViewer) {
                        if (rotatedAuth == null || rotatedAuth.size != 48) {
                            throw HeadlessAuthException("viewer_id changed without fresh auth_key", code = 1, endpoint = "tool/start_session")
                        }
                        issuedViewer = returnedVid
                        issuedAuth = rotatedAuth
                    } else {
                        issuedViewer = returnedVid ?: stableViewer
                        issuedAuth = rotatedAuth ?: stableAuth
                    }
                }

                client.viewerId = issuedViewer.toLong()
                client.authKeyHex = UmaCrypto.bytesToHex(issuedAuth)

                var rebootstrapDone = false
                lateinit var loadRes: LinkedHashMap<String, Any?>
                while (true) {
                    try {
                        loadRes = client.call("load/index", mapOf("adid" to ""))
                        break
                    } catch (exc: StateRecoveryException) {
                        if (exc.code == 709) {
                            throw HeadlessAuthException(
                                "Steam account linked to different user data (rc=709): ${exc.message}",
                                code = 709,
                                endpoint = "load/index",
                                cause = exc,
                            )
                        }
                        if (!rebootstrapDone && exc.code == 217) {
                            rebootstrapDone = true
                            client.regenSid()
                            val s2 = try {
                                client.call("tool/start_session", mapOf("attestation_type" to 0, "device_token" to null))
                            } catch (startExc: StateRecoveryException) {
                                throw HeadlessAuthException(
                                    "217 start_session retry failed: ${startExc.message}",
                                    code = startExc.code,
                                    endpoint = "tool/start_session",
                                    cause = startExc,
                                )
                            }
                            requireNonTutorialStart(s2)
                            val a2 = extractServerAuth(client, s2)
                            val v2 = extractViewerId(s2)
                            if (v2 != null && v2 != issuedViewer) {
                                if (a2 == null || a2.size != 48) {
                                    throw HeadlessAuthException("viewer_id changed without fresh auth_key", code = 1, endpoint = "tool/start_session")
                                }
                                issuedViewer = v2
                                client.viewerId = issuedViewer.toLong()
                            }
                            if (a2 != null && a2.size == 48) {
                                issuedAuth = a2
                                client.authKeyHex = UmaCrypto.bytesToHex(a2)
                            }
                            continue
                        }
                        throw HeadlessAuthException("load/index failed: ${exc.message}", code = exc.code, endpoint = "load/index", cause = exc)
                    }
                }

                if (freshIdentity || rebootstrapDone) {
                    requireValidLoadIndex(loadRes)
                }

                val loadAuth = extractServerAuth(client, loadRes)
                val loadVid = extractViewerId(loadRes)
                if (loadVid != null && loadVid != issuedViewer) {
                    if (loadAuth == null || loadAuth.size != 48) {
                        throw HeadlessAuthException("viewer_id changed without fresh auth_key", code = 1, endpoint = "load/index")
                    }
                    issuedViewer = loadVid
                    issuedAuth = loadAuth
                } else if (loadAuth != null && loadAuth.size == 48) {
                    issuedAuth = loadAuth
                }

                client.viewerId = issuedViewer.toLong()
                client.authKeyHex = UmaCrypto.bytesToHex(issuedAuth)
                client.refreshCachedAccountState(JsonCodec.asMap(loadRes["data"]), replaceItems = true)

                val record = DeviceStateRecord(
                    udid = udid,
                    deviceId = client.deviceId,
                    viewerId = issuedViewer,
                    authKeyHex = UmaCrypto.bytesToHex(issuedAuth),
                    steamIdHash = steamIdHash,
                    resourceVersion = client.resVer,
                )
                if (persistDevice) {
                    DeviceIdentity.writeDeviceState(store.deviceFile, record)
                    client.deviceStatePath = store.deviceFile
                } else {
                    client.deviceStatePath = null
                }
                client.deviceState = record
                succeeded = true
                return client to loadRes
            } finally {
                if (!succeeded) {
                    client.provider = null
                    client.close()
                }
            }
        }

        private fun requireNonTutorialStart(res: Map<String, Any?>) {
            val data = JsonCodec.asMap(res["data"])
                ?: throw HeadlessAuthException("start_session: no is_tutorial", code = 1, endpoint = "tool/start_session")
            val isTut = data["is_tutorial"] as? Boolean
                ?: throw HeadlessAuthException("start_session: is_tutorial not boolean", code = 1, endpoint = "tool/start_session")
            if (isTut) {
                throw HeadlessAuthException("start_session: tutorial not initialized", code = 1, endpoint = "tool/start_session")
            }
        }

        private fun requireValidLoadIndex(res: Map<String, Any?>) {
            val data = JsonCodec.asMap(res["data"])
                ?: throw HeadlessAuthException("load/index: no data", code = 1, endpoint = "load/index")
            val userInfo = JsonCodec.asMap(data["user_info"])
                ?: throw HeadlessAuthException("load/index: no user_info", code = 1, endpoint = "load/index")
            val tutStep = userInfo["tutorial_step"]
            if (tutStep == null || tutStep is Boolean || JsonCodec.asLongOrNull(tutStep) == null) {
                throw HeadlessAuthException("load/index: tutorial_step not an integer", code = 1, endpoint = "load/index")
            }
        }
    }
}

private fun TimingDna.Companion.makeRaceOutFallback(viewerId: Long, scenarioId: Int): String =
    JsonCodec.encode(
        linkedMapOf(
            "ViewerId" to viewerId,
            "DeviceId" to 4,
            "ScenarioId" to scenarioId,
            "ClickPosX" to 9910000,
            "ClickPosY" to 1440000,
            "ClickServerTime" to (System.currentTimeMillis() / 1000L - 3L),
        )
    )

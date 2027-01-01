package top.mayano.sweepy.core

import com.google.gson.Gson
import com.google.gson.GsonBuilder
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URLDecoder
import java.nio.file.Files
import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.round

class CareerBusyException(message: String) : IllegalStateException(message)

class SweepyEngine(
    val store: RuntimeStore,
    val assets: AssetSource,
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build(),
    val uqlUrl: String = resolveUqlUrl(),
    val updateService: UpdateService = NoOpUpdateService,
    val bridgeToken: String = "",
    val appVersion: String = "8",
    var onRunnerStateChanged: ((Boolean) -> Unit)? = null,
) : Closeable {
    val bootId: String = PrivateFiles.randomHex(16)
    val resolvedAppVersion: String
        get() = if (updateService !== NoOpUpdateService) {
            updateService.buildInfo.normalizedVersion
        } else {
            ReleaseVersion.stripPrefix(appVersion).ifEmpty { "8" }
        }
    val catalog = Catalog(assets)
    @Volatile internal var dailyRaces = newDailies()
        private set
    @Volatile var runner = newRunner()
        private set

    private val veteransTransferActive = AtomicInteger(0)
    private val careerStopping = AtomicBoolean(false)
    private val dailiesStopping = AtomicBoolean(false)

    val automationRunning: Boolean get() = runner.running || dailyRaces.running

    fun activeDailyStatus(): Map<String, Any?>? = dailyRaces.takeIf { it.running }?.snapshot()

    fun stopDailyRaces() {
        dailiesStopping.set(true)
        try {
            dailyRaces.stop()
        } finally {
            dailiesStopping.set(false)
        }
    }

    private fun newDailies() = DailyRaces(assets) { active -> onRunnerStateChanged?.invoke(active) }

    private fun newRunner() = CareerRunner(
        accountSalt = store.accountSalt(),
        runtimeDir = store.runtimeDir,
        catalog = catalog,
        onRunningChanged = { active -> onRunnerStateChanged?.invoke(active) },
    ).also { r ->
        val settings = store.loadSettings()
        r.setBurnClocks(settings.burnClocks)
        r.setLoopConfig(settings.loopConfig)
    }

    private val stateLock = Any()
    private val authLock = ReentrantLock()
    private val authSettleLock = ReentrantLock()
    private val authSettleCond = authSettleLock.newCondition()
    @Volatile private var loggedInFlag: Boolean = false
    @Volatile private var authRestoreStarted: Boolean = false
    @Volatile private var authRestoreSettled: Boolean = false

    private var provider: SteamTicketProvider? = null
    private var client: UmaClient? = null
    private var activeBrain: BrainClient? = null
    private var rosterSession = java.util.UUID.randomUUID().toString()
    private var rawAccountData: LinkedHashMap<String, Any?>? = null
    private var rawAccountLoadedAtMs: Long = 0L
    private var rawAccountUtcDay: String = ""
    private var lastRefreshError: String = ""
    private var dashboard: LinkedHashMap<String, Any?>? = null
    private var deviceState: DeviceStateRecord? = readDiskDeviceState()
    private var brainOnline: Boolean = false
    private var brainHealth: Map<String, Any?>? = null
    private var brainProbeAtMs: Long = 0L
    private var syncedFinishedMarker: Int? = null
    private var lastQrUrl: String = ""
    private var pendingAuthActive: Boolean = false
    private var memoryRefreshTokenPending: Boolean = false
    private val uqlCache = LinkedHashMap<String, Pair<Long, LinkedHashMap<String, Any?>>>()
    private val uqlKeyLastAtMs = LinkedHashMap<String, Long>()

    fun isLoggedIn(): Boolean = loggedInFlag

    fun awaitInitialAuthSettled(initialWaitMs: Long = 3000L, totalWaitMs: Long = 15000L) {
        if (loggedInFlag || authRestoreSettled) return
        val startNs = System.nanoTime()
        val initialDeadlineNs = startNs + initialWaitMs * 1_000_000L
        val totalDeadlineNs = startNs + totalWaitMs * 1_000_000L
        authSettleLock.withLock {
            while (!loggedInFlag && !authRestoreSettled) {
                val nowNs = System.nanoTime()
                val deadlineNs = if (authRestoreStarted) totalDeadlineNs else initialDeadlineNs
                val remNs = deadlineNs - nowNs
                if (remNs <= 0L) break
                try {
                    authSettleCond.awaitNanos(remNs)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        }
    }

    private fun markAuthRestoreSettled() {
        authRestoreSettled = true
        authSettleLock.withLock {
            authSettleCond.signalAll()
        }
    }

    fun hasPendingAuth(): Boolean = synchronized(stateLock) {
        client == null && pendingAuthActive
    }

    fun hasMemoryRefreshToken(): Boolean = synchronized(stateLock) {
        client == null && memoryRefreshTokenPending
    }

    fun isVeteransTransferActive(): Boolean = veteransTransferActive.get() > 0

    private fun requireNotUpdateApplying() {
        if (updateService.isApplyActive()) {
            throw UpdateBusyException(
                code = "update_in_progress",
                message = "Wait for the update to finish before starting this action.",
            )
        }
    }

    fun requireNotInstallCritical() {
        if (updateService.isInstallCritical()) {
            throw UpdateBusyException(
                code = "update_in_progress",
                message = "Wait for the update to finish before changing settings.",
            )
        }
    }

    private fun evaluateUpdateBlocker(checkAuthLockHeld: Boolean): UpdateBlockStatus? {
        if (careerStopping.get() || (runner.running && runner.snapshot()["stop_requested"] == true)) {
            return UpdateBlockStatus("career_stopping", "Wait for the career run to finish stopping before updating.")
        }
        if (runner.running) {
            return UpdateBlockStatus("career_running", "Stop the active career run before updating.")
        }
        if (dailyRaces.running || dailiesStopping.get()) {
            return UpdateBlockStatus("dailies_running", "Stop Dailies before updating.")
        }
        if (veteransTransferActive.get() > 0) {
            return UpdateBlockStatus("veterans_transfer_active", "Wait for the veteran transfer batch to finish before updating.")
        }
        if (hasMemoryRefreshToken()) {
            return UpdateBlockStatus("auth_in_progress", "Finish connecting your Steam session before updating.")
        }
        if (hasPendingAuth()) {
            return UpdateBlockStatus("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
        }
        if (checkAuthLockHeld && authLock.isLocked) {
            return UpdateBlockStatus("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
        }
        return null
    }

    fun healthPayload(): LinkedHashMap<String, Any?> = linkedMapOf(
        "ok" to true,
        "boot_id" to bootId,
        "version" to resolvedAppVersion,
        "platform" to "android",
        "restarting" to updateService.isRestarting(),
    )

    fun updateSnapshot(triggerBackgroundCheck: Boolean = false): LinkedHashMap<String, Any?> {
        val snap = updateService.snapshot(
            bootId = bootId,
            liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
            triggerBackgroundCheck = triggerBackgroundCheck,
        )
        if (updateService === NoOpUpdateService) {
            val cur = JsonCodec.asMutableMap(snap["current"])
            if (cur != null) {
                cur["version"] = resolvedAppVersion
                cur["label"] = "v$resolvedAppVersion"
                snap["current"] = cur
            }
        }
        return snap
    }

    fun updateStatusPayload(triggerBackgroundCheck: Boolean = false): LinkedHashMap<String, Any?> = linkedMapOf(
        "ok" to true,
        "update" to updateSnapshot(triggerBackgroundCheck = triggerBackgroundCheck),
    )

    fun checkForUpdate(force: Boolean): UpdateActionResponse = updateService.check(
        bootId = bootId,
        force = force,
        userInitiated = true,
        liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
    )

    fun applyUpdate(expectedTarget: String? = null): UpdateActionResponse {
        if (!authLock.tryLock()) {
            val blocker = UpdateBlockStatus("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
            return UpdateActionResponse(
                409,
                linkedMapOf(
                    "ok" to false,
                    "error" to blocker.reason,
                    "detail" to blocker.detail,
                    "update" to updateService.snapshot(bootId, blocker, false),
                ),
            )
        }
        return try {
            val blocker = evaluateUpdateBlocker(checkAuthLockHeld = false)
            if (blocker != null && blocker.reason != null) {
                UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to blocker.reason,
                        "detail" to blocker.detail,
                        "update" to updateService.snapshot(bootId, blocker, false),
                    ),
                )
            } else {
                updateService.apply(
                    bootId = bootId,
                    expectedTarget = expectedTarget,
                    acquireApplyGate = { evaluateUpdateBlocker(checkAuthLockHeld = false) },
                    recheckApplyGate = { recheckUpdateApplyGate() },
                )
            }
        } finally {
            authLock.unlock()
        }
    }

    fun recheckUpdateApplyGate(): UpdateBlockStatus? {
        if (!authLock.tryLock(2L, TimeUnit.SECONDS)) {
            return UpdateBlockStatus("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
        }
        return try {
            evaluateUpdateBlocker(checkAuthLockHeld = false)
        } finally {
            authLock.unlock()
        }
    }

    fun dismissUpdate(targetId: String): UpdateActionResponse = updateService.dismiss(
        bootId = bootId,
        targetId = targetId,
        liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
    )

    fun cancelUpdate(): UpdateActionResponse = updateService.cancel(
        bootId = bootId,
        liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
    )

    fun verifiedLatestReleaseTag(): String? = updateService.verifiedLatestReleaseTag()

    private fun uqlCacheKey(payload: Map<String, Any?>): String {
        val p = (payload["prompt"] ?: "").toString().trim().lowercase().replace(Regex("\\s+"), " ")
        val prev = (payload["previous_uql"] ?: "").toString().trim()
        val fb = (payload["feedback"] ?: "").toString().trim().lowercase().replace(Regex("\\s+"), " ")
        return "$p\u0000$prev\u0000$fb"
    }

    internal fun uqlTrimResponse(parsed: Map<String, Any?>, cachedOverride: Boolean? = null): LinkedHashMap<String, Any?> = linkedMapOf(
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

    internal fun uqlCacheGet(payload: Map<String, Any?>): LinkedHashMap<String, Any?>? {
        val key = uqlCacheKey(payload)
        val nowMs = System.nanoTime() / 1_000_000L
        synchronized(stateLock) {
            val entry = uqlCache[key] ?: return null
            if (nowMs >= entry.first) {
                uqlCache.remove(key)
                return null
            }
            return LinkedHashMap(entry.second).apply { put("cached", true) }
        }
    }

    internal fun uqlCachePut(payload: Map<String, Any?>, parsed: Map<String, Any?>) {
        val uqlStr = (parsed["uql"] ?: "").toString().trim()
        if (parsed["valid"] != true || uqlStr.isEmpty()) return
        val key = uqlCacheKey(payload)
        val nowMs = System.nanoTime() / 1_000_000L
        val trimmed = uqlTrimResponse(parsed, cachedOverride = false)
        synchronized(stateLock) {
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

    internal fun uqlAcquireKeySlot(): Pair<String, Int> {
        val apiKey = store.loadSettings().apiKey.trim()
        if (apiKey.isEmpty()) return "" to -1
        val kh = sha256Hex(apiKey)
        val nowMs = System.nanoTime() / 1_000_000L
        synchronized(stateLock) {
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

    internal fun uqlSyncKeyCooldown(apiKey: String, retryAfter: Int) {
        if (apiKey.isEmpty() || retryAfter <= 0) return
        val kh = sha256Hex(apiKey)
        val nowMs = System.nanoTime() / 1_000_000L
        val clampedMs = (retryAfter.coerceAtMost(10)) * 1000L
        synchronized(stateLock) {
            uqlKeyLastAtMs[kh] = nowMs - (10_000L - clampedMs).coerceAtLeast(0L)
        }
    }

    private fun utcDayNow(): String = UTC_DAY_FMT.format(Instant.now())

    private fun readDiskDeviceState(): DeviceStateRecord? =
        runCatching { DeviceIdentity.readDeviceState(store.deviceFile) }.getOrNull()

    private fun getProvider(token: String? = null): SteamTicketProvider {
        var oldProv: SteamTicketProvider? = null
        val next = synchronized(stateLock) {
            if (!token.isNullOrBlank() && provider != null) {
                oldProv = provider
                provider = null
            }
            provider ?: SteamTicketProvider(store, http, token = token).also { provider = it }
        }
        oldProv?.close()
        return next
    }

    private fun applyTurnDelay(c: UmaClient, delay: TurnDelayConfig) {
        c.timing?.let { t ->
            t.disabled = delay.disabled
            if (!t.disabled) {
                t.turnMin = delay.min
                t.turnMax = delay.max
            }
        }
    }

    private fun completeUmaLogin(prov: SteamTicketProvider): LinkedHashMap<String, Any?> = authLock.withLock {
        val already = synchronized(stateLock) { client != null && dashboard != null }
        if (already) {
            return sessionPayload().apply {
                put("status", "approved")
                put("logged_in", true)
            }
        }
        val currentDev = synchronized(stateLock) { deviceState }
        val (umaClient, bootRes) = UmaClient.bootstrapHeadlessAuth(
            store = store,
            http = http,
            provider = prov,
            deviceState = currentDev,
            persistDevice = true,
        )
        try {
            umaClient.onDeviceStateUpdated = { rec ->
                synchronized(stateLock) {
                    if (client === umaClient) deviceState = rec
                }
            }
            val settings = store.loadSettings()
            applyTurnDelay(umaClient, settings.turnDelay)
            val bootInner = StateStripper.unwrapData(bootRes)
            val rawData = if (listOf("user_info", "card_list", "tp_info").any { it in bootInner }) {
                LinkedHashMap(bootInner)
            } else {
                LinkedHashMap(StateStripper.unwrapData(umaClient.login(readInfo = false)))
            }
            if (rawData.isEmpty()) throw IllegalStateException("Login returned no account data")

            val activeLight = JsonCodec.asMap(rawData["single_mode_chara_light"] ?: rawData["single_mode_chara"])
            val activeScen = JsonCodec.asInt(activeLight?.get("scenario_id"), 0)
            val careerRes = if (activeScen in supportedScenarioIds()) {
                runCatching { umaClient.loadCareer(activeScen) }.getOrNull()
            } else {
                null
            }
            val dash = catalog.formatAccountStatus(rawData, careerData = careerRes)
            val devRec = umaClient.deviceState
            val oldClient: UmaClient?
            synchronized(stateLock) {
                oldClient = client
                client = umaClient
                rosterSession = java.util.UUID.randomUUID().toString()
                rawAccountData = rawData
                rawAccountLoadedAtMs = System.nanoTime() / 1_000_000L
                rawAccountUtcDay = utcDayNow()
                lastRefreshError = ""
                dashboard = dash
                loggedInFlag = true
                pendingAuthActive = false
                memoryRefreshTokenPending = false
                if (devRec != null) deviceState = devRec
            }
            if (oldClient != null && oldClient !== umaClient) {
                if (oldClient.provider === prov) oldClient.provider = null
                oldClient.close()
            }
        } catch (t: Throwable) {
            umaClient.provider = null
            umaClient.close()
            throw t
        }
        val devSnapshot = synchronized(stateLock) { deviceState?.toMap() }
        markAuthRestoreSettled()
        sessionPayload().apply {
            put("status", "approved")
            devSnapshot?.let { put("device_state", it) }
        }
    }

    private fun syncRunnerSettlement() {
        val current = runner
        val (latest, marker) = current.latestAccountSnapshot()
        if (latest == null) return
        synchronized(stateLock) {
            if (current !== runner || syncedFinishedMarker == marker) return
            syncedFinishedMarker = marker
            applyAccountSnapshot(latest)
        }
    }

    private fun applyAccountSnapshot(data: Map<String, Any?>, careerData: Map<String, Any?>? = null) {
        val latest = LinkedHashMap(data)
        if ("trained_chara_array" !in latest && "trained_chara" !in latest) {
            val roster = rawAccountData?.get("trained_chara_array") ?: rawAccountData?.get("trained_chara")
            if (roster is List<*>) latest["trained_chara_array"] = roster
        }
        if ("user_info" !in latest) {
            for (pkey in ACCOUNT_PROTECTION_KEYS) {
                if (pkey !in latest && rawAccountData?.containsKey(pkey) == true) {
                    latest[pkey] = rawAccountData?.get(pkey)
                }
            }
        } else if ("room_match_entry_chara_id_array" !in latest && rawAccountData?.get("room_match_entry_chara_id_array") is List<*>) {
            latest["room_match_entry_chara_id_array"] = rawAccountData?.get("room_match_entry_chara_id_array")
        }
        val nextDash = catalog.formatAccountStatus(latest, careerData)
        val prevCar = JsonCodec.asMap(dashboard?.get("career"))
        val nextCar = JsonCodec.asMutableMap(nextDash["career"])
        if (prevCar != null && nextCar != null &&
            JsonCodec.asLong(prevCar["single_mode_chara_id"]) > 0 &&
            prevCar["single_mode_chara_id"] == nextCar["single_mode_chara_id"]
        ) {
            val keys = mutableListOf("aptitudes", "mandatory_turns", "race_history", "support_card_ids", "won_g1s")
            val priorWins = JsonCodec.asList(prevCar["parent_g1_wins"])
            nextCar["parent_g1_wins"] = JsonCodec.asList(nextCar["parent_g1_wins"]).orEmpty()
                .mapIndexed { i, wins -> wins ?: priorWins?.getOrNull(i) }
            if (prevCar["turn"] == nextCar["turn"]) {
                keys.add("gm")
                JsonCodec.asMap(prevCar["stats"])?.let { stats ->
                    nextCar["stats"] = stats + JsonCodec.asMap(nextCar["stats"]).orEmpty()
                }
            }
            for (key in keys) {
                if (key !in nextCar && key in prevCar) nextCar[key] = prevCar[key]
            }
        }
        rawAccountData = latest
        dashboard = nextDash
    }

    private fun mergeRefreshedAccount(rawData: Map<String, Any?>, source: UmaClient? = null): LinkedHashMap<String, Any?> {
        val latest = StateStripper.unwrapData(rawData)
        if (latest.isEmpty()) throw IllegalStateException("Account refresh returned no data")
        return synchronized(stateLock) {
            if (source != null && source !== client) throw IllegalStateException("Account changed during refresh")
            val prev = LinkedHashMap(rawAccountData.orEmpty())
            val merged: LinkedHashMap<String, Any?>
            if ("user_info" in latest) {
                merged = LinkedHashMap(latest)
                if ("trained_chara_array" !in merged && "trained_chara" !in merged) {
                    val roster = prev["trained_chara_array"] ?: prev["trained_chara"]
                    if (roster is List<*>) merged["trained_chara_array"] = roster
                    for (pkey in ROSTER_PROTECTION_KEYS) {
                        if (pkey !in merged && prev[pkey] is List<*>) merged[pkey] = prev[pkey]
                    }
                } else if ("room_match_entry_chara_id_array" !in merged && prev["room_match_entry_chara_id_array"] is List<*>) {
                    merged["room_match_entry_chara_id_array"] = prev["room_match_entry_chara_id_array"]
                }
                rawAccountLoadedAtMs = System.nanoTime() / 1_000_000L
                rawAccountUtcDay = utcDayNow()
            } else {
                merged = prev
                merged.remove("single_mode_chara_light")
                merged.remove("single_mode_chara")
                if ("trained_chara_array" in latest || "trained_chara" in latest) {
                    merged.remove("trained_chara_array")
                    merged.remove("trained_chara")
                }
                merged.putAll(latest)
            }
            applyAccountSnapshot(merged)
            merged
        }
    }

    private fun dashboardRunner(): LinkedHashMap<String, Any?> {
        val snap = runner.snapshot()
        val career = synchronized(stateLock) { JsonCodec.asMap(dashboard?.get("career")) }
        if (snap["running"] == true) return snap
        val outdated = career != null && (
            JsonCodec.asLong(career["single_mode_chara_id"]) <= 0 ||
            career["single_mode_chara_id"] != snap["single_mode_chara_id"] ||
            JsonCodec.asInt(snap["turn"]) in 1 until JsonCodec.asInt(career["turn"])
        )
        if (outdated || (career == null && snap["stopped"] == true)) {
            return linkedMapOf("running" to false, "finished" to false, "status" to "idle", "turn" to 0, "history" to emptyList<Any>())
        }
        return snap
    }

    private fun accountView(runnerSnap: Map<String, Any?>): LinkedHashMap<String, Any?>? {
        val (dash, logged) = synchronized(stateLock) {
            val d = dashboard?.let { JsonCodec.asMutableMap(JsonCodec.deepCopy(it)) }
            d to (client != null && d != null)
        }
        if (!logged || dash == null) return null
        val career = JsonCodec.asMutableMap(dash["career"])
        if (career != null) {
            val liveTurn = JsonCodec.asInt(runnerSnap["turn"], 0)
            val newer = runnerSnap["running"] == true || liveTurn > JsonCodec.asInt(career["turn"])
            if (liveTurn > JsonCodec.asInt(career["turn"], 0)) {
                career["turn"] = liveTurn
                career.remove("stats")
                career.remove("gm")
            }
            val liveApts = JsonCodec.asMap(runnerSnap["aptitudes"])
            if (liveApts != null && (newer || "aptitudes" !in career)) {
                career["aptitudes"] = LinkedHashMap(liveApts)
            }
            val liveRh = JsonCodec.asList(runnerSnap["race_history"])
            if (liveTurn > 0 && liveRh != null && (newer || "race_history" !in career)) {
                career["race_history"] = liveRh.mapNotNull { JsonCodec.asMap(it)?.let { m -> LinkedHashMap(m) } }
            }
            val liveSups = JsonCodec.asList(runnerSnap["support_card_ids"])
            if (!liveSups.isNullOrEmpty()) {
                career["support_card_ids"] = liveSups.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }
            }
            val liveCid = (runnerSnap["card_id"] ?: "").toString()
            if (liveCid.isNotEmpty() && (career["card_id"] ?: "").toString().isEmpty()) {
                career["card_id"] = liveCid
            }
            dash["career"] = career
        }
        return dash as? LinkedHashMap<String, Any?>
    }

    private fun refreshBrainStatus(settings: RuntimeSettings) {
        if (settings.apiKey.isEmpty() || settings.apiUrl.isEmpty()) {
            synchronized(stateLock) {
                brainOnline = false
                brainHealth = null
            }
            return
        }
        val now = System.nanoTime() / 1_000_000L
        synchronized(stateLock) {
            if (now - brainProbeAtMs < 5000L) return
            brainProbeAtMs = now
        }
        try {
            BrainClient(settings.apiUrl, settings.apiKey, http, timeoutSec = 3L).use { brain ->
                val health = brain.health()
                synchronized(stateLock) {
                    brainOnline = true
                    brainHealth = health
                }
            }
        } catch (_: Exception) {
            synchronized(stateLock) {
                brainOnline = false
                brainHealth = null
            }
        }
    }

    private fun refreshAccount(force: Boolean): Boolean {
        if (!force) return false
        val skip = synchronized(stateLock) {
            lastRefreshError = ""
            client == null || dashboard == null || runner.running || dailyRaces.running
        }
        if (skip) return false
        if (!authLock.tryLock()) return false
        try {
            val c = synchronized(stateLock) {
                if (runner.running || dailyRaces.running) return false
                client ?: return false
            }
            val raw = try {
                c.refreshAccount()
            } catch (exc: Exception) {
                synchronized(stateLock) { lastRefreshError = exc.message ?: "Refresh failed" }
                return false
            }
            val data = StateStripper.unwrapData(raw)
            if (data.isEmpty()) return false
            val light = JsonCodec.asMap(data["single_mode_chara_light"] ?: data["single_mode_chara"])
            val activeScen = JsonCodec.asInt(light?.get("scenario_id"), 0)
            val careerRes = if (activeScen in supportedScenarioIds()) {
                runCatching { c.loadCareer(activeScen) }.getOrNull()
            } else {
                null
            }
            synchronized(stateLock) {
                lastRefreshError = ""
                rawAccountLoadedAtMs = System.nanoTime() / 1_000_000L
                rawAccountUtcDay = utcDayNow()
                applyAccountSnapshot(data, careerRes)
            }
            return true
        } finally {
            authLock.unlock()
        }
    }

    fun accountSummary(refresh: Boolean = false): LinkedHashMap<String, Any?> {
        val acquired = refresh && authLock.tryLock()
        try {
            var (uma, raw) = synchronized(stateLock) {
                client to rawAccountData?.let { LinkedHashMap(it) }
            }
            check(uma != null) { "Not logged in" }
            if (refresh && (runner.running || dailyRaces.running)) {
                throw CareerBusyException("Finish or stop the active run before refreshing account")
            }
            if (acquired && !runner.running && !dailyRaces.running) {
                raw = mergeRefreshedAccount(uma.refreshAccount(), source = uma)
            }
            val acc = raw ?: throw IllegalStateException("No account data loaded")
            val dash = accountView(dashboardRunner()) ?: catalog.formatAccountStatus(acc)
            return linkedMapOf(
                "ok" to true,
                "account" to dash,
                "summary" to catalog.formatAccountSummary(acc),
                "veterans" to catalog.formatVeterans(acc),
            )
        } finally {
            if (acquired) authLock.unlock()
        }
    }

    private fun protectedVeteranReasons(raw: Map<String, Any?>): Map<Long, String> {
        val protected = mutableMapOf<Long, String>()
        fun mark(value: Any?, reason: String) {
            val tid = JsonCodec.asLongOrNull(value) ?: 0L
            if (tid > 0L && tid !in protected) protected[tid] = reason
        }
        JsonCodec.asMap(raw["user_info"])?.let { ui ->
            mark(ui["partner_chara_id"], "Star Uma")
        }
        JsonCodec.asList(raw["team_data_array"]).orEmpty().mapNotNull(JsonCodec::asMap).forEach {
            mark(it["trained_chara_id"], "Team")
        }
        JsonCodec.asList(raw["stadium_race_chara_id_array"]).orEmpty().forEach {
            mark(it, "Team Trials")
        }
        JsonCodec.asList(raw["trained_chara_favorite_array"]).orEmpty().mapNotNull(JsonCodec::asMap).forEach {
            mark(it["trained_chara_id"], "Favorite")
        }
        JsonCodec.asList(raw["room_match_entry_chara_id_array"]).orEmpty().forEach {
            mark(it, "Room match")
        }
        for (careerKey in listOf("single_mode_chara_light", "single_mode_chara")) {
            JsonCodec.asMap(raw[careerKey])?.let { career ->
                mark(career["succession_trained_chara_id_1"], "Active career")
                mark(career["succession_trained_chara_id_2"], "Active career")
            }
        }
        JsonCodec.asMap(raw["idle_single_mode_load_info"])?.let { idleInfo ->
            JsonCodec.asMap(idleInfo["single_mode_chara_light"])?.let { idleLight ->
                mark(idleLight["succession_trained_chara_id_1"], "Active career")
                mark(idleLight["succession_trained_chara_id_2"], "Active career")
            }
        }
        JsonCodec.asMap(raw["champions_info"])?.let { champ ->
            JsonCodec.asList(champ["entry_trained_chara_id_array"]).orEmpty().forEach {
                mark(it, "Champions")
            }
        }
        JsonCodec.asMap(raw["heroes_load_info"])?.let { heroes ->
            for (field in listOf("team_trained_chara_id_array", "entry_trained_chara_id_array")) {
                JsonCodec.asList(heroes[field]).orEmpty().forEach {
                    mark(it, "Heroes")
                }
            }
        }
        for ((playingKey, reason) in listOf(
            "daily_race_playing_info" to "Daily Race",
            "legend_race_playing_info" to "Legend Race",
            "daily_legend_race_playing_info" to "Legend Race",
        )) {
            JsonCodec.asMap(raw[playingKey])?.let { info ->
                val st = info["state"]
                if (st == null || (JsonCodec.asLongOrNull(st) ?: 0L) > 0L) {
                    mark(info["trained_chara_id"], reason)
                }
            }
        }
        JsonCodec.asMap(raw["challenge_match_load_info"])?.let { info ->
            val st = info["resume_state"]
            if (st == null || (JsonCodec.asLongOrNull(st) ?: 0L) > 0L) {
                mark(info["resume_trained_chara_id"], "Carnival")
            }
        }
        JsonCodec.asMap(raw["team_building_load_info"])?.let { info ->
            val st = info["state"]
            if (st == null || (JsonCodec.asLongOrNull(st) ?: 0L) > 0L) {
                mark(info["captain_id"], "Scout Race")
            }
        }
        return protected
    }

    private fun validTrainedCharaList(updated: Any?): List<Map<String, Any?>>? {
        if (updated !is List<*>) return null
        val rows = ArrayList<Map<String, Any?>>(updated.size)
        val seen = HashSet<Long>(updated.size)
        for (item in updated) {
            val row = JsonCodec.asMap(item) ?: return null
            val tid = JsonCodec.asLongOrNull(row["trained_chara_id"]) ?: return null
            if (tid <= 0L || !seen.add(tid)) return null
            rows.add(row)
        }
        return rows
    }

    private fun applyVerifiedTrainedCharas(uma: UmaClient, updated: List<Map<String, Any?>>): Pair<LinkedHashMap<String, Any?>, String> {
        return synchronized(stateLock) {
            if (client !== uma) throw IllegalStateException("Account changed during transfer")
            val merged = LinkedHashMap(rawAccountData.orEmpty())
            merged["trained_chara_array"] = updated
            if ("trained_chara" in merged) merged["trained_chara"] = updated
            rawAccountData = merged
            merged to rosterSession
        }
    }

    private fun buildRosterPayload(raw: Map<String, Any?>, rsession: String): Map<String, Any?> {
        val protected = protectedVeteranReasons(raw)
        val accountVid = JsonCodec.asMap(raw["user_info"])?.let { JsonCodec.asLongOrNull(it["viewer_id"]) } ?: 0L
        val fields = setOf("card_id", "factor_id_array", "factor_info_array", "win_saddle_id_array", "position_id")
        val own = fields + setOf(
            "trained_chara_id", "rank_score", "scenario_id", "is_locked", "create_time",
            "rank", "wins", "rarity", "fans", "support_card_list",
        )
        val vets = JsonCodec.asList(raw["trained_chara_array"] ?: raw["trained_chara"]).orEmpty().mapNotNull(JsonCodec::asMap)
        val rows = vets.mapNotNull { vet ->
            val tid = JsonCodec.asLongOrNull(vet["trained_chara_id"]) ?: 0L
            if (tid <= 0L) return@mapNotNull null
            val parents = JsonCodec.asList(vet["succession_chara_array"]).orEmpty().mapNotNull(JsonCodec::asMap)
                .filter { JsonCodec.asInt(it["position_id"]) in listOf(10, 20) }
                .map { it.filterKeys(fields::contains) }
            val ownerVid = JsonCodec.asLongOrNull(vet["owner_viewer_id"]) ?: 0L
            val vetVid = (JsonCodec.asLongOrNull(vet["viewer_id"]) ?: 0L).takeIf { it > 0L } ?: accountVid
            val reason = when {
                JsonCodec.asInt(vet["is_locked"], -1) != 0 -> "Locked"
                JsonCodec.asInt(vet["use_type"], -1) != 0 || JsonCodec.asInt(vet["is_saved"]) != 1 -> "Unavailable"
                ownerVid > 0L && vetVid > 0L && ownerVid != vetVid -> "Unavailable"
                else -> protected[tid]
            }
            vet.filterKeys(own::contains) + mapOf("parents" to parents, "protected" to reason)
        }
        return mapOf("ok" to true, "veterans" to rows, "roster_session" to rsession)
    }

    fun veteranRoster(refresh: Boolean, syncAccount: Boolean = true): Map<String, Any?> {
        if (!refresh) {
            val (uma, account, rsession) = synchronized(stateLock) {
                Triple(client, rawAccountData?.let { LinkedHashMap(it) }, rosterSession)
            }
            check(uma != null && account != null) { "Not logged in" }
            return buildRosterPayload(account, rsession)
        }
        return authLock.withLock {
            val (uma, account, initialSession) = synchronized(stateLock) {
                Triple(client, rawAccountData?.let { LinkedHashMap(it) }, rosterSession)
            }
            check(uma != null && account != null) { "Not logged in" }
            var currentSession = initialSession
            if (runner.running || dailyRaces.running) {
                throw CareerBusyException("Finish or stop the active run before refreshing veterans")
            }
            if (syncAccount) {
                mergeRefreshedAccount(uma.refreshAccount(), source = uma)
            }
            val data = StateStripper.unwrapData(uma.loadTrainedCharas())
            val updated = validTrainedCharaList(data["trained_chara_array"] ?: data["trained_chara"])
                ?: throw IllegalStateException("Could not verify roster")
            val raw = synchronized(stateLock) {
                if (client !== uma) throw IllegalStateException("Account changed during refresh")
                val merged = LinkedHashMap(rawAccountData ?: account)
                merged["trained_chara_array"] = updated
                if ("trained_chara" in merged) merged["trained_chara"] = updated
                for (key in ROSTER_PROTECTION_KEYS) {
                    if (data[key] is List<*>) merged[key] = data[key]
                }
                rawAccountData = merged
                currentSession = rosterSession
                LinkedHashMap(merged)
            }
            buildRosterPayload(raw, currentSession)
        }
    }

    fun transferVeterans(body: Map<String, Any?>): Map<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        veteransTransferActive.incrementAndGet()
        try {
        val (uma, currentSession) = synchronized(stateLock) { client to rosterSession }
        check(uma != null) { "Not logged in" }
        check(body["roster_session"] == currentSession) { "Account changed. Refresh your roster." }
        if (runner.running || dailyRaces.running) {
            throw CareerBusyException("Finish or stop the active run before transferring veterans")
        }
        val requested = JsonCodec.asList(body["veterans"]).orEmpty()
        require(body["confirmed"] == true && requested.isNotEmpty()) { "Select and confirm veterans first" }
        fun rows(snapshot: Map<String, Any?>): Map<Long, Map<String, Any?>> = JsonCodec.asList(snapshot["veterans"]).orEmpty()
            .mapNotNull(JsonCodec::asMap)
            .mapNotNull { row ->
                val tid = JsonCodec.asLongOrNull(row["trained_chara_id"]) ?: 0L
                if (tid > 0L) tid to row else null
            }
            .toMap()
        val beforeSnapshot = veteranRoster(refresh = true, syncAccount = true)
        val before = rows(beforeSnapshot)
        val ids = mutableListOf<Long>()
        for (entry in requested) {
            val item = JsonCodec.asMap(entry) ?: error("Invalid selection")
            val id = JsonCodec.asLongOrNull(item["trained_chara_id"]) ?: error("Invalid veteran")
            val v = before[id]
            check(id > 0L && id !in ids && v != null) { "Selection changed. Refresh your roster." }
            check(v["protected"] == null && listOf("card_id", "rank_score", "create_time").all {
                v[it]?.toString() == item[it]?.toString()
            }) { "A selected veteran is protected or changed. Refresh your roster." }
            ids.add(id)
        }
        var expectedIds = before.keys.toSet()
        val transferred = mutableListOf<Long>()
        var partialError: String? = null
        var latestSnapshot = beforeSnapshot
        val batches = ids.chunked(TRANSFER_BATCH_SIZE)
        for ((idx, batch) in batches.withIndex()) {
            if (idx > 0) {
                val timing = uma.timing
                if (timing != null) {
                    val delayMs = timing.sampleRetryDelayMs(850L, 1450L)
                    if (delayMs > 0L) Thread.sleep(delayMs)
                }
            }
            var response: LinkedHashMap<String, Any?>? = null
            val failure: Throwable? = try {
                response = uma.call(
                    "trained_chara/remove",
                    mapOf("trained_chara_id_array" to batch),
                    retry208 = 0,
                    retry205 = 0,
                    transportRetries = 0,
                    ticketRefreshBudget = 0,
                    appVersionRetryBudget = 0,
                    resourceVersionRetryBudget = 0,
                    transientRcBudget = 0,
                )
                null
            } catch (exc: StateRecoveryException) {
                val nonAmbiguous = !exc.ambiguous && (
                    exc.code in setOf(429, 101, 201, 203, 205, 501) || exc.recovery == "abort"
                )
                if (nonAmbiguous) {
                    if (transferred.isNotEmpty()) {
                        partialError = exc.message ?: "Transfer stopped"
                        break
                    }
                    throw exc
                }
                exc
            } catch (exc: Exception) {
                exc
            }
            val respData = if (response != null) StateStripper.unwrapData(response) else emptyMap()
            val directUpdated = validTrainedCharaList(respData["trained_chara_array"] ?: respData["trained_chara"])
            if (failure == null && directUpdated != null) {
                val returnedIds = directUpdated.mapNotNull { JsonCodec.asLongOrNull(it["trained_chara_id"]) }.toSet()
                check((expectedIds - batch.toSet()).all(returnedIds::contains)) {
                    "Transfer status unknown. Refresh your roster before trying again."
                }
                val (mergedRaw, mergedSession) = applyVerifiedTrainedCharas(uma, directUpdated)
                latestSnapshot = buildRosterPayload(mergedRaw, mergedSession)
                val batchRemoved = batch.filterNot(returnedIds::contains)
                transferred.addAll(batchRemoved)
                expectedIds = returnedIds
                if (batchRemoved.size < batch.size) break
                continue
            }
            val afterBatch = try {
                veteranRoster(refresh = true, syncAccount = false)
            } catch (exc: Exception) {
                if (failure is StateRecoveryException && !failure.ambiguous) {
                    if (transferred.isNotEmpty()) {
                        partialError = failure.message ?: "Transfer stopped"
                        break
                    }
                    throw failure
                }
                throw IllegalStateException("Transfer status unknown. Refresh your roster before trying again.", exc)
            }
            val remaining = rows(afterBatch)
            check((expectedIds - batch.toSet()).all(remaining::containsKey)) {
                "Transfer status unknown. Refresh your roster before trying again."
            }
            latestSnapshot = afterBatch
            val batchRemoved = batch.filterNot(remaining::containsKey)
            if (failure != null && batchRemoved.isEmpty() && transferred.isEmpty()) {
                throw IllegalStateException("Transfer failed. All selected veterans are still on your roster.", failure)
            }
            transferred.addAll(batchRemoved)
            expectedIds = remaining.keys
            if (failure != null) {
                partialError = failure.message ?: "Transfer stopped"
                break
            }
            if (batchRemoved.size < batch.size) break
        }
        val out = LinkedHashMap<String, Any?>(latestSnapshot)
        out["transferred"] = transferred
        if (partialError != null) out["partial_error"] = partialError
        out
        } finally {
            veteransTransferActive.decrementAndGet()
        }
    }

    fun sessionPayload(refresh: Boolean = false): LinkedHashMap<String, Any?> {
        syncRunnerSettlement()
        val refreshed = refreshAccount(force = refresh)
        val settings = store.loadSettings()
        refreshBrainStatus(settings)
        val runnerSnap = dashboardRunner()
        val snapState = synchronized(stateLock) {
            SessionSnapshotState(
                loggedIn = client != null && dashboard != null,
                brainOnline = brainOnline,
                brainHealth = brainHealth?.let { LinkedHashMap(it) },
                rawAccount = rawAccountData?.let { LinkedHashMap(it) },
                deviceStateMap = deviceState?.toMap(),
                refreshError = if (refresh && !refreshed) lastRefreshError else "",
                retryAfterSec = client?.retryAfterSeconds()?.let { round(it * 10.0) / 10.0 } ?: 0.0,
            )
        }
        val logged = snapState.loggedIn
        val bOnline = snapState.brainOnline
        val bHealth = snapState.brainHealth
        val rawAcc = snapState.rawAccount
        val cmEnabled = anyAceFactoryUnlocked()
        val cmCfg = LinkedHashMap(settings.cmConfig)
        if (!cmEnabled) cmCfg["cm_mode"] = false
        val parentEnabled = anyParentFarmerUnlocked()
        val validParentMap = catalog.validParentTurnPrograms().ifEmpty { null }
        val parentCfg = normalizeParentConfig(
            settings.parentConfig,
            validTurnPrograms = validParentMap,
        )
        val scoreCfg = normalizeScoreConfig(settings.scoreConfig)
        val loopCfg = normalizeLoopConfig(settings.loopConfig)
        var selScen = normalizeScenarioId(settings.selectedScenario, DEFAULT_SCENARIO_ID)
        var selMode = normalizeModelMode(settings.selectedMode, DEFAULT_MODEL_MODE)
        if (!isModelUnlocked(selScen, selMode)) {
            selMode = DEFAULT_MODEL_MODE
        }
        val (keySeed, keyRotated) = store.consumeApiKeySeedInfo()

        return linkedMapOf(
            "ok" to true,
            "boot_id" to bootId,
            "version" to resolvedAppVersion,
            "platform" to "android",
            "update" to updateSnapshot(triggerBackgroundCheck = true),
            "account_refreshed" to refreshed,
            "refresh_error" to snapState.refreshError,
            "retry_after_seconds" to snapState.retryAfterSec,
            "logged_in" to logged,
            "password_auth" to true,
            "brain" to linkedMapOf(
                "api_url" to settings.apiUrl,
                "has_api_key" to settings.apiKey.isNotEmpty(),
                "api_key_masked" to maskApiKey(settings.apiKey),
                "online" to bOnline,
                "health" to bHealth,
                "api_key_seed" to keySeed,
                "api_key_rotated" to keyRotated,
            ),
            "api_url" to settings.apiUrl,
            "has_api_key" to settings.apiKey.isNotEmpty(),
            "turn_delay" to settings.turnDelay.toMap(),
            "burn_clocks" to settings.burnClocks,
            "scenarios" to scenarioCapabilities(),
            "default_scenario" to DEFAULT_SCENARIO_ID,
            "selection" to linkedMapOf(
                "scenario_id" to selScen,
                "mode" to selMode,
            ),
            "cm_enabled" to cmEnabled,
            "cm_config" to cmCfg,
            "cm_catalog" to if (cmEnabled) catalog.cmMetadata() else null,
            "parent_enabled" to parentEnabled,
            "parent_config" to parentCfg,
            "score_config" to scoreCfg,
            "loop_config" to loopCfg,
            "parent_catalog" to if (parentEnabled) catalog.parentMetadata() else null,
            "uql_enabled" to AppConstants.UQL_ENABLED,
            "veterans" to if (cmEnabled && logged && rawAcc != null) catalog.formatVeterans(rawAcc) else emptyList<Any>(),
            "device_state" to snapState.deviceStateMap,
            "daily_legends" to dailyRaces.legends,
            "daily_tasks" to dailyRaces.tasks,
            "dailies_config" to normalizeDailyConfig(settings.dailyConfig),
            "dailies" to dailyRaces.snapshot(),
            "runner" to runnerSnap,
            "account_summary" to if (logged && rawAcc != null) catalog.formatAccountSummary(rawAcc) else null,
            "account" to accountView(runnerSnap),
        )
    }

    fun configureBrain(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val apiUrl = store.loadSettings().apiUrl
        val apiKey = (body["api_key"] ?: "").toString().trim()
        if (apiKey.isEmpty()) throw IllegalArgumentException("Enter an API key")
        val health = try {
            BrainClient(apiUrl, apiKey, http, timeoutSec = 3L).use { it.health() }
        } catch (exc: BrainApiException) {
            synchronized(stateLock) {
                brainOnline = false
                brainHealth = null
            }
            throw exc
        }
        val saved = store.setBrainConfig(apiUrl, apiKey)
        synchronized(stateLock) {
            brainOnline = true
            brainHealth = health
        }
        return linkedMapOf(
            "ok" to true,
            "online" to true,
            "api_url" to saved.apiUrl,
            "has_api_key" to saved.apiKey.isNotEmpty(),
            "health" to health,
        )
    }

    private fun finishSteamApproval(prov: SteamTicketProvider): LinkedHashMap<String, Any?> {
        try {
            prov.ensureLease()
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val (already, savedDev) = synchronized(stateLock) { (client != null) to deviceState }
        if (!already) {
            val sid = prov.steamId.trim()
            val keepSame = sid.isNotEmpty() && savedDev != null &&
                runCatching { DeviceIdentity.computeSteamIdHash(sid) == savedDev.steamIdHash }.getOrDefault(false)
            if (keepSame) {
                Files.deleteIfExists(store.deviceFile)
            } else {
                forgetDeviceState()
            }
        }
        val payload = completeUmaLogin(prov)
        prov.persistRefreshToken()
        runCatching { prov.currentToken() }.getOrNull()?.takeIf { it.isNotEmpty() }?.let {
            payload["refresh_token"] = it
        }
        payload["status"] = "approved"
        payload["logged_in"] = true
        return payload
    }

    private fun requireLoggedOutForAuth(actionLabel: String) {
        if (runner.running) throw IllegalStateException("Stop the run before $actionLabel")
        synchronized(stateLock) {
            if (client != null) throw IllegalStateException("Log out before switching accounts")
        }
    }

    fun qrStart(): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        requireLoggedOutForAuth("QR login")
        val prov = getProvider()
        val info = try {
            prov.startQrSession()
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val url = (info["challenge_url"] ?: "").toString()
        if (url.isEmpty()) throw IllegalStateException("Steam returned no QR URL")
        val svg = QrSvg.renderQrSvg(url)
        synchronized(stateLock) {
            lastQrUrl = url
            pendingAuthActive = true
            memoryRefreshTokenPending = false
        }
        linkedMapOf(
            "ok" to true,
            "challenge_url" to url,
            "qr_svg" to svg,
            "interval" to (info["interval"] ?: 2),
        )
    }

    private fun resolveSteamApproval(
        prov: SteamTicketProvider,
        res: Map<String, Any?>,
        body: Map<String, Any?> = emptyMap(),
    ): LinkedHashMap<String, Any?> {
        if (body["defer_login"] == true) {
            synchronized(stateLock) {
                pendingAuthActive = false
                memoryRefreshTokenPending = true
            }
            val out = linkedMapOf<String, Any?>(
                "ok" to true,
                "status" to "steam_approved",
                "logged_in" to false,
                "steam_id" to res["steam_id"],
            )
            runCatching { prov.currentToken() }.getOrNull()?.takeIf { it.isNotEmpty() }?.let {
                out["refresh_token"] = it
            }
            return out
        }
        synchronized(stateLock) { pendingAuthActive = false }
        return finishSteamApproval(prov)
    }

    fun finalizeSteamLogin(): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        val already = synchronized(stateLock) { client != null && dashboard != null }
        if (already) {
            return sessionPayload().apply {
                put("status", "approved")
                put("logged_in", true)
            }
        }
        val prov = getProvider()
        return try {
            check(prov.hasRefreshToken()) { "No approved Steam session to finalize" }
            finishSteamApproval(prov)
        } catch (exc: SteamTicketException) {
            steamErrorPayload(exc)
        }
    }

    fun credentialsStart(body: Map<String, Any?>): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        requireLoggedOutForAuth("signing in")
        val username = (body["username"] ?: "").toString()
        val password = (body["password"] ?: "").toString()
        val prov = getProvider()
        val res = try {
            prov.startCredentialsSession(username, password)
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val st = (res["status"] ?: "").toString()
        if (st == "approved") {
            return resolveSteamApproval(prov, res, body)
        }
        synchronized(stateLock) {
            pendingAuthActive = st !in setOf("rejected", "expired", "error", "cancelled")
        }
        return LinkedHashMap(res).apply { put("ok", true) }
    }

    fun credentialsSubmitCode(body: Map<String, Any?>): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        requireLoggedOutForAuth("verifying Steam Guard")
        val code = (body["code"] ?: "").toString()
        val codeType = JsonCodec.asLongOrNull(body["code_type"])?.toInt()
        val prov = getProvider()
        val res = try {
            prov.submitSteamGuardCode(code, codeType)
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val st = (res["status"] ?: "").toString()
        if (st == "approved") {
            return resolveSteamApproval(prov, res, body)
        }
        synchronized(stateLock) {
            pendingAuthActive = st !in setOf("rejected", "expired", "error", "cancelled")
        }
        return LinkedHashMap(res).apply { put("ok", true) }
    }

    fun qrPoll(body: Map<String, Any?> = emptyMap()): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        val prov = getProvider()
        val res = try {
            prov.pollQrSession()
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val st = (res["status"] ?: "pending").toString()
        if (st == "approved") {
            return resolveSteamApproval(prov, res, body)
        }
        if (st in setOf("expired", "rejected", "error", "cancelled")) {
            synchronized(stateLock) { pendingAuthActive = false }
        } else {
            synchronized(stateLock) { pendingAuthActive = true }
        }
        val challengeUrl = (res["challenge_url"] ?: "").toString()
        val out = linkedMapOf<String, Any?>(
            "ok" to true,
            "status" to st,
            "challenge_url" to challengeUrl,
            "steam_id" to res["steam_id"],
            "interval" to res["interval"],
            "had_remote_interaction" to (res["had_remote_interaction"] == true),
        )
        if (challengeUrl.isNotEmpty()) {
            val changed = synchronized(stateLock) {
                (challengeUrl != lastQrUrl).also { if (it) lastQrUrl = challengeUrl }
            }
            if (changed) out["qr_svg"] = QrSvg.renderQrSvg(challengeUrl)
        }
        return out
    }

    fun restoreSession(body: Map<String, Any?> = emptyMap()): LinkedHashMap<String, Any?> {
        authSettleLock.withLock {
            authRestoreStarted = true
            authSettleCond.signalAll()
        }
        val bodyKey = (body["api_key"] ?: "").toString().trim()
        val rawDev = JsonCodec.asMap(body["device"])
        val bodyToken = (body["refresh_token"] ?: "").toString().trim()
        try {
            return authLock.withLock {
                requireNotUpdateApplying()
                val logged = synchronized(stateLock) { client != null && dashboard != null }
                if (logged) return sessionPayload()
                if (rawDev != null) {
                    runCatching { DeviceIdentity.recordFromMap(rawDev) }.getOrNull()?.let { rec ->
                        synchronized(stateLock) {
                            if (deviceState == null || deviceState?.steamIdHash != rec.steamIdHash) {
                                deviceState = rec
                            }
                        }
                    }
                }
                if (bodyKey.isNotEmpty() && store.loadSettings().apiKey.isEmpty()) {
                    store.setApiKey(bodyKey)
                }
                val token = bodyToken.ifEmpty { store.readRefreshToken() ?: "" }
                if (token.isEmpty()) {
                    return linkedMapOf("ok" to true, "restored" to false, "reason" to "no_saved_token")
                }
                val prov = getProvider(token)
                try {
                    val payload = completeUmaLogin(prov)
                    payload["restored"] = true
                    payload
                } catch (exc: Exception) {
                    var toClose: SteamTicketProvider? = null
                    synchronized(stateLock) {
                        if (provider === prov && client == null) {
                            provider = null
                            toClose = prov
                        }
                    }
                    toClose?.close()
                    linkedMapOf("ok" to true, "restored" to false, "reason" to (exc.message ?: "restore failed"))
                }
            }
        } finally {
            markAuthRestoreSettled()
        }
    }

    private fun forgetDeviceState() {
        synchronized(stateLock) { deviceState = null }
        Files.deleteIfExists(store.deviceFile)
    }

    private fun teardown(forgetCredentials: Boolean) = authLock.withLock {
        dailyRaces.stop()
        runner.stop()
        val oldC: UmaClient?
        val oldP: SteamTicketProvider?
        val oldB: BrainClient?
        synchronized(stateLock) {
            oldC = client
            oldP = provider
            oldB = activeBrain
            client = null
            provider = null
            activeBrain = null
            rawAccountData = null
            rawAccountLoadedAtMs = 0L
            rawAccountUtcDay = ""
            lastRefreshError = ""
            dashboard = null
            loggedInFlag = false
            syncedFinishedMarker = null
            if (forgetCredentials) {
                runner = newRunner()
                dailyRaces = newDailies()
            }
            lastQrUrl = ""
            pendingAuthActive = false
            memoryRefreshTokenPending = false
            uqlCache.clear()
            uqlKeyLastAtMs.clear()
        }
        oldB?.close()
        if (oldC != null && oldC.provider === oldP) oldC.provider = null
        oldC?.close()
        oldP?.close()
        if (forgetCredentials) {
            store.clearCredentials(forgetApiKey = true)
            synchronized(stateLock) { deviceState = null }
        } else {
            runner.clearAccountData()
        }
    }

    fun logout(): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        teardown(forgetCredentials = true)
        linkedMapOf("ok" to true, "logged_in" to false)
    }

    fun setTurnDelay(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val cur = store.loadSettings().turnDelay
        val disabled = JsonCodec.asBool(body["disabled"], false)
        val minV = JsonCodec.asDouble(body["min"], cur.restoreMin)
        val maxV = JsonCodec.asDouble(body["max"], cur.restoreMax)
        val saved = store.setTurnDelay(minV, maxV, disabled)
        synchronized(stateLock) { client?.let { applyTurnDelay(it, saved) } }
        return LinkedHashMap(saved.toMap()).apply {
            put("ok", true)
            put("turn_delay", saved.toMap())
        }
    }

    fun setBurnClocks(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val enabled = JsonCodec.asBool(body["burn_clocks"], false)
        store.setBurnClocks(enabled)
        runner.setBurnClocks(enabled)
        return linkedMapOf("ok" to true, "burn_clocks" to enabled, "runner" to runner.snapshot())
    }

    fun setModeSelection(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val settings = store.loadSettings()
        val rawScen = if (body.containsKey("scenario_id")) body["scenario_id"] else settings.selectedScenario
        val rawMode = if (body.containsKey("mode")) body["mode"] else DEFAULT_MODEL_MODE
        val saved = store.setSelection(rawScen, rawMode)
        return linkedMapOf(
            "ok" to true,
            "selection" to saved,
            "scenarios" to scenarioCapabilities(),
        )
    }

    fun setParentConfig(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        if (!anyParentFarmerUnlocked()) {
            throw ModeSealedException("Parent Farmer is not available")
        }
        if (body.containsKey("scenario_id") && body["scenario_id"] != null) {
            val sid = normalizeScenarioId(body["scenario_id"], -1)
            if (!isScenarioSupported(sid)) {
                throw IllegalArgumentException("Unsupported scenario: ${body["scenario_id"]}")
            }
            if (!isModelUnlocked(sid, "parent_farmer")) {
                throw ModeSealedException("Parent Farmer is not available for ${scenarioLabel(sid)}")
            }
        }
        val patch = JsonCodec.asMap(body["parent_config"]) ?: body
        val validMap = catalog.validParentTurnPrograms().ifEmpty { null }
        val normalized = store.setParentConfig(
            patch,
            validTurnPrograms = validMap,
        )
        return linkedMapOf(
            "ok" to true,
            "parent_enabled" to true,
            "parent_config" to normalized,
        )
    }

    fun setScoreConfig(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val patch = JsonCodec.asMap(body["score_config"]) ?: body
        val normalized = store.setScoreConfig(patch)
        return linkedMapOf(
            "ok" to true,
            "score_config" to normalized,
        )
    }

    fun setLoopConfig(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        val patch = JsonCodec.asMap(body["loop_config"]) ?: body
        val normalized = store.setLoopConfig(patch)
        runner.setLoopConfig(normalized)
        return linkedMapOf(
            "ok" to true,
            "loop_config" to normalized,
            "runner" to runner.snapshot(),
        )
    }

    fun skillMetaPayload(): LinkedHashMap<String, Any?> = linkedMapOf(
        "ok" to true,
        "meta" to (catalog.skillShop?.skillMetaMap() ?: emptyMap<String, List<Int>>()),
    )

    private fun buildMateSnapshots(
        mateIds: List<Any?>,
        mateRoles: List<Any?>,
        existingSnaps: List<Any?>,
        rawAccount: Map<String, Any?>?,
    ): List<Map<String, Any?>?> {
        val byTid = StateStripper.trainedCharaIndex(rawAccount)
        val snaps = MutableList<Map<String, Any?>?>(2) { null }
        for (idx in 0 until 2) {
            val tid = JsonCodec.asLongOrNull(mateIds.getOrNull(idx)) ?: continue
            val rOv = mateRoles.getOrNull(idx)?.toString()
            val roleArg = if (rOv.isNullOrEmpty() || rOv == "auto") null else rOv
            val liveMate = byTid[tid]
            val oldSnap = JsonCodec.asMap(existingSnaps.getOrNull(idx))
            if (liveMate != null) {
                val snap = StateStripper.stripCmMate(liveMate, roleOverride = roleArg)
                snap["_snap_tid"] = tid
                snaps[idx] = snap
            } else if (oldSnap != null && JsonCodec.asLongOrNull(oldSnap["_snap_tid"]) == tid) {
                val snap = StateStripper.stripCmMate(oldSnap, roleOverride = roleArg)
                snap["_snap_tid"] = tid
                snaps[idx] = snap
            }
        }
        return snaps
    }

    fun setCmConfig(body: Map<String, Any?>): LinkedHashMap<String, Any?> {
        requireNotInstallCritical()
        if (!anyAceFactoryUnlocked()) {
            throw ModeSealedException("Ace Factory is not available")
        }
        val patch = JsonCodec.asMap(body["cm_config"]) ?: body
        val rawAccount = synchronized(stateLock) { rawAccountData?.let { LinkedHashMap(it) } }
        var normalized = store.setCmConfig(patch)
        val mateIds = JsonCodec.asList(normalized["mate_ids"]) ?: emptyList()
        val mateRoles = JsonCodec.asList(normalized["mate_roles"]) ?: emptyList()
        val existingSnaps = JsonCodec.asList(normalized["mate_snapshots"]) ?: emptyList()
        val snaps = buildMateSnapshots(mateIds, mateRoles, existingSnaps, rawAccount)
        if (snaps != existingSnaps) {
            val updated = LinkedHashMap(normalized)
            updated["mate_snapshots"] = snaps
            normalized = store.setCmConfig(updated)
        }
        return linkedMapOf("ok" to true, "cm_enabled" to true, "cm_config" to normalized)
    }

    private fun probeActiveCareer(umaClient: UmaClient): Pair<LinkedHashMap<String, Any?>, Int> {
        val probeData = LinkedHashMap(StateStripper.unwrapData(umaClient.refreshAccount()))
        if (probeData.isEmpty()) throw IllegalStateException("Account probe returned no data")
        val light = JsonCodec.asMap(probeData["single_mode_chara_light"] ?: probeData["single_mode_chara"])
        val charaId = JsonCodec.asLong(light?.get("single_mode_chara_id"), 0L)
        if (light == null || charaId <= 0L) throw IllegalStateException("no active career (start one in-game)")
        val activeScen = JsonCodec.asInt(light["scenario_id"], 0)
        if (!isScenarioSupported(activeScen)) {
            throw IllegalStateException("Scenario $activeScen is not supported (only Grand Masters is supported)")
        }
        return probeData to activeScen
    }

    fun dailiesStatus(): LinkedHashMap<String, Any?> {
        val snap = LinkedHashMap(dailyRaces.snapshot())
        snap["config"] = normalizeDailyConfig(store.loadSettings().dailyConfig)
        return linkedMapOf("ok" to true, "dailies" to snap)
    }

    fun startDailyRaces(body: Map<String, Any?>): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        val (uma, account, loadedAtMs, loadedDay) = synchronized(stateLock) {
            DailiesStartState(client, rawAccountData, rawAccountLoadedAtMs, rawAccountUtcDay)
        }
        check(uma != null && account != null) { "Not logged in" }
        if (runner.running) throw CareerBusyException("Stop the career before running Dailies")
        if (dailyRaces.running) {
            return linkedMapOf("ok" to true, "already_running" to true, "dailies" to dailyRaces.snapshot())
        }
        val rawTasks = if (body.containsKey("tasks") && body["tasks"] != null) body["tasks"] else "all"
        require(dailyRaces.normalizeTasks(rawTasks).isNotEmpty()) { "Select a task" }
        val cfgPatch = JsonCodec.asMap(body["config"])
        val cfg = if (cfgPatch != null) {
            store.setDailyConfig(mapOf("config" to cfgPatch))
        } else {
            normalizeDailyConfig(store.loadSettings().dailyConfig)
        }
        val nowMs = System.nanoTime() / 1_000_000L
        val todayUtc = utcDayNow()
        val stale = account.isEmpty() ||
            (loadedAtMs > 0L && (nowMs - loadedAtMs) > 300_000L) ||
            (loadedDay.isNotEmpty() && loadedDay != todayUtc)
        dailyRaces.start(
            client = uma,
            account = account,
            cfg = cfg,
            requested = rawTasks,
            onAccountRefresh = { fresh -> mergeRefreshedAccount(fresh, source = uma) },
            accountStale = stale,
        )
        linkedMapOf("ok" to true, "dailies" to dailyRaces.snapshot(), "dailies_config" to cfg)
    }

    fun startCareerRun(body: Map<String, Any?>): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        check(!dailyRaces.running) { "Stop Dailies before starting a career" }
        val (umaClient, cachedAcc) = synchronized(stateLock) {
            client to rawAccountData?.let { LinkedHashMap(it) }
        }
        if (umaClient == null) throw IllegalStateException("Not logged in")
        if (runner.running) {
            return linkedMapOf("ok" to true, "already_running" to true, "runner" to runner.snapshot())
        }

        val settings = store.loadSettings()
        if (settings.apiKey.isEmpty()) throw BrainApiException("Add an API key first")

        val reqScenRaw = body["scenario_id"]
        val reqModeRaw = body["mode"]
        if (reqScenRaw != null && !isScenarioSupported(normalizeScenarioId(reqScenRaw, -1))) {
            throw IllegalArgumentException("Unsupported scenario: $reqScenRaw")
        }
        val reqScen = if (reqScenRaw != null) {
            normalizeScenarioId(reqScenRaw, settings.selectedScenario)
        } else {
            null
        }
        val cmRequested = JsonCodec.asBool(body["cm_mode"], false) ||
            JsonCodec.asBool(JsonCodec.asMap(body["cm_config"])?.get("cm_mode"), false)
        val reqMode = when {
            reqModeRaw != null -> {
                val m = normalizeModelMode(reqModeRaw, default = "")
                if (m.isEmpty()) throw IllegalArgumentException("Unsupported model mode: $reqModeRaw")
                m
            }
            cmRequested || (anyAceFactoryUnlocked() && JsonCodec.asBool(settings.cmConfig["cm_mode"], false)) -> "ace_factory"
            else -> normalizeModelMode(settings.selectedMode, DEFAULT_MODEL_MODE)
        }

        if (reqScen != null && !isModelUnlocked(reqScen, reqMode)) {
            throw ModeSealedException("${modelLabel(reqMode)} is not available for ${scenarioLabel(reqScen)}")
        }
        if (reqScen == null && reqMode != DEFAULT_MODEL_MODE) {
            if (supportedScenarioIds().none { isModelUnlocked(it, reqMode) }) {
                throw ModeSealedException("${modelLabel(reqMode)} is not available")
            }
        }

        val (probeData, activeScen) = probeActiveCareer(umaClient)
        if (reqScen != null && activeScen != reqScen) {
            throw IllegalArgumentException(
                "Active career is ${scenarioLabel(activeScen)}. Switch to that scenario to resume."
            )
        }
        if (!isModelUnlocked(activeScen, reqMode)) {
            throw ModeSealedException("${modelLabel(reqMode)} is not available for ${scenarioLabel(activeScen)}")
        }
        if ("trained_chara_array" !in probeData && "trained_chara" !in probeData) {
            val roster = cachedAcc?.get("trained_chara_array") ?: cachedAcc?.get("trained_chara")
            if (roster is List<*>) probeData["trained_chara_array"] = roster
        }

        val burn = JsonCodec.asBool(body["burn_clocks"], settings.burnClocks)
        val cmOptions = if (reqMode == "ace_factory" && isModelUnlocked(activeScen, "ace_factory")) {
            val rawCm = JsonCodec.asMap(body["cm_config"]) ?: settings.cmConfig
            val resolved = StateStripper.resolveCmOptionsForAccount(rawCm, probeData)
            if (resolved != null && JsonCodec.asInt(resolved["cm_role"], 0) in listOf(2, 3)) {
                val cmMates = JsonCodec.asList(resolved["cm_mates"]) ?: emptyList()
                if (cmMates.size < 2) {
                    throw IllegalArgumentException("Select 2 veteran teammates for this CM role")
                }
                if (JsonCodec.asList(rawCm["cm_mates"]).isNullOrEmpty()) {
                    val selectedIds = (JsonCodec.asList(rawCm["mate_ids"]) ?: emptyList())
                        .mapNotNull { JsonCodec.asLongOrNull(it) }
                        .toSet()
                    if (selectedIds.size < 2) {
                        throw IllegalArgumentException("Select 2 different veteran teammates for this CM role")
                    }
                }
            }
            resolved
        } else {
            null
        }
        var parentOptions: LinkedHashMap<String, Any?>? = null
        var skillOptions: LinkedHashMap<String, Any?>? = null
        if (reqMode == "parent_farmer" && isModelUnlocked(activeScen, "parent_farmer")) {
            val rawParent = LinkedHashMap(JsonCodec.asMap(body["parent_config"]) ?: settings.parentConfig)
            for (pk in listOf("filter_masks", "race_schedule", "schedule_preset", "filter_preset", "target_skills", "event_locks", "purchase_mode", "skill_whitelist", "skill_priorities", "skill_blacklist", "extra_skills", "running_style", "fallback_scoremax")) {
                if (body.containsKey(pk)) rawParent[pk] = body[pk]
            }
            val validMap = catalog.validParentTurnPrograms().ifEmpty { null }
            parentOptions = buildParentBrainOptions(
                rawParent,
                validTurnPrograms = validMap,
            )
            skillOptions = buildTerminalSkillOptions(rawParent)
        } else if (reqMode == "scoremaxxer") {
            val rawScore = LinkedHashMap(JsonCodec.asMap(body["score_config"]) ?: settings.scoreConfig)
            for (sk in listOf("filter_masks", "filter_preset", "purchase_mode", "skill_whitelist", "skill_priorities", "skill_blacklist", "fallback_scoremax")) {
                if (body.containsKey(sk)) rawScore[sk] = body[sk]
            }
            skillOptions = buildTerminalSkillOptions(rawScore)
        }
        val rawLoop = LinkedHashMap(settings.loopConfig)
        JsonCodec.asMap(body["loop_config"])?.let { rawLoop.putAll(it) }
        for (lk in listOf("enabled", "rest_min_minutes", "rest_max_minutes", "tp_refill")) {
            if (body.containsKey(lk)) rawLoop[lk] = body[lk]
        }
        if (body.containsKey("loop_enabled")) {
            rawLoop["enabled"] = JsonCodec.asBool(body["loop_enabled"], false)
        }
        val loopConfig = normalizeLoopConfig(rawLoop)
        if (reqMode !in setOf("scoremaxxer", "parent_farmer")) {
            loopConfig["enabled"] = false
        }
        val brain = BrainClient(settings.apiUrl, settings.apiKey, http)
        brain.onKeyRefresh = { rotatedKey ->
            runCatching { store.setRotatedApiKey(rotatedKey) }
        }
        applyTurnDelay(umaClient, settings.turnDelay)
        val prevBrain: BrainClient?
        synchronized(stateLock) {
            prevBrain = activeBrain
            activeBrain = brain
            rawAccountLoadedAtMs = System.nanoTime() / 1_000_000L
            rawAccountUtcDay = utcDayNow()
            applyAccountSnapshot(probeData)
        }
        if (prevBrain != null && prevBrain !== brain) prevBrain.close()
        try {
            runner.start(
                umaClient,
                brain,
                burnClocks = burn,
                cmOptions = cmOptions,
                parentOptions = parentOptions,
                skillOptions = skillOptions,
                loopConfig = loopConfig,
                scenarioId = activeScen,
                mode = reqMode,
                accountData = probeData,
            )
        } catch (t: Throwable) {
            synchronized(stateLock) {
                if (activeBrain === brain) activeBrain = null
            }
            brain.close()
            throw t
        }
        runnerStatus()
    }

    fun stopRunner(): LinkedHashMap<String, Any?> {
        careerStopping.set(true)
        try {
            runner.stop()
        } finally {
            careerStopping.set(false)
        }
        return runnerStatus()
    }

    fun runnerStatus(): LinkedHashMap<String, Any?> {
        syncRunnerSettlement()
        val snap = dashboardRunner()
        return linkedMapOf("ok" to true, "runner" to snap, "account" to accountView(snap))
    }

    fun finalTurnExport(): LinkedHashMap<String, Any?> {
        val exp = runner.finalTurnExport() ?: throw IllegalArgumentException("No final-turn career state captured yet")
        @Suppress("UNCHECKED_CAST")
        val jsonObj = exp["json"] as Map<String, Any?>
        val chara = JsonCodec.asMap(jsonObj["chara_info"])
        val resolvedName = catalog.charaName(chara?.get("card_id")).takeUnless { it.startsWith("Unknown (") }
        exp["filename"] = UmaDumpExport.exportFilename(chara, resolvedName)
        return LinkedHashMap(exp).apply { put("ok", true) }
    }

    fun veteransExport(refresh: Boolean = false): LinkedHashMap<String, Any?> {
        if (refresh) veteranRoster(refresh = true)
        val (uma, account) = synchronized(stateLock) {
            client to rawAccountData?.let { LinkedHashMap(it) }
        }
        check(uma != null && account != null) { "Not logged in" }
        val payload = UmaDumpExport.buildVeteransExport(account)
        return linkedMapOf(
            "ok" to true,
            "json" to payload,
            "filename" to UmaDumpExport.exportFilename(null, name = "trained_chara_data", suffix = "umadump"),
            "count" to payload.size,
        )
    }

    override fun close() {
        markAuthRestoreSettled()
        runCatching { updateService.close() }
        teardown(forgetCredentials = false)
    }

    private data class SessionSnapshotState(
        val loggedIn: Boolean,
        val brainOnline: Boolean,
        val brainHealth: LinkedHashMap<String, Any?>?,
        val rawAccount: LinkedHashMap<String, Any?>?,
        val deviceStateMap: LinkedHashMap<String, Any?>?,
        val refreshError: String,
        val retryAfterSec: Double,
    )

    private data class DailiesStartState(
        val client: UmaClient?,
        val rawAccount: LinkedHashMap<String, Any?>?,
        val loadedAtMs: Long,
        val loadedDay: String,
    )

    companion object {
        private val UTC_DAY_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd").withZone(ZoneOffset.UTC)
        private const val TRANSFER_BATCH_SIZE = 20
        private val ROSTER_PROTECTION_KEYS = listOf(
            "team_data_array",
            "trained_chara_favorite_array",
            "room_match_entry_chara_id_array",
        )
        private val ACCOUNT_PROTECTION_KEYS = listOf(
            "user_info",
            "team_data_array",
            "trained_chara_favorite_array",
            "room_match_entry_chara_id_array",
            "stadium_race_chara_id_array",
            "single_mode_chara_light",
            "single_mode_chara",
            "idle_single_mode_load_info",
            "champions_info",
            "heroes_load_info",
            "daily_race_playing_info",
            "legend_race_playing_info",
            "daily_legend_race_playing_info",
            "challenge_match_load_info",
            "team_building_load_info",
        )
        private fun maskApiKey(apiKey: String): String {
            if (apiKey.isEmpty()) return ""
            if (apiKey.length <= 8) return "•".repeat(apiKey.length)
            return "${apiKey.take(6)}…${apiKey.takeLast(4)}"
        }

        private fun steamErrorPayload(exc: SteamTicketException): LinkedHashMap<String, Any?> {
            if (!exc.transport && exc.stage.startsWith("credentials")) {
                return linkedMapOf(
                    "ok" to false,
                    "error" to (exc.message ?: "Steam rejected login"),
                    "state" to (exc.safeReason ?: "credentials_rejected"),
                    "result_code" to exc.resultCode,
                    "retryable" to false,
                )
            }
            return linkedMapOf(
                "ok" to false,
                "error" to "steam_unavailable",
                "detail" to (exc.message ?: "Steam unavailable"),
                "state" to "steam_unavailable",
                "result_code" to exc.resultCode,
                "retryable" to exc.transport,
            )
        }
    }
}

class LocalHttpServer(
    private val engine: SweepyEngine,
    requestedPort: Int = 0,
    private val bridgeToken: String = engine.bridgeToken,
) : Closeable {
    private val serverSocket: ServerSocket = ServerSocket().also { sock ->
        try {
            sock.reuseAddress = true
            sock.bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), requestedPort), 64)
        } catch (t: Throwable) {
            runCatching { sock.close() }
            throw t
        }
    }
    val port: Int = serverSocket.localPort
    val url: String = "http://127.0.0.1:$port"

    @Volatile private var closed = false
    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "sweepy-http-worker").apply { isDaemon = true }
    }
    private val acceptThread = Thread(
        {
            while (!closed && !serverSocket.isClosed) {
                val sock = try {
                    serverSocket.accept()
                } catch (_: Exception) {
                    break
                }
                pool.execute { handleConnection(sock) }
            }
        },
        "sweepy-http-accept",
    ).apply {
        isDaemon = true
        start()
    }

    private class HeaderTooLargeException(message: String) : RuntimeException(message)
    private class BadRequestException(message: String) : RuntimeException(message)

    private fun handleConnection(sock: Socket) {
        try {
            sock.use { s ->
                s.tcpNoDelay = true
                val input = BufferedInputStream(s.getInputStream(), 16 * 1024)
                val out = s.getOutputStream()
                var handled = 0
                while (!closed && handled < MAX_KEEPALIVE_REQUESTS) {
                    s.soTimeout = if (handled == 0) 15_000 else 10_000
                    val req = try {
                        readHttpRequest(input) ?: return
                    } catch (_: SocketTimeoutException) {
                        return
                    } catch (exc: HeaderTooLargeException) {
                        out.write(jsonResponse(431, mapOf("ok" to false, "error" to (exc.message ?: "Request headers too large"))))
                        out.flush()
                        return
                    } catch (exc: BadRequestException) {
                        out.write(jsonResponse(400, mapOf("ok" to false, "error" to (exc.message ?: "Bad request"))))
                        out.flush()
                        return
                    }
                    handled += 1
                    val qIdx = req.target.indexOf('?')
                    val reqPath = if (qIdx >= 0) req.target.substring(0, qIdx) else req.target
                    if (req.method == "POST" && reqPath == "/api/uql/stream") {
                        handleUqlStream(req, out)
                        return
                    }
                    val connHdr = req.headers["connection"]?.lowercase().orEmpty()
                    val wantsKeepAlive = req.version == "HTTP/1.1" && "close" !in connHdr && handled < MAX_KEEPALIVE_REQUESTS
                    val resp = dispatch(req, keepAlive = wantsKeepAlive)
                    out.write(resp)
                    out.flush()
                    val headSlice = resp.copyOfRange(0, minOf(resp.size, 256)).toString(Charsets.ISO_8859_1)
                    if (!wantsKeepAlive || "\r\nConnection: keep-alive\r\n" !in headSlice) return
                }
            }
        } catch (_: Throwable) {
        }
    }

    private data class HttpRequest(
        val method: String,
        val target: String,
        val version: String,
        val headers: Map<String, String>,
        val body: ByteArray,
    )

    private fun readHttpRequest(input: BufferedInputStream): HttpRequest? {
        val headerBuf = ByteArrayOutputStream()
        var state = 0
        var headerComplete = false
        while (headerBuf.size() < 32 * 1024) {
            val b = input.read()
            if (b < 0) return if (headerBuf.size() == 0) null else throw BadRequestException("Truncated HTTP headers")
            headerBuf.write(b)
            state = when (state) {
                0 -> if (b == '\r'.code) 1 else 0
                1 -> if (b == '\n'.code) 2 else if (b == '\r'.code) 1 else 0
                2 -> if (b == '\r'.code) 3 else 0
                3 -> if (b == '\n'.code) {
                    headerComplete = true
                    break
                } else if (b == '\r'.code) 1 else 0
                else -> 0
            }
        }
        if (!headerComplete) throw HeaderTooLargeException("Request headers exceed 32 KiB limit")
        val lines = headerBuf.toByteArray().toString(Charsets.ISO_8859_1).split("\r\n")
        if (lines.isEmpty()) return null
        val first = lines[0].split(' ')
        if (first.size < 2) return null
        val method = first[0].uppercase()
        val target = first[1]
        val version = if (first.size >= 3) first[2].uppercase() else "HTTP/1.0"
        val hdrs = LinkedHashMap<String, String>()
        var duplicateHost = false
        for (line in lines.drop(1)) {
            if (line.isEmpty()) break
            val colon = line.indexOf(':')
            if (colon > 0) {
                val key = line.substring(0, colon).trim().lowercase()
                val value = line.substring(colon + 1).trim()
                if (key == "host" && hdrs.containsKey("host")) {
                    duplicateHost = true
                }
                hdrs[key] = value
            }
        }
        if (duplicateHost) {
            hdrs["host"] = "__DUPLICATE_HOST__"
        }
        if (hdrs.containsKey("transfer-encoding")) {
            return HttpRequest(method, target, version, hdrs, ByteArray(0))
        }
        val rawLen = hdrs["content-length"]
        val contentLength = if (rawLen != null) {
            val parsed = rawLen.toIntOrNull() ?: throw BadRequestException("bad Content-Length")
            if (parsed < 0) throw BadRequestException("bad Content-Length")
            if (parsed > MAX_BODY_BYTES) throw BadRequestException("Request body exceeds 2 MiB limit")
            parsed
        } else {
            0
        }
        val body = ByteArray(contentLength)
        var read = 0
        while (read < contentLength) {
            val n = input.read(body, read, contentLength - read)
            if (n < 0) throw BadRequestException("Truncated request body")
            read += n
        }
        return HttpRequest(method, target, version, hdrs, body)
    }

    private fun validateLocalRequest(req: HttpRequest, isPost: Boolean): String? {
        val rawHost = req.headers["host"] ?: ""
        val cleanHost = if (rawHost.startsWith("[") && ']' in rawHost) {
            rawHost.substring(1, rawHost.indexOf(']')).lowercase()
        } else {
            rawHost.substringBeforeLast(':').lowercase()
        }
        if (cleanHost.isEmpty() || cleanHost !in ALLOWED_LOCAL_HOSTS) return "Forbidden Host header"
        if (isPost) {
            val origin = req.headers["origin"].orEmpty()
            if (origin.isNotEmpty() && !originIsLocal(origin)) return "Forbidden Origin header"
            val fetchSite = req.headers["sec-fetch-site"].orEmpty().lowercase()
            if (fetchSite.isNotEmpty() && fetchSite !in ALLOWED_FETCH_SITES) return "Cross-site request rejected"
        }
        return null
    }

    private fun originIsLocal(origin: String): Boolean = runCatching {
        val u = URI(origin)
        val h = u.host?.lowercase()?.trim('[', ']') ?: return false
        (u.scheme == "http" || u.scheme == "https") && h in ALLOWED_LOCAL_HOSTS
    }.getOrDefault(false)

    private fun hostMatchesBoundPort(rawHost: String): Boolean {
        val lower = rawHost.trim().lowercase()
        val allowed = if (port == 80) {
            setOf("127.0.0.1:80", "localhost:80", "[::1]:80", "127.0.0.1", "localhost", "[::1]")
        } else {
            setOf("127.0.0.1:$port", "localhost:$port", "[::1]:$port")
        }
        return lower in allowed
    }

    private fun originMatchesBoundPort(origin: String): Boolean = runCatching {
        val u = URI(origin)
        if (u.scheme?.lowercase() != "http") return false
        if (!u.rawUserInfo.isNullOrEmpty() || !u.rawQuery.isNullOrEmpty() || !u.rawFragment.isNullOrEmpty()) return false
        if (!u.rawPath.isNullOrEmpty() && u.rawPath != "/") return false
        val rawHost = u.host?.lowercase() ?: return false
        if (rawHost.endsWith(".")) return false
        val cleanHost = rawHost.trim('[', ']')
        if (cleanHost !in ALLOWED_LOCAL_HOSTS) return false
        val effectivePort = if (u.port == -1) 80 else u.port
        effectivePort == port
    }.getOrDefault(false)

    private fun validateStrictLocalRequest(req: HttpRequest, isPost: Boolean): String? {
        val rawHost = req.headers["host"]?.trim().orEmpty()
        if (rawHost.isEmpty() || !hostMatchesBoundPort(rawHost)) return "Forbidden Host header"
        if (isPost) {
            val origin = req.headers["origin"]?.trim().orEmpty()
            if (origin.isNotEmpty() && !originMatchesBoundPort(origin)) return "Forbidden Origin header"
            val fetchSite = req.headers["sec-fetch-site"]?.trim()?.lowercase().orEmpty()
            if (fetchSite.isNotEmpty() && fetchSite !in ALLOWED_FETCH_SITES) return "Cross-site request rejected"
        }
        return null
    }

    private fun isUpdatePostPath(path: String): Boolean =
        path == "/api/update/check" ||
            path == "/api/update/apply" ||
            path == "/api/update/dismiss" ||
            path == "/api/update/cancel"

    private fun isStrictLocalPath(path: String): Boolean =
        path == "/api/health" || path == "/api/update" || isUpdatePostPath(path)

    private fun injectBootVersionIntoIndexHtml(data: ByteArray, bootId: String): ByteArray {
        val html = data.toString(Charsets.UTF_8)
        val versioned = html
            .replace("href=\"styles.css\"", "href=\"styles.css?v=$bootId\"")
            .replace("src=\"uql.js\"", "data-src=\"uql.js\" src=\"uql.js?v=$bootId\"")
            .replace("src=\"veterans.js\"", "src=\"veterans.js?v=$bootId\"")
            .replace("src=\"app.js\"", "src=\"app.js?v=$bootId\"")
        return versioned.toByteArray(Charsets.UTF_8)
    }

    private fun dispatch(req: HttpRequest, keepAlive: Boolean = false): ByteArray {
        val isPost = req.method == "POST"
        val qIdx = req.target.indexOf('?')
        val path = if (qIdx >= 0) req.target.substring(0, qIdx) else req.target
        val localErr = if (isStrictLocalPath(path)) {
            validateStrictLocalRequest(req, isPost)
        } else {
            validateLocalRequest(req, isPost)
        }
        localErr?.let { reason ->
            return jsonResponse(403, mapOf("ok" to false, "error" to reason), keepAlive = false)
        }
        val query = if (qIdx >= 0) {
            try {
                parseQuery(req.target.substring(qIdx + 1))
            } catch (_: IllegalArgumentException) {
                return jsonResponse(400, mapOf("ok" to false, "error" to "Malformed query string"))
            }
        } else {
            emptyMap()
        }

        if (req.method == "GET") {
            if (!AppConstants.UQL_ENABLED && (path == "/uql.js" || path == "/api/uql" || path.startsWith("/api/uql/"))) {
                return jsonResponse(403, mapOf("ok" to false, "error" to "uql_sealed", "detail" to "UQL is not available"))
            }
            val staticFile: Pair<String, String>? = when {
                path == "/" || path == "/index.html" -> "index.html" to "text/html; charset=utf-8"
                path == "/styles.css" -> "styles.css" to "text/css; charset=utf-8"
                path == "/veterans.js" -> "veterans.js" to "application/javascript; charset=utf-8"
                path == "/uql.js" && AppConstants.UQL_ENABLED -> "uql.js" to "application/javascript; charset=utf-8"
                path == "/data/lineage.json" -> "data/lineage.json" to "application/json; charset=utf-8"
                path == "/app.js" -> "app.js" to "application/javascript; charset=utf-8"
                path == "/grimoire-shader.js" -> "grimoire-shader.js" to "application/javascript; charset=utf-8"
                path == "/sweepy3.webp" -> "sweepy3.webp" to "image/webp"
                path == "/sweepy-gm.webp" -> "sweepy-gm.webp" to "image/webp"
                path == "/sweepy-gl.webp" -> "sweepy-gl.webp" to "image/webp"
                path == "/data/portrait_manifest.json" -> "data/portrait_manifest.json" to "application/json; charset=utf-8"
                path == "/data/parent_races.json" -> "data/parent_races.json" to "application/json; charset=utf-8"
                path == "/data/parent_skills.json" -> "data/parent_skills.json" to "application/json; charset=utf-8"
                path == "/data/parent_events.json" -> "data/parent_events.json" to "application/json; charset=utf-8"
                path == "/sweepy2.png" || path == "/favicon.ico" -> "sweepy2.png" to "image/png"
                path.startsWith("/assets/parent/races/") -> {
                    val fname = path.substring(21)
                    if (!SAFE_ASSET_NAME_RE.matches(fname) || ".." in fname || !fname.endsWith(".webp")) {
                        return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                    }
                    "assets/parent/races/$fname" to "image/webp"
                }
                path.startsWith("/assets/parent/icons/") -> {
                    val fname = path.substring(21)
                    if (!SAFE_ASSET_NAME_RE.matches(fname) || ".." in fname || !fname.endsWith(".webp")) {
                        return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                    }
                    "assets/parent/icons/$fname" to "image/webp"
                }
                path.startsWith("/assets/sweepy_art/") -> {
                    val fname = path.substring(19)
                    if (!SAFE_ASSET_NAME_RE.matches(fname) || ".." in fname || !fname.endsWith(".webp")) {
                        return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                    }
                    "assets/sweepy_art/$fname" to "image/webp"
                }
                path.startsWith("/fonts/") -> {
                    val fname = path.substring(7)
                    if (!SAFE_ASSET_NAME_RE.matches(fname) || ".." in fname || !fname.endsWith(".woff2")) {
                        return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                    }
                    "fonts/$fname" to "font/woff2"
                }
                path.startsWith("/chara/") -> {
                    val fname = path.substring(7)
                    if (!SAFE_ASSET_NAME_RE.matches(fname) || ".." in fname || !fname.endsWith(".png")) {
                        return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                    }
                    "chara/$fname" to "image/png"
                }
                else -> null
            }
            if (staticFile != null) {
                val rawData = engine.assets.readBytes(staticFile.first)
                    ?: return jsonResponse(404, mapOf("ok" to false, "error" to "Not found"))
                val data = if (staticFile.first == "index.html") {
                    injectBootVersionIntoIndexHtml(rawData, engine.bootId)
                } else {
                    rawData
                }
                val cache = if (
                    staticFile.first.endsWith(".png") ||
                    staticFile.first.endsWith(".webp") ||
                    staticFile.first.endsWith(".woff2")
                ) {
                    "public, max-age=86400, immutable"
                } else {
                    "no-store"
                }
                return buildHttpResponse(200, "OK", staticFile.second, data, cacheControl = cache, keepAlive = keepAlive)
            }
            return try {
                when (path) {
                    "/api/health" -> jsonResponseWithNulls(200, engine.healthPayload(), keepAlive = keepAlive)
                    "/api/update" -> jsonResponseWithNulls(200, engine.updateStatusPayload(), keepAlive = keepAlive)
                    "/api/account/summary" -> jsonResponse(200, engine.accountSummary(refresh = query["fresh"] == "1"), keepAlive = keepAlive)
                    "/api/utilities/veterans" -> {
                        if (!AppConstants.UQL_ENABLED && (query["uql"]?.isNotBlank() == true || query["query"]?.isNotBlank() == true)) {
                            jsonResponse(403, mapOf("ok" to false, "error" to "uql_sealed", "detail" to "UQL is not available"), keepAlive = keepAlive)
                        } else {
                            jsonResponse(200, engine.veteranRoster(query["fresh"] == "1"), keepAlive = keepAlive)
                        }
                    }
                    "/api/session" -> jsonResponseWithNulls(200, engine.sessionPayload(refresh = query["fresh"] == "1"), keepAlive = keepAlive)
                    "/api/skills/meta" -> jsonResponse(200, engine.skillMetaPayload(), keepAlive = keepAlive)
                    "/api/utilities/dailies" -> jsonResponse(200, engine.dailiesStatus(), keepAlive = keepAlive)
                    "/api/career/runner" -> jsonResponse(200, engine.runnerStatus(), keepAlive = keepAlive)
                    "/api/career/final-turn-export" -> {
                        val exp = engine.finalTurnExport()
                        if (query["download"] == "1") {
                            val safeName = (exp["filename"] ?: "umadump.json").toString().replace("\"", "").replace(";", "")
                            val bytes = JsonCodec.encodePretty(exp["json"]).toByteArray(Charsets.UTF_8)
                            buildHttpResponse(
                                200, "OK", "application/json; charset=utf-8", bytes,
                                extraHeaders = mapOf("Content-Disposition" to "attachment; filename=\"$safeName\""),
                            )
                        } else {
                            jsonResponse(200, exp)
                        }
                    }
                    "/api/export/veterans" -> {
                        val exp = engine.veteransExport(refresh = query["fresh"] == "1")
                        if (query["download"] == "1") {
                            val safeName = (exp["filename"] ?: "trained_chara_data_umadump.json").toString().replace("\"", "").replace(";", "")
                            val bytes = JsonCodec.encodePretty(exp["json"]).toByteArray(Charsets.UTF_8)
                            buildHttpResponse(
                                200, "OK", "application/json; charset=utf-8", bytes,
                                extraHeaders = mapOf("Content-Disposition" to "attachment; filename=\"$safeName\""),
                            )
                        } else {
                            jsonResponse(200, exp)
                        }
                    }
                    else -> jsonResponse(404, mapOf("ok" to false, "error" to "Unknown route: $path"))
                }
            } catch (exc: UpdateBusyException) {
                jsonResponse(409, mapOf("ok" to false, "error" to exc.code, "detail" to (exc.message ?: "Wait for the update to finish.")))
            } catch (exc: CareerBusyException) {
                jsonResponse(409, mapOf("ok" to false, "error" to "career_running", "detail" to (exc.message ?: "Paused while a career is running")))
            } catch (exc: StateRecoveryException) {
                val status = if (exc.code == 429) 429 else 400
                jsonResponse(status, mapOf("ok" to false, "error" to (exc.message ?: "Request failed")))
            } catch (exc: BrainApiException) {
                jsonResponse(502, mapOf("ok" to false, "error" to (exc.message ?: "Brain error")))
            } catch (exc: Exception) {
                jsonResponse(400, mapOf("ok" to false, "error" to (exc.message ?: "Request failed")))
            }
        }

        if (isPost) {
            if (!AppConstants.UQL_ENABLED && (path == "/api/uql" || path.startsWith("/api/uql/"))) {
                return jsonResponse(403, mapOf("ok" to false, "error" to "uql_sealed", "detail" to "UQL is not available"))
            }
            return try {
                if (req.headers.containsKey("transfer-encoding")) throw IllegalArgumentException("chunked bodies unsupported")
                val lenHeader = req.headers["content-length"]
                if (lenHeader != null && lenHeader.toIntOrNull() == null) throw IllegalArgumentException("bad Content-Length")
                if ((req.headers["content-length"]?.toIntOrNull() ?: 0) > MAX_BODY_BYTES) {
                    throw IllegalArgumentException("Request body exceeds 2 MiB limit")
                }
                val body = if (isUpdatePostPath(path)) {
                    if (req.headers["x-sweepy-update"]?.trim() != "1") {
                        return jsonResponse(403, mapOf("ok" to false, "error" to "Missing update header"))
                    }
                    val ct = req.headers["content-type"]?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                    if (ct != "application/json") {
                        return jsonResponse(403, mapOf("ok" to false, "error" to "Content-Type must be application/json"))
                    }
                    if (req.body.isEmpty()) emptyMap() else JsonCodec.decodeMap(req.body.toString(Charsets.UTF_8))
                } else if (req.body.isEmpty()) {
                    emptyMap()
                } else {
                    val ct = req.headers["content-type"]?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                    if (ct != "application/json") throw IllegalArgumentException("Content-Type is not application/json")
                    JsonCodec.decodeMap(req.body.toString(Charsets.UTF_8))
                }
                if (isUpdatePostPath(path)) {
                    val needsBridgeToken = path == "/api/update/apply" || path == "/api/update/cancel"
                    if (needsBridgeToken && bridgeToken.isNotEmpty()) {
                        val suppliedToken = req.headers["x-sweepy-bridge-token"]?.trim().orEmpty()
                        if (!constantTimeEquals(suppliedToken, bridgeToken)) {
                            return jsonResponse(403, mapOf("ok" to false, "error" to "Forbidden bridge token"))
                        }
                    }
                }
                if (path.startsWith("/api/auth/") && (engine.runner.running || engine.dailyRaces.running)) {
                    throw CareerBusyException("Finish or stop the active run before changing accounts")
                }
                when (path) {
                    "/api/update/check" -> {
                        val res = engine.checkForUpdate(force = JsonCodec.asBool(body["force"], false))
                        jsonResponseWithNulls(res.status, res.payload)
                    }
                    "/api/update/apply" -> {
                        if (body["confirm"] != true) {
                            jsonResponseWithNulls(
                                400,
                                mapOf(
                                    "ok" to false,
                                    "error" to "confirm_required",
                                    "detail" to "Explicit update confirmation is required.",
                                ),
                            )
                        } else {
                            val expectedTarget = (body["expected_target"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
                            val res = engine.applyUpdate(expectedTarget = expectedTarget)
                            jsonResponseWithNulls(res.status, res.payload)
                        }
                    }
                    "/api/update/dismiss" -> {
                        val targetId = (body["target_id"] as? String)?.trim().orEmpty()
                        val badChars = targetId.any { it.code < 0x20 || it.code == 0x7F }
                        if (targetId.isEmpty() || targetId.length > 64 || badChars) {
                            jsonResponseWithNulls(
                                400,
                                mapOf(
                                    "ok" to false,
                                    "error" to "invalid_target_id",
                                    "detail" to "Invalid update target identifier.",
                                ),
                            )
                        } else {
                            val res = engine.dismissUpdate(targetId)
                            jsonResponseWithNulls(res.status, res.payload)
                        }
                    }
                    "/api/update/cancel" -> {
                        val res = engine.cancelUpdate()
                        jsonResponseWithNulls(res.status, res.payload)
                    }
                    "/api/config/brain" -> jsonResponse(200, engine.configureBrain(body))
                    "/api/auth/qr/start" -> authPayloadResponse(engine.qrStart())
                    "/api/auth/qr/poll" -> authPayloadResponse(engine.qrPoll(body))
                    "/api/auth/credentials/start" -> authPayloadResponse(engine.credentialsStart(body))
                    "/api/auth/credentials/code" -> authPayloadResponse(engine.credentialsSubmitCode(body))
                    "/api/auth/credentials/poll" -> authPayloadResponse(engine.qrPoll(body))
                    "/api/auth/finalize" -> authPayloadResponse(engine.finalizeSteamLogin())
                    "/api/auth/restore" -> authPayloadResponse(engine.restoreSession(body))
                    "/api/logout" -> jsonResponse(200, engine.logout())
                    "/api/settings/turn-delay" -> jsonResponse(200, engine.setTurnDelay(body))
                    "/api/settings/mode" -> jsonResponse(200, engine.setModeSelection(body))
                    "/api/settings/cm" -> jsonResponse(200, engine.setCmConfig(body))
                    "/api/settings/parent" -> jsonResponse(200, engine.setParentConfig(body))
                    "/api/settings/score" -> jsonResponse(200, engine.setScoreConfig(body))
                    "/api/settings/loop" -> jsonResponse(200, engine.setLoopConfig(body))
                    "/api/career/runner/burn_clocks" -> jsonResponse(200, engine.setBurnClocks(body))
                    "/api/utilities/veterans/transfer" -> {
                        val hasUql = listOf("uql", "query").any { (body[it]?.toString() ?: "").isNotBlank() }
                        if (!AppConstants.UQL_ENABLED && hasUql) {
                            jsonResponse(403, mapOf("ok" to false, "error" to "uql_sealed", "detail" to "UQL is not available"))
                        } else {
                            jsonResponse(200, engine.transferVeterans(body))
                        }
                    }
                    "/api/utilities/dailies/config" -> {
                        engine.requireNotInstallCritical()
                        jsonResponse(200, mapOf("ok" to true, "dailies_config" to engine.store.setDailyConfig(body)))
                    }
                    "/api/utilities/dailies/run" -> jsonResponse(200, engine.startDailyRaces(body))
                    "/api/utilities/dailies/stop" -> {
                        engine.stopDailyRaces()
                        jsonResponse(200, mapOf("ok" to true, "dailies" to engine.dailyRaces.snapshot()))
                    }
                    "/api/career/run" -> jsonResponse(200, engine.startCareerRun(body))
                    "/api/career/runner/stop" -> jsonResponse(200, engine.stopRunner())
                    "/api/uql/translate" -> proxyUqlTranslate(body)
                    else -> jsonResponse(404, mapOf("ok" to false, "error" to "Unknown route: $path"))
                }
            } catch (exc: UpdateBusyException) {
                jsonResponse(409, mapOf("ok" to false, "error" to exc.code, "detail" to (exc.message ?: "Wait for the update to finish.")))
            } catch (exc: CareerBusyException) {
                jsonResponse(409, mapOf("ok" to false, "error" to "career_running", "detail" to (exc.message ?: "Paused while a career is running")))
            } catch (exc: ModeSealedException) {
                jsonResponse(403, mapOf("ok" to false, "error" to "mode_sealed", "detail" to (exc.message ?: "Mode is not available")))
            } catch (exc: StateRecoveryException) {
                val status = if (exc.code == 429) 429 else 400
                jsonResponse(status, mapOf("ok" to false, "error" to (exc.message ?: "Request failed")))
            } catch (exc: BrainApiException) {
                jsonResponse(502, mapOf("ok" to false, "online" to false, "error" to (exc.message ?: "Brain error")))
            } catch (exc: Exception) {
                jsonResponse(400, mapOf("ok" to false, "error" to (exc.message ?: "Request failed")))
            }
        }

        return jsonResponse(404, mapOf("ok" to false, "error" to "Unknown route: $path"))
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

    private fun uqlUpstreamError(code: Int, rawText: String, retryHeader: String = "", apiKey: String = ""): ByteArray {
        val parsed = runCatching { JsonCodec.decodeMap(rawText) }.getOrNull()
        val detail = (parsed?.get("detail") ?: parsed?.get("error") ?: "").toString().trim()
        val errCode = (parsed?.get("error") ?: "").toString().trim()
        var retryAfter = JsonCodec.asInt(parsed?.get("retry_after"), 0)
        if (retryAfter <= 0) retryAfter = retryHeader.trim().toIntOrNull() ?: 0
        return when (code) {
            401 -> jsonResponse(401, mapOf(
                "ok" to false,
                "error" to errCode.ifEmpty { "invalid_api_key" },
                "detail" to detail.ifEmpty { "Invalid or revoked API key." },
            ))
            429 -> {
                if (retryAfter > 0 && apiKey.isNotEmpty()) engine.uqlSyncKeyCooldown(apiKey, retryAfter)
                val bodyMap = linkedMapOf<String, Any?>(
                    "ok" to false,
                    "error" to errCode.ifEmpty { "rate_limited" },
                    "detail" to detail.ifEmpty {
                        if (retryAfter > 0) "Wait ${retryAfter}s before your next prompt."
                        else "Slow down. Wait a moment or type raw UQL locally."
                    },
                )
                if (retryAfter > 0) bodyMap["retry_after"] = retryAfter
                buildHttpResponse(
                    429, "Too Many Requests", "application/json; charset=utf-8",
                    JsonCodec.encode(bodyMap).toByteArray(Charsets.UTF_8),
                    extraHeaders = if (retryAfter > 0) mapOf("Retry-After" to retryAfter.toString()) else emptyMap(),
                )
            }
            400 -> jsonResponse(400, mapOf(
                "ok" to false,
                "error" to "bad_request",
                "detail" to detail.ifEmpty { "Could not understand that query." },
            ))
            503 -> jsonResponse(503, mapOf(
                "ok" to false,
                "error" to "uql_busy",
                "detail" to detail.ifEmpty { "UQL translator is busy right now. Try again shortly or type raw UQL locally." },
            ))
            504 -> jsonResponse(504, mapOf(
                "ok" to false,
                "error" to "uql_timeout",
                "detail" to detail.ifEmpty { "UQL translation timed out. Try a shorter prompt or raw UQL." },
            ))
            else -> jsonResponse(502, mapOf(
                "ok" to false,
                "error" to "uql_upstream",
                "detail" to detail.ifEmpty { "UQL translator error (HTTP $code). Raw UQL still works locally." },
            ))
        }
    }

    private fun uqlHttpClient(): OkHttpClient = engine.http.newBuilder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private fun proxyUqlTranslate(body: Map<String, Any?>): ByteArray {
        val payload = buildUqlPayload(body)
        engine.uqlCacheGet(payload)?.let { hit -> return jsonResponse(200, hit) }
        val (apiKey, waitSecs) = engine.uqlAcquireKeySlot()
        if (waitSecs < 0) {
            return jsonResponse(401, mapOf(
                "ok" to false,
                "error" to "api_key_required",
                "detail" to "Add an API key for natural-language UQL. Raw UQL still works offline.",
            ))
        }
        if (waitSecs > 0) {
            return buildHttpResponse(
                429, "Too Many Requests", "application/json; charset=utf-8",
                JsonCodec.encode(mapOf(
                    "ok" to false,
                    "error" to "key_rate_limited",
                    "retry_after" to waitSecs,
                    "detail" to "Wait ${waitSecs}s before your next prompt.",
                )).toByteArray(Charsets.UTF_8),
                extraHeaders = mapOf("Retry-After" to waitSecs.toString()),
            )
        }
        val reqBody = JsonCodec.encode(payload).toRequestBody("application/json; charset=utf-8".toMediaType())
        val upReq = Request.Builder()
            .url("${engine.uqlUrl}/v1/query")
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $apiKey")
            .header("User-Agent", UQL_USER_AGENT)
            .post(reqBody)
            .build()
        return try {
            uqlHttpClient().newCall(upReq).execute().use { up ->
                val raw = up.body.bytes()
                if (!up.isSuccessful) {
                    return uqlUpstreamError(up.code, raw.toString(Charsets.UTF_8), up.header("Retry-After") ?: "", apiKey)
                }
                if (raw.size > UQL_MAX_RESPONSE_BYTES) {
                    return jsonResponse(502, mapOf("ok" to false, "error" to "uql_upstream", "detail" to "UQL response too large."))
                }
                val parsed = JsonCodec.decodeMap(raw.toString(Charsets.UTF_8))
                engine.uqlCachePut(payload, parsed)
                jsonResponse(200, engine.uqlTrimResponse(parsed))
            }
        } catch (_: SocketTimeoutException) {
            jsonResponse(504, mapOf("ok" to false, "error" to "uql_timeout", "detail" to "UQL translation timed out. Try a shorter prompt or raw UQL."))
        } catch (_: Exception) {
            jsonResponse(502, mapOf("ok" to false, "error" to "uql_offline", "detail" to "Could not reach UQL translator. Raw UQL still works offline."))
        }
    }

    private fun handleUqlStream(req: HttpRequest, out: OutputStream) {
        validateLocalRequest(req, isPost = true)?.let { reason ->
            out.write(jsonResponse(403, mapOf("ok" to false, "error" to reason)))
            out.flush()
            return
        }
        if (!AppConstants.UQL_ENABLED) {
            out.write(jsonResponse(403, mapOf("ok" to false, "error" to "uql_sealed", "detail" to "UQL is not available")))
            out.flush()
            return
        }
        val payload = try {
            if (req.headers.containsKey("transfer-encoding")) throw IllegalArgumentException("chunked bodies unsupported")
            val lenHeader = req.headers["content-length"]
            if (lenHeader != null && lenHeader.toIntOrNull() == null) throw IllegalArgumentException("bad Content-Length")
            if ((req.headers["content-length"]?.toIntOrNull() ?: 0) > MAX_BODY_BYTES) {
                throw IllegalArgumentException("Request body exceeds 2 MiB limit")
            }
            val body = if (req.body.isEmpty()) {
                emptyMap()
            } else {
                val ct = req.headers["content-type"]?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                if (ct != "application/json") throw IllegalArgumentException("Content-Type is not application/json")
                JsonCodec.decodeMap(req.body.toString(Charsets.UTF_8))
            }
            buildUqlPayload(body)
        } catch (exc: Exception) {
            out.write(jsonResponse(400, mapOf("ok" to false, "error" to (exc.message ?: "Bad request"))))
            out.flush()
            return
        }
        engine.uqlCacheGet(payload)?.let { hit ->
            out.write(jsonResponse(200, hit))
            out.flush()
            return
        }
        val (apiKey, waitSecs) = engine.uqlAcquireKeySlot()
        if (waitSecs < 0) {
            out.write(jsonResponse(401, mapOf(
                "ok" to false,
                "error" to "api_key_required",
                "detail" to "Add an API key for natural-language UQL. Raw UQL still works offline.",
            )))
            out.flush()
            return
        }
        if (waitSecs > 0) {
            out.write(buildHttpResponse(
                429, "Too Many Requests", "application/json; charset=utf-8",
                JsonCodec.encode(mapOf(
                    "ok" to false,
                    "error" to "key_rate_limited",
                    "retry_after" to waitSecs,
                    "detail" to "Wait ${waitSecs}s before your next prompt.",
                )).toByteArray(Charsets.UTF_8),
                extraHeaders = mapOf("Retry-After" to waitSecs.toString()),
            ))
            out.flush()
            return
        }
        val reqBody = JsonCodec.encode(payload).toRequestBody("application/json; charset=utf-8".toMediaType())
        val upReq = Request.Builder()
            .url("${engine.uqlUrl}/v1/stream")
            .header("Accept", "text/event-stream, application/json")
            .header("Authorization", "Bearer $apiKey")
            .header("User-Agent", UQL_USER_AGENT)
            .post(reqBody)
            .build()
        val call = uqlHttpClient().newCall(upReq)
        try {
            call.execute().use { up ->
                val ctype = (up.header("Content-Type") ?: "").lowercase()
                if (!up.isSuccessful) {
                    val errText = runCatching { up.body.string() }.getOrDefault("")
                    out.write(uqlUpstreamError(up.code, errText, up.header("Retry-After") ?: "", apiKey))
                    out.flush()
                    return
                }
                if ("application/json" in ctype) {
                    val raw = up.body.bytes()
                    if (raw.size > UQL_MAX_RESPONSE_BYTES) {
                        out.write(jsonResponse(502, mapOf("ok" to false, "error" to "uql_upstream", "detail" to "UQL response too large.")))
                        out.flush()
                        return
                    }
                    val parsed = JsonCodec.decodeMap(raw.toString(Charsets.UTF_8))
                    engine.uqlCachePut(payload, parsed)
                    out.write(jsonResponse(200, engine.uqlTrimResponse(parsed)))
                    out.flush()
                    return
                }
                val hdr = StringBuilder()
                hdr.append("HTTP/1.1 200 OK\r\n")
                hdr.append("Server: sweepy\r\n")
                hdr.append("Connection: close\r\n")
                hdr.append("Content-Type: text/event-stream; charset=utf-8\r\n")
                hdr.append("Cache-Control: no-store\r\n")
                hdr.append("X-Accel-Buffering: no\r\n")
                for ((k, v) in SECURITY_HEADERS) hdr.append(k).append(": ").append(v).append("\r\n")
                hdr.append("\r\n")
                out.write(hdr.toString().toByteArray(Charsets.ISO_8859_1))
                out.flush()
                val reader = BufferedReader(InputStreamReader(up.body.byteStream(), Charsets.UTF_8))
                var total = 0
                while (true) {
                    val line = reader.readLine() ?: break
                    var outLine = line
                    var skipLine = false
                    if (line.startsWith("data:")) {
                        runCatching {
                            val ev = JsonCodec.decodeMap(line.substring(5).trim())
                            if (ev["type"] == "stage") {
                                skipLine = true
                            } else if (ev["type"] == "done") {
                                val respObj = JsonCodec.asMap(ev["response"])
                                if (respObj != null) {
                                    engine.uqlCachePut(payload, respObj)
                                    val trimmedEv = mapOf("type" to "done", "response" to engine.uqlTrimResponse(respObj))
                                    outLine = "data: " + JsonCodec.encode(trimmedEv)
                                }
                            }
                        }
                    }
                    if (skipLine) continue
                    val lineBytes = (outLine + "\n").toByteArray(Charsets.UTF_8)
                    total += lineBytes.size
                    if (total > UQL_MAX_RESPONSE_BYTES * 2) break
                    try {
                        out.write(lineBytes)
                        out.flush()
                    } catch (_: Exception) {
                        call.cancel()
                        break
                    }
                }
            }
        } catch (_: SocketTimeoutException) {
            runCatching {
                out.write(jsonResponse(504, mapOf("ok" to false, "error" to "uql_timeout", "detail" to "UQL translation timed out. Try a shorter prompt or raw UQL.")))
                out.flush()
            }
        } catch (_: Exception) {
            runCatching {
                out.write(jsonResponse(502, mapOf("ok" to false, "error" to "uql_offline", "detail" to "Could not reach UQL translator. Raw UQL still works offline.")))
                out.flush()
            }
        } finally {
            runCatching { call.cancel() }
        }
    }

    private fun authPayloadResponse(payload: Map<String, Any?>): ByteArray {
        val status = when {
            payload["error"] == "steam_unavailable" -> 503
            payload["ok"] == false -> 400
            else -> 200
        }
        return jsonResponseWithNulls(status, payload)
    }

    private fun jsonResponseWithNulls(status: Int, payload: Any?, keepAlive: Boolean = false): ByteArray {
        val reason = httpReason(status)
        return buildHttpResponse(
            status, reason, "application/json; charset=utf-8",
            UPDATE_GSON.toJson(payload).toByteArray(Charsets.UTF_8),
            keepAlive = keepAlive,
        )
    }

    private fun jsonResponse(status: Int, payload: Any?, keepAlive: Boolean = false): ByteArray {
        val reason = httpReason(status)
        return buildHttpResponse(
            status, reason, "application/json; charset=utf-8",
            JsonCodec.encode(payload).toByteArray(Charsets.UTF_8),
            keepAlive = keepAlive,
        )
    }

    private fun httpReason(status: Int): String = when (status) {
        200 -> "OK"
        202 -> "Accepted"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        409 -> "Conflict"
        429 -> "Too Many Requests"
        431 -> "Request Header Fields Too Large"
        502 -> "Bad Gateway"
        503 -> "Service Unavailable"
        504 -> "Gateway Timeout"
        507 -> "Insufficient Storage"
        else -> "Error"
    }

    private fun buildHttpResponse(
        status: Int,
        reason: String,
        contentType: String,
        body: ByteArray,
        cacheControl: String = "no-store",
        extraHeaders: Map<String, String> = emptyMap(),
        keepAlive: Boolean = false,
    ): ByteArray {
        val hdr = StringBuilder()
        hdr.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
        hdr.append("Server: sweepy\r\n")
        hdr.append(if (keepAlive) "Connection: keep-alive\r\nKeep-Alive: timeout=10, max=64\r\n" else "Connection: close\r\n")
        hdr.append("Content-Type: ").append(contentType).append("\r\n")
        hdr.append("Content-Length: ").append(body.size).append("\r\n")
        hdr.append("Cache-Control: ").append(cacheControl).append("\r\n")
        for ((k, v) in SECURITY_HEADERS) hdr.append(k).append(": ").append(v).append("\r\n")
        for ((k, v) in extraHeaders) hdr.append(k).append(": ").append(v).append("\r\n")
        hdr.append("\r\n")
        val hdrBytes = hdr.toString().toByteArray(Charsets.ISO_8859_1)
        return ByteArray(hdrBytes.size + body.size).also {
            System.arraycopy(hdrBytes, 0, it, 0, hdrBytes.size)
            System.arraycopy(body, 0, it, hdrBytes.size, body.size)
        }
    }

    override fun close() {
        closed = true
        runCatching { serverSocket.close() }
        runCatching { pool.shutdownNow() }
        runCatching { acceptThread.join(1000) }
    }

    companion object {
        private val UPDATE_GSON: Gson = GsonBuilder()
            .serializeNulls()
            .disableHtmlEscaping()
            .create()
        private const val MAX_KEEPALIVE_REQUESTS = 64
        private const val MAX_BODY_BYTES = 2 * 1024 * 1024
        private const val UQL_MAX_PROMPT_CHARS = 512
        private const val UQL_MAX_PREVIOUS_CHARS = 4096
        private const val UQL_MAX_FEEDBACK_CHARS = 400
        private const val UQL_MAX_RESPONSE_BYTES = 256 * 1024
        private const val UQL_USER_AGENT = "Sweepy/2.0"
        private val SAFE_ASSET_NAME_RE = Regex("^[A-Za-z0-9._-]+$")
        private val ALLOWED_LOCAL_HOSTS = setOf("127.0.0.1", "localhost", "::1")
        private val ALLOWED_FETCH_SITES = setOf("same-origin", "none")
        private val SECURITY_HEADERS = linkedMapOf(
            "X-Content-Type-Options" to "nosniff",
            "X-Frame-Options" to "DENY",
            "Referrer-Policy" to "no-referrer",
            "Cross-Origin-Opener-Policy" to "same-origin",
            "Cross-Origin-Resource-Policy" to "same-origin",
            "Permissions-Policy" to "camera=(), microphone=(), geolocation=(), payment=()",
            "Content-Security-Policy" to
                "default-src 'self'; script-src 'self' 'unsafe-inline'; " +
                "style-src 'self' 'unsafe-inline'; " +
                "img-src 'self' data:; connect-src 'self'; " +
                "font-src 'self'; object-src 'none'; " +
                "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        )

        private fun parseQuery(qs: String): Map<String, String> {
            val out = LinkedHashMap<String, String>()
            for (part in qs.split('&')) {
                if (part.isEmpty()) continue
                val eq = part.indexOf('=')
                val k = URLDecoder.decode(if (eq >= 0) part.substring(0, eq) else part, "UTF-8")
                val v = if (eq >= 0) URLDecoder.decode(part.substring(eq + 1), "UTF-8") else ""
                out[k] = v
            }
            return out
        }
    }
}

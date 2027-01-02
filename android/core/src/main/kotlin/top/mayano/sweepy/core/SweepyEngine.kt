package top.mayano.sweepy.core

import okhttp3.OkHttpClient
import java.io.Closeable
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.CompletableFuture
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
    uqlUrl: String = resolveUqlUrl(),
    val updateService: UpdateService = NoOpUpdateService,
    val catalogStore: CatalogStore? = null,
    var onRunnerStateChanged: ((Boolean) -> Unit)? = null,
) : Closeable {
    val bootId: String = PrivateFiles.randomHex(16)
    private val resolvedAppVersion = updateService.buildInfo.normalizedVersion
    private val fallbackCatalog: Catalog? = if (catalogStore == null) Catalog(assets) else null
    val catalog: Catalog get() = catalogStore?.catalog ?: fallbackCatalog!!
    val catalogVersion: String get() = catalogStore?.catalogVersion ?: "bundled"
    @Volatile internal var dailyRaces = newDailies()
        private set
    @Volatile var runner = newRunner()
        private set

    private val veteransTransferActive = AtomicInteger(0)
    private val careerStopping = AtomicBoolean(false)
    private val dailiesStopping = AtomicBoolean(false)

    val automationRunning: Boolean get() = runner.running || dailyRaces.running

    fun isCatalogSwapBusy(): Boolean =
        (runner.running && !runner.isBetweenLoopRunsSwapAllowed) ||
            dailyRaces.running ||
            careerStopping.get() ||
            dailiesStopping.get() ||
            veteransTransferActive.get() > 0 ||
            authLock.isLocked

    fun onCatalogActivated() {
        val cat = catalog
        repeat(4) {
            val prev = synchronized(stateLock) { account } ?: return
            val rebuilt = runCatching { prev.reformatForCatalog(cat) }.getOrNull() ?: return
            val applied = synchronized(stateLock) {
                if (account === prev) {
                    account = rebuilt
                    true
                } else {
                    false
                }
            }
            if (applied) return
        }
    }

    private fun handleRunnerStateChanged(active: Boolean) {
        if (!active) {
            catalogStore?.promotePendingIfIdle()
        }
        onRunnerStateChanged?.invoke(active)
    }

    fun activeDailyStatus(): Map<String, Any?>? = dailyRaces.takeIf { it.running }?.snapshot()

    fun stopDailyRaces() {
        dailiesStopping.set(true)
        try {
            dailyRaces.stop()
        } finally {
            dailiesStopping.set(false)
            catalogStore?.promotePendingIfIdle()
        }
    }

    private fun newDailies() = DailyRaces(legendsProvider = { this.catalog.dailyLegends }) { active ->
        handleRunnerStateChanged(active)
    }

    private fun newRunner() = CareerRunner(
        accountSalt = store.accountSalt(),
        runtimeDir = store.runtimeDir,
        catalogProvider = { this.catalog },
        onBetweenLoopRuns = {
            catalogStore?.promotePendingIfIdle()
            catalogStore?.triggerBackgroundCheck()
        },
        onRunningChanged = { active -> handleRunnerStateChanged(active) },
    ).also { r ->
        val settings = store.loadSettings()
        r.setBurnClocks(settings.burnClocks)
        r.setLoopConfig(settings.loopConfig)
    }

    private val stateLock = Any()
    private val authLock = ReentrantLock()
    private val initialAuth = CompletableFuture<Unit>()
    @Volatile private var account: AccountSnapshot? = null

    private var client: UmaClient? = null
    private var activeBrain: BrainClient? = null
    private val rosterSession get() = account?.rosterSession.orEmpty()
    private val rawAccountData get() = account?.raw
    private var lastRefreshError: String = ""
    private var deviceState: DeviceStateRecord? = readDiskDeviceState()
    private var brainHealth: Map<String, Any?>? = null
    private var brainProbeAtNanos: Long = 0L
    private var syncedFinishedMarker: Int? = null
    private val signIn = SteamSignIn(store, http)
    internal val uql = UqlClient(store, http, uqlUrl)

    fun isLoggedIn(): Boolean = account != null

    fun afterInitialAuth(action: () -> Unit) {
        initialAuth.thenRun(action)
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
        if (signIn.approved != null) {
            return UpdateBlockStatus("auth_in_progress", "Finish connecting your Steam session before updating.")
        }
        if (signIn.waitingForApproval) {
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
        "catalog_version" to catalogVersion,
        "platform" to "android",
        "restarting" to updateService.isRestarting(),
    )

    fun updateSnapshot(triggerBackgroundCheck: Boolean = false): LinkedHashMap<String, Any?> =
        updateService.snapshot(
            bootId = bootId,
            liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
            triggerBackgroundCheck = triggerBackgroundCheck,
        )

    fun updateStatusPayload(triggerBackgroundCheck: Boolean = false): LinkedHashMap<String, Any?> = linkedMapOf(
        "ok" to true,
        "update" to updateSnapshot(triggerBackgroundCheck = triggerBackgroundCheck),
        "catalog_version" to catalogVersion,
    )

    fun checkForUpdate(force: Boolean): UpdateActionResponse {
        catalogStore?.triggerBackgroundCheck(force = force)
        return updateService.check(
            bootId = bootId,
            force = force,
            userInitiated = true,
            liveBlocker = evaluateUpdateBlocker(checkAuthLockHeld = true),
        )
    }

    fun applyUpdate(expectedTarget: String? = null, waitForSession: Boolean = false): UpdateActionResponse {
        val acquired = if (waitForSession) {
            authLock.lockInterruptibly()
            true
        } else authLock.tryLock()
        return try {
            val blocker = if (acquired) evaluateUpdateBlocker(checkAuthLockHeld = false)
                else UpdateBlockStatus("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
            if (blocker?.reason != null) {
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
            if (acquired) authLock.unlock()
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

    private fun utcDayNow(): String = UTC_DAY_FMT.format(Instant.now())

    private fun readDiskDeviceState(): DeviceStateRecord? =
        runCatching { DeviceIdentity.readDeviceState(store.deviceFile) }.getOrNull()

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
        val already = synchronized(stateLock) { account != null }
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
                account = AccountSnapshot(rawData, dash, careerRaw = careerRes?.let { LinkedHashMap(it) })
                lastRefreshError = ""
                signIn.connected()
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
        initialAuth.complete(Unit)
        sessionPayload().apply {
            put("status", "approved")
        }
    }

    private fun syncRunnerSettlement() {
        val current = runner
        val (latest, marker) = current.latestAccountSnapshot()
        if (latest == null) return
        synchronized(stateLock) {
            if (current !== runner || account == null || syncedFinishedMarker == marker) return
            applyAccountSnapshot(latest)
            syncedFinishedMarker = marker
        }
    }

    private fun applyAccountSnapshot(
        data: Map<String, Any?>,
        careerData: Map<String, Any?>? = null,
        refreshed: Boolean = false,
        partial: Boolean = false,
    ): AccountSnapshot {
        val previous = checkNotNull(account) { "Account changed during refresh" }
        return previous.update(catalog, data, careerData, partial, refreshed).also { account = it }
    }

    private fun mergeRefreshedAccount(rawData: Map<String, Any?>, source: UmaClient): LinkedHashMap<String, Any?> {
        val latest = StateStripper.unwrapData(rawData)
        check(latest.isNotEmpty()) { "Account refresh returned no data" }
        return synchronized(stateLock) {
            check(source === client) { "Account changed during refresh" }
            val full = "user_info" in latest
            applyAccountSnapshot(latest, refreshed = full, partial = !full).raw
        }
    }

    private fun sessionSnapshot(): SessionSnapshot {
        while (true) {
            val current = runner
            val status = current.snapshot()
            synchronized(stateLock) {
                if (runner === current) return SessionSnapshot(
                    account, account?.currentRunner(status) ?: status, brainHealth, lastRefreshError,
                    client?.retryAfterSeconds()?.let { round(it * 10.0) / 10.0 } ?: 0.0,
                )
            }
        }
    }

    private fun probeBrain(url: String, key: String): Map<String, Any?> =
        BrainClient(url, key, http, timeoutSec = 3L).use { it.health() }

    private fun refreshBrainStatus(settings: RuntimeSettings, force: Boolean) {
        if (settings.apiKey.isEmpty() || settings.apiUrl.isEmpty()) return
        val started = System.nanoTime()
        synchronized(stateLock) {
            if (!force && brainProbeAtNanos != 0L && started - brainProbeAtNanos < TimeUnit.SECONDS.toNanos(5)) return
            brainProbeAtNanos = started
        }
        val health = try {
            probeBrain(settings.apiUrl, settings.apiKey)
        } catch (_: Exception) {
            null
        }
        synchronized(stateLock) {
            if (brainProbeAtNanos == started) brainHealth = health
        }
    }

    private fun refreshAccount(force: Boolean): Boolean {
        if (!force) return false
        val skip = synchronized(stateLock) {
            lastRefreshError = ""
            account == null || runner.running || dailyRaces.running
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
                applyAccountSnapshot(data, careerRes, refreshed = true)
            }
            return true
        } finally {
            authLock.unlock()
        }
    }

    fun accountSummary(refresh: Boolean = false): LinkedHashMap<String, Any?> {
        val acquired = refresh && authLock.tryLock()
        try {
            if (refresh && (runner.running || dailyRaces.running)) {
                throw CareerBusyException("Finish or stop the active run before refreshing account")
            }
            if (acquired) {
                val uma = checkNotNull(client) { "Not logged in" }
                mergeRefreshedAccount(uma.refreshAccount(), source = uma)
            }
            val (snapshot, status) = sessionSnapshot()
            val acc = checkNotNull(snapshot) { "Not logged in" }.raw
            val dash = snapshot.render(status)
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
            val next = checkNotNull(account).withRoster(updated)
            account = next
            next.raw to next.rosterSession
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
            val uma = checkNotNull(client) { "Not logged in" }
            if (runner.running || dailyRaces.running) {
                throw CareerBusyException("Finish or stop the active run before refreshing veterans")
            }
            if (syncAccount) {
                mergeRefreshedAccount(uma.refreshAccount(), source = uma)
            }
            val data = StateStripper.unwrapData(uma.loadTrainedCharas())
            val updated = validTrainedCharaList(data["trained_chara_array"] ?: data["trained_chara"])
                ?: throw IllegalStateException("Could not verify roster")
            val refreshed = synchronized(stateLock) {
                if (client !== uma) throw IllegalStateException("Account changed during refresh")
                checkNotNull(account).withRoster(updated, data).also { account = it }
            }
            buildRosterPayload(refreshed.raw, refreshed.rosterSession)
        }
    }

    fun transferVeterans(body: Map<String, Any?>): Map<String, Any?> = try {
        authLock.withLock {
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
    } finally {
        catalogStore?.promotePendingIfIdle()
    }

    fun sessionPayload(refresh: Boolean = false): LinkedHashMap<String, Any?> {
        catalogStore?.promotePendingIfIdle()
        catalogStore?.triggerBackgroundCheck()
        val activeCatState = catalogStore?.active
        val activeCat = activeCatState?.catalog ?: catalog
        val activeCatVer = activeCatState?.catalogVersion ?: catalogVersion
        syncRunnerSettlement()
        val refreshed = refreshAccount(force = refresh)
        val settings = store.loadSettings()
        refreshBrainStatus(settings, refresh)
        val session = sessionSnapshot()
        val (snapshot, runnerSnap) = session
        val cmEnabled = anyAceFactoryUnlocked()
        val cmCfg = LinkedHashMap(settings.cmConfig)
        if (!cmEnabled) cmCfg["cm_mode"] = false
        val parentEnabled = anyParentFarmerUnlocked()
        val validParentMap = activeCat.validParentTurnPrograms().ifEmpty { null }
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

        return linkedMapOf(
            "ok" to true,
            "boot_id" to bootId,
            "version" to resolvedAppVersion,
            "catalog_version" to activeCatVer,
            "platform" to "android",
            "update" to updateSnapshot(triggerBackgroundCheck = true),
            "account_refreshed" to refreshed,
            "refresh_error" to if (refresh && !refreshed) session.refreshError else "",
            "retry_after_seconds" to session.retryAfterSec,
            "logged_in" to (snapshot != null),
            "password_auth" to true,
            "brain" to linkedMapOf(
                "api_url" to settings.apiUrl,
                "has_api_key" to settings.apiKey.isNotEmpty(),
                "api_key_masked" to maskApiKey(settings.apiKey),
                "online" to (session.brainHealth != null),
                "health" to session.brainHealth,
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
            "cm_catalog" to if (cmEnabled) activeCat.cmMetadata() else null,
            "parent_enabled" to parentEnabled,
            "parent_config" to parentCfg,
            "score_config" to scoreCfg,
            "loop_config" to loopCfg,
            "parent_catalog" to if (parentEnabled) activeCat.parentMetadata() else null,
            "uql_enabled" to AppConstants.UQL_ENABLED,
            "veterans" to if (cmEnabled && snapshot != null) activeCat.formatVeterans(snapshot.raw) else emptyList<Any>(),
            "daily_legends" to activeCat.dailyLegends,
            "daily_tasks" to dailyRaces.tasks,
            "dailies_config" to normalizeDailyConfig(settings.dailyConfig),
            "dailies" to dailyRaces.snapshot(),
            "runner" to runnerSnap,
            "account_summary" to snapshot?.let { activeCat.formatAccountSummary(it.raw) },
            "account" to snapshot?.render(runnerSnap),
        )
    }

    fun configureBrain(body: Map<String, Any?>): LinkedHashMap<String, Any?> = authLock.withLock {
        requireNotInstallCritical()
        val settings = store.loadSettings()
        val key = if ("api_key" in body) body["api_key"]?.toString().orEmpty().trim() else settings.apiKey
        require(key.isNotEmpty()) { "Enter an API key" }
        val health = try {
            probeBrain(settings.apiUrl, key)
        } catch (exc: BrainApiException) {
            if (key == settings.apiKey) recordBrainHealth(null)
            throw exc
        }
        if (key != settings.apiKey) store.setApiKey(key)
        recordBrainHealth(health)
        linkedMapOf(
            "ok" to true,
            "online" to true,
            "api_url" to settings.apiUrl,
            "has_api_key" to true,
            "health" to health,
        )
    }

    private fun recordBrainHealth(health: Map<String, Any?>?) = synchronized(stateLock) {
        brainProbeAtNanos = System.nanoTime()
        brainHealth = health
    }

    private fun finishSteamApproval(prov: SteamTicketProvider): LinkedHashMap<String, Any?> {
        try {
            prov.ensureLease()
        } catch (exc: SteamTicketException) {
            return steamErrorPayload(exc)
        }
        val payload = completeUmaLogin(prov)
        prov.persistRefreshToken()
        payload["status"] = "approved"
        payload["logged_in"] = true
        return payload
    }

    fun authenticate(action: String, body: Map<String, Any?>): Map<String, Any?> = authLock.withLock {
        requireNotUpdateApplying()
        if (automationRunning) throw CareerBusyException("Finish or stop the active run before changing accounts")
        if (action == "cancel") {
            signIn.cancel()
            return mapOf("ok" to true)
        }
        if (isLoggedIn()) {
            check(action == "finalize") { "Log out before switching accounts" }
            return sessionPayload().apply { put("status", "approved") }
        }
        try {
            when (action) {
                "qr/start" -> signIn.start(null)
                "credentials/start" -> signIn.start(body)
                "credentials/code" -> signIn.advance(body)
                "qr/poll", "credentials/poll" -> signIn.advance(null)
                "finalize" -> finishSteamApproval(checkNotNull(signIn.approved) { "No approved Steam session to finalize" })
                else -> throw IllegalArgumentException("Unknown sign-in action")
            }
        } catch (exc: SteamTicketException) {
            steamErrorPayload(exc)
        }
    }

    fun restoreSession(): LinkedHashMap<String, Any?> {
        try {
            return authLock.withLock {
                requireNotUpdateApplying()
                if (isLoggedIn()) return sessionPayload()
                signIn.resume()?.let { return LinkedHashMap(it).apply { put("restored", false) } }
                val token = store.readRefreshToken().orEmpty()
                if (token.isEmpty()) {
                    return linkedMapOf("ok" to true, "restored" to false, "reason" to "no_saved_token")
                }
                var restoring: SteamTicketProvider? = null
                try {
                    val prov = SteamTicketProvider(store, http, token = token)
                    restoring = prov
                    val payload = completeUmaLogin(prov)
                    payload["restored"] = true
                    payload
                } catch (exc: Exception) {
                    if (!isLoggedIn()) restoring?.close()
                    val steam = (exc as? SteamTicketException) ?: (exc.cause as? SteamTicketException)
                    val invalid = steam?.safeReason == "invalid_token" ||
                        (steam?.stage == "logon" && steam.resultCode == SteamTicketProvider.ERESULT_EXPIRED)
                    if (invalid) store.clearRefreshTokenIfMatching(token)
                    val reason = if (invalid) "invalid_token" else exc.message ?: "restore failed"
                    linkedMapOf("ok" to true, "restored" to false, "reason" to reason)
                }
            }
        } finally {
            initialAuth.complete(Unit)
        }
    }

    private fun teardown(forgetCredentials: Boolean) = authLock.withLock {
        dailyRaces.stop()
        runner.stop()
        val oldC: UmaClient?
        val oldB: BrainClient?
        synchronized(stateLock) {
            oldC = client
            oldB = activeBrain
            client = null
            activeBrain = null
            account = null
            lastRefreshError = ""
            brainProbeAtNanos = 0L
            brainHealth = null
            syncedFinishedMarker = null
            if (forgetCredentials) {
                runner = newRunner()
                dailyRaces = newDailies()
            }
        }
        signIn.cancel()
        uql.clear()
        oldB?.close()
        oldC?.close()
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
            DailiesStartState(client, rawAccountData, account?.loadedAtMs ?: 0L, account?.utcDay.orEmpty())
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
            if (rotatedKey.isNotBlank()) runCatching { store.setApiKey(rotatedKey) }
        }
        applyTurnDelay(umaClient, settings.turnDelay)
        val prevBrain: BrainClient?
        synchronized(stateLock) {
            prevBrain = activeBrain
            activeBrain = brain
            applyAccountSnapshot(probeData, refreshed = true)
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
            catalogStore?.promotePendingIfIdle()
        }
        return runnerStatus()
    }

    fun runnerStatus(): LinkedHashMap<String, Any?> {
        syncRunnerSettlement()
        val (snapshot, snap) = sessionSnapshot()
        return linkedMapOf("ok" to true, "runner" to snap, "account" to snapshot?.render(snap))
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
        initialAuth.cancel(false)
        runCatching { updateService.close() }
        runCatching { catalogStore?.close() }
        teardown(forgetCredentials = false)
    }

    private data class SessionSnapshot(
        val account: AccountSnapshot?,
        val runner: LinkedHashMap<String, Any?>,
        val brainHealth: Map<String, Any?>?,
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

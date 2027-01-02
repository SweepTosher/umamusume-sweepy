package top.mayano.sweepy.core

import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.min
import kotlin.math.round
import kotlin.math.roundToLong
import kotlin.random.Random

private class StopCareerLoop : Throwable()

class CareerRunner(
    private val fastSleep: Boolean = false,
    accountSalt: String = "",
    runtimeDir: Path? = null,
    private val catalog: Catalog? = null,
    private val catalogProvider: () -> Catalog? = { catalog },
    private val onBetweenLoopRuns: (() -> Unit)? = null,
    private val onRunningChanged: ((Boolean) -> Unit)? = null,
) {
    @Volatile private var runCatalog: Catalog? = null
    @Volatile private var betweenRunsSwapThread: Thread? = null

    internal val isBetweenLoopRunsSwapAllowed: Boolean
        get() = betweenRunsSwapThread === Thread.currentThread() && !stopRequested.get()

    private fun activeCatalog(): Catalog? = runCatalog ?: catalogProvider()

    private fun refreshCatalogBetweenLoopRuns() {
        checkStop()
        val hook = onBetweenLoopRuns
        if (hook != null) {
            betweenRunsSwapThread = Thread.currentThread()
            try {
                runCatching { hook() }
            } finally {
                betweenRunsSwapThread = null
            }
        }
        checkStop()
        runCatalog = catalogProvider()
    }
    private val lock = ReentrantLock()
    private val restWakeLock = ReentrantLock()
    private val restWakeCond = restWakeLock.newCondition()
    private val stopRequested = AtomicBoolean(false)
    @Volatile private var workerThread: Thread? = null
    @Volatile private var stopLatch = CountDownLatch(0)
    private val accountSalt: String = accountSalt.trim()
    private val runtimeDir: Path? = runtimeDir?.toAbsolutePath()?.normalize()

    @Volatile var client: UmaClient? = null
    @Volatile var brain: BrainClient? = null
    @Volatile var burnClocks: Boolean = false
        private set
    private var cmOptions: LinkedHashMap<String, Any?>? = null
    private var parentOptions: LinkedHashMap<String, Any?>? = null
    private var skillOptions: LinkedHashMap<String, Any?>? = null
    private var loopConfig: LinkedHashMap<String, Any?> = normalizeLoopConfig(null)
    private var loopBlueprint: LinkedHashMap<String, Any?>? = null
    private var loopRunIndex: Int = 1
    private var loopRunsCompleted: Int = 0
    private var loopPhase: String = ""
    private var loopRestTotalSec: Double = 0.0
    private var loopRestUntilNano: Long = 0L
    private var terminalEvoSig: List<Any>? = null
    private var scenarioId: Int = 5
    private var expectedScenarioId: Int? = null
    private var modelMode: String = DEFAULT_MODEL_MODE

    private var _running: Boolean = false
    private var _finished: Boolean = false
    private var _stopped: Boolean = false
    private var _status: String = "idle"
    private var _error: String? = null
    private var _result: LinkedHashMap<String, Any?>? = null
    private var _latestAccountData: LinkedHashMap<String, Any?>? = null
    private var _latestAccountDataVersion: Int = 0
    private var _finalTurnPayload: LinkedHashMap<String, Any?>? = null
    private var _terminalSkillsBought: Boolean = false
    private var _careerFailedThisRun: Boolean = false

    private var viewerIdHash: String = ""
    private val pendingDrainedStories = mutableListOf<Int>()
    private val pendingSettledRaces = mutableListOf<LinkedHashMap<String, Any?>>()
    private var lastCommand: LinkedHashMap<String, Any?>? = null
    private val rejectedPrograms = mutableListOf<List<Int>>()
    private val rejectedCommands = mutableListOf<List<Int>>()
    private val rejectedSquares = mutableListOf<List<Int>>()
    private var rejectedSquareBoard: SquareBoardSig? = null
    private var pendingSquareAttempt: SquareAttempt? = null
    private val commandAttempts = mutableListOf<List<Int>>()
    private var prevEndpointWasMasterSquare: Boolean = false
    private var masterSquareStreak: Int = 0
    private var lastTrainingFailed: Boolean = false
    private val rejectedSkills = mutableListOf<Int>()
    private var rejectedWisdom: Boolean = false
    private var rejectedTurn: Int = 0
    private var lineageAttemptKey: String? = null
    private var resumePending: Boolean = false

    private var apiCalls: Int = 0
    private var clocksUsed: Int = 0
    private var alarmClockInventory: Int = 0
    private var alarmClockInventoryKnown: Boolean = false
    private var trainingsFailed: Int = 0
    private var startedAtNano: Long? = null
    private var endedAtNano: Long? = null
    private var lastAction: String = "IDLE"
    private var history = mutableListOf<LinkedHashMap<String, Any?>>()
    private var telemetryTurn: Int = 0
    private var telemetryPlayingState: Int = 0
    private var telemetryStats = defaultStats()
    private var telemetryTokens = defaultTokens()
    private var telemetrySongs = defaultSongs()
    private var telemetryGm = defaultGm()
    private var telemetryAptitudes: LinkedHashMap<String, Any?>? = null
    private var telemetryRaceHistory = mutableListOf<LinkedHashMap<String, Int>>()
    private var telemetryCardId: String = ""
    private var telemetrySupportCardIds = mutableListOf<Int>()

    private data class SquareBoardSig(
        val turn: Int,
        val playingState: Int,
        val offered: List<Pair<Int, Int>>,
    )

    private data class SquareStateSig(
        val turn: Int,
        val playingState: Int,
        val balances: List<Int>,
        val masterIds: List<Int>,
        val nextIds: List<Int>,
    )

    private data class SquareAttempt(
        val turn: Int,
        val squareId: Int,
        val playingState: Int,
        val board: SquareBoardSig,
        val state: SquareStateSig?,
    )

    val running: Boolean
        get() = lock.withLock { _running }

    val finished: Boolean
        get() = lock.withLock { _finished }

    val latestAccountData: LinkedHashMap<String, Any?>?
        get() = lock.withLock { _latestAccountData?.let { LinkedHashMap(it) } }

    fun latestAccountSnapshot(): Pair<LinkedHashMap<String, Any?>?, Int> = lock.withLock {
        val data = _latestAccountData?.let { LinkedHashMap(it) }
        data to _latestAccountDataVersion
    }

    fun setBurnClocks(enabled: Boolean) {
        lock.withLock {
            burnClocks = enabled
        }
    }

    fun setCmOptions(options: Map<String, Any?>?) {
        lock.withLock {
            cmOptions = options?.let { LinkedHashMap(it) }
        }
    }

    fun setParentOptions(options: Map<String, Any?>?) {
        lock.withLock {
            parentOptions = options?.let { LinkedHashMap(it) }
        }
    }

    fun setSkillOptions(options: Map<String, Any?>?) {
        lock.withLock {
            skillOptions = options?.let { buildTerminalSkillOptions(it) }
        }
    }

    fun setLoopConfig(config: Map<String, Any?>?) {
        lock.withLock {
            loopConfig = normalizeLoopConfig(config)
        }
        restWakeLock.withLock {
            restWakeCond.signalAll()
        }
    }

    private fun isLoopEnabled(): Boolean = lock.withLock {
        JsonCodec.asBool(loopConfig["enabled"], false) && modelMode in setOf("scoremaxxer", "parent_farmer")
    }

    fun stop() {
        stopRequested.set(true)
        restWakeLock.withLock {
            restWakeCond.signalAll()
        }
        runCatching { brain?.close() }
        val latch = stopLatch
        val t = workerThread
        if (t != null && t.isAlive && t !== Thread.currentThread()) {
            runCatching { latch.await(5L, TimeUnit.SECONDS) }
        }
    }

    fun clearAccountData() {
        lock.withLock {
            _latestAccountData = null
            _latestAccountDataVersion += 1
        }
    }

    fun snapshot(): LinkedHashMap<String, Any?> = lock.withLock {
        val light = JsonCodec.asMap(_latestAccountData?.get("single_mode_chara_light") ?: _latestAccountData?.get("single_mode_chara"))
        val elapsedSec = if (startedAtNano != null) {
            val endNs = endedAtNano ?: System.nanoTime()
            maxOf(0.0, (endNs - startedAtNano!!) / 1_000_000_000.0)
        } else {
            0.0
        }
        val roundedElapsed = Math.round(elapsedSec * 10.0) / 10.0
        val loopCfg = LinkedHashMap(loopConfig)
        val restRemSec = if (loopPhase in setOf("resting", "waiting_tp") && loopRestUntilNano > 0L) {
            maxOf(0.0, (loopRestUntilNano - System.nanoTime()) / 1_000_000_000.0)
        } else {
            0.0
        }
        @Suppress("UNCHECKED_CAST")
        val gmLevels = (telemetryGm["venus_levels"] as? List<Int>)?.toList() ?: listOf(0, 0, 0)
        @Suppress("UNCHECKED_CAST")
        val gmPyramid = (telemetryGm["pyramid"] as? List<Map<String, Any?>>)?.map { LinkedHashMap(it) } ?: emptyList()
        linkedMapOf(
            "running" to _running,
            "finished" to _finished,
            "stopped" to _stopped,
            "stop_requested" to (_running && stopRequested.get()),
            "status" to _status,
            "error" to _error,
            "last_error" to _error,
            "result" to _result?.let { LinkedHashMap(it) },
            "burn_clocks" to burnClocks,
            "scenario_id" to scenarioId,
            "mode" to modelMode,
            "loop_enabled" to JsonCodec.asBool(loopCfg["enabled"], false),
            "loop_config" to loopCfg,
            "loop_run_index" to loopRunIndex,
            "loop_runs_completed" to loopRunsCompleted,
            "loop_phase" to loopPhase,
            "loop_rest_remaining_sec" to (round(restRemSec * 10.0) / 10.0),
            "loop_rest_total_sec" to (round(loopRestTotalSec * 10.0) / 10.0),
            "turn" to telemetryTurn,
            "playing_state" to telemetryPlayingState,
            "stats" to LinkedHashMap(telemetryStats),
            "tokens" to LinkedHashMap(telemetryTokens),
            "songs" to LinkedHashMap(telemetrySongs),
            "gm" to linkedMapOf(
                "venus_levels" to gmLevels,
                "active_goddess" to JsonCodec.asInt(telemetryGm["active_goddess"], 0),
                "active_goddess_label" to (telemetryGm["active_goddess_label"]?.toString() ?: ""),
                "pyramid" to gmPyramid,
                "gm_race_wins" to JsonCodec.asInt(telemetryGm["gm_race_wins"], 0),
                "gm_race_total" to JsonCodec.asInt(telemetryGm["gm_race_total"], 0),
            ),
            "aptitudes" to telemetryAptitudes?.let { LinkedHashMap(it) },
            "race_history" to telemetryRaceHistory.map { LinkedHashMap(it) },
            "single_mode_chara_id" to JsonCodec.asLong(light?.get("single_mode_chara_id")),
            "card_id" to telemetryCardId,
            "support_card_ids" to telemetrySupportCardIds.toList(),
            "api_calls" to apiCalls,
            "clocks_used" to clocksUsed,
            "trainings_failed" to trainingsFailed,
            "elapsed_sec" to roundedElapsed,
            "last_action" to lastAction,
            "history" to history.map { LinkedHashMap(it) },
            "final_turn_export_ready" to (_finalTurnPayload != null),
            "cm_active" to JsonCodec.asBool(cmOptions?.get("cm_mode"), false),
            "parent_active" to (modelMode == "parent_farmer"),
            "parent_scheduled_count" to (JsonCodec.asMap(parentOptions?.get("parent_race_schedule"))?.size ?: 0),
        )
    }

    private fun captureFinalTurnExport(state: Map<String, Any?>) {
        val chara = JsonCodec.asMap(state["chara_info"])
        if (!UmaDumpExport.isFinalTurn(chara)) return
        val payload = UmaDumpExport.buildFinalTurnPayload(state) ?: return
        lock.withLock {
            _finalTurnPayload = payload
        }
    }

    fun finalTurnExport(): LinkedHashMap<String, Any?>? {
        val payload = lock.withLock { _finalTurnPayload } ?: return null
        val chara = JsonCodec.asMap(payload["chara_info"])
        return linkedMapOf(
            "json" to payload,
            "filename" to UmaDumpExport.exportFilename(chara),
            "turn" to chara?.get("turn"),
        )
    }

    fun start(
        client: UmaClient,
        brain: BrainClient,
        burnClocks: Boolean = false,
        cmOptions: Map<String, Any?>? = null,
        parentOptions: Map<String, Any?>? = null,
        skillOptions: Map<String, Any?>? = null,
        loopConfig: Map<String, Any?>? = null,
        scenarioId: Int? = null,
        mode: String? = null,
        initialState: Map<String, Any?>? = null,
        accountData: Map<String, Any?>? = null,
        maxSteps: Int = 1200,
    ) {
        if (brain.apiKey.trim().isEmpty()) {
            throw BrainApiException("Brain API key is required to run a career")
        }
        val resolvedMode = resolveModeArg(mode, cmOptions, parentOptions)
        val expectedScen = validateRequestedSelection(scenarioId, resolvedMode)
        val latch: CountDownLatch
        lock.withLock {
            if (_running) throw IllegalStateException("Runner already running")
            resetRunState(
                burnClocks = burnClocks,
                cmOptions = cmOptions,
                parentOptions = parentOptions,
                skillOptions = skillOptions,
                loopConfig = loopConfig,
                scenarioId = expectedScen,
                mode = resolvedMode,
            )
            _running = true
            _status = "running"
            latch = CountDownLatch(1)
            stopLatch = latch
        }
        onRunningChanged?.invoke(true)
        val t = Thread(
            {
                try {
                    workerEntry(
                        umaClient = client,
                        brainClient = brain,
                        initialState = initialState,
                        accountData = accountData,
                        maxSteps = maxSteps,
                    )
                } finally {
                    latch.countDown()
                }
            },
            "sweepy-career-runner",
        ).apply { isDaemon = true }
        workerThread = t
        try {
            t.start()
        } catch (exc: RuntimeException) {
            lock.withLock {
                _running = false
                _status = "error"
                endedAtNano = System.nanoTime()
            }
            latch.countDown()
            onRunningChanged?.invoke(false)
            throw exc
        }
    }

    fun runSync(
        client: UmaClient,
        brain: BrainClient,
        burnClocks: Boolean = false,
        cmOptions: Map<String, Any?>? = null,
        parentOptions: Map<String, Any?>? = null,
        skillOptions: Map<String, Any?>? = null,
        loopConfig: Map<String, Any?>? = null,
        scenarioId: Int? = null,
        mode: String? = null,
        initialState: Map<String, Any?>? = null,
        accountData: Map<String, Any?>? = null,
        maxSteps: Int = 1200,
    ): LinkedHashMap<String, Any?> {
        if (brain.apiKey.trim().isEmpty()) {
            throw BrainApiException("Brain API key is required to run a career")
        }
        val resolvedMode = resolveModeArg(mode, cmOptions, parentOptions)
        val expectedScen = validateRequestedSelection(scenarioId, resolvedMode)
        val latch = CountDownLatch(1)
        lock.withLock {
            if (_running) throw IllegalStateException("Runner already running")
            resetRunState(
                burnClocks = burnClocks,
                cmOptions = cmOptions,
                parentOptions = parentOptions,
                skillOptions = skillOptions,
                loopConfig = loopConfig,
                scenarioId = expectedScen,
                mode = resolvedMode,
            )
            _running = true
            _status = "running"
            stopLatch = latch
        }
        onRunningChanged?.invoke(true)
        try {
            workerEntry(
                umaClient = client,
                brainClient = brain,
                initialState = initialState,
                accountData = accountData,
                maxSteps = maxSteps,
            )
        } finally {
            latch.countDown()
        }
        return snapshot()
    }

    private fun resolveModeArg(
        mode: String?,
        cmOptions: Map<String, Any?>?,
        parentOptions: Map<String, Any?>? = null,
    ): String {
        if (!mode.isNullOrBlank()) {
            return normalizeModelMode(mode, DEFAULT_MODEL_MODE)
        }
        if (parentOptions != null && JsonCodec.asBool(parentOptions["parent_mode"], false)) {
            return "parent_farmer"
        }
        if (cmOptions != null && JsonCodec.asBool(cmOptions["cm_mode"], false)) {
            return "ace_factory"
        }
        return DEFAULT_MODEL_MODE
    }

    private fun validateRequestedSelection(scenarioId: Int?, mode: String): Int? {
        if (scenarioId == null) {
            if (mode != DEFAULT_MODEL_MODE && SCENARIO_PREFIXES.keys.none { isModelUnlocked(it, mode) }) {
                throw ModeSealedException("${modelLabel(mode)} is sealed")
            }
            return null
        }
        if (!isScenarioSupported(scenarioId)) {
            throw IllegalArgumentException("Unsupported scenario $scenarioId")
        }
        if (!isModelUnlocked(scenarioId, mode)) {
            throw ModeSealedException("${modelLabel(mode)} is sealed for ${scenarioLabel(scenarioId)}")
        }
        return scenarioId
    }

    private fun resetRunState(
        burnClocks: Boolean,
        cmOptions: Map<String, Any?>?,
        parentOptions: Map<String, Any?>? = null,
        skillOptions: Map<String, Any?>? = null,
        loopConfig: Map<String, Any?>? = null,
        scenarioId: Int? = null,
        mode: String = DEFAULT_MODEL_MODE,
    ) {
        stopRequested.set(false)
        this.burnClocks = burnClocks
        this.cmOptions = cmOptions?.let { LinkedHashMap(it) }
        this.parentOptions = parentOptions?.let { LinkedHashMap(it) }
        this.skillOptions = skillOptions?.let { buildTerminalSkillOptions(it) }
        this.loopConfig = normalizeLoopConfig(loopConfig)
        this.loopBlueprint = null
        this.loopRunIndex = 1
        this.loopRunsCompleted = 0
        this.loopPhase = if (JsonCodec.asBool(this.loopConfig["enabled"], false)) "running" else ""
        this.loopRestTotalSec = 0.0
        this.loopRestUntilNano = 0L
        this.terminalEvoSig = null
        this.expectedScenarioId = scenarioId
        this.scenarioId = scenarioId ?: 5
        this.modelMode = normalizeModelMode(mode, DEFAULT_MODEL_MODE)
        _finished = false
        _stopped = false
        _error = null
        _result = null
        _latestAccountData = null
        _finalTurnPayload = null
        _terminalSkillsBought = false
        _careerFailedThisRun = false
        pendingDrainedStories.clear()
        pendingSettledRaces.clear()
        lastCommand = null
        rejectedPrograms.clear()
        rejectedCommands.clear()
        rejectedSquares.clear()
        rejectedSquareBoard = null
        pendingSquareAttempt = null
        commandAttempts.clear()
        prevEndpointWasMasterSquare = false
        masterSquareStreak = 0
        lastTrainingFailed = false
        rejectedSkills.clear()
        rejectedWisdom = false
        rejectedTurn = 0
        lineageAttemptKey = null
        resumePending = false
        apiCalls = 0
        clocksUsed = 0
        alarmClockInventory = 0
        alarmClockInventoryKnown = false
        trainingsFailed = 0
        startedAtNano = System.nanoTime()
        endedAtNano = null
        lastAction = "STARTING"
        history.clear()
        telemetryTurn = 0
        telemetryPlayingState = 0
        telemetryStats = defaultStats()
        telemetryTokens = defaultTokens()
        telemetrySongs = defaultSongs()
        telemetryGm = defaultGm()
        telemetryAptitudes = null
        telemetryRaceHistory.clear()
        telemetryCardId = ""
        telemetrySupportCardIds.clear()
    }

    private fun checkStop() {
        if (stopRequested.get()) throw StopCareerLoop()
    }

    private fun sleepFixed(seconds: Double) {
        checkStop()
        if (fastSleep || seconds <= 0.0) return
        val timing = client?.timing
        if (timing != null && timing.disabled && seconds < 0.15) return
        val endMs = (System.nanoTime() / 1_000_000L) + (seconds * 1000.0).roundToLong()
        while (true) {
            checkStop()
            val rem = endMs - (System.nanoTime() / 1_000_000L)
            if (rem <= 0L) break
            Thread.sleep(min(50L, rem))
        }
    }

    private fun sleepTurnPacing(
        turn: Int = 0,
        lowEnergy: Boolean = false,
        afterFailure: Boolean = false,
    ) {
        checkStop()
        if (fastSleep) return
        val timing = client?.timing ?: return
        if (!timing.disabled) {
            val target = timing.sampleTurnDelay(
                turn = turn,
                lowEnergy = lowEnergy,
                afterFailure = afterFailure,
            )
            val waitSec = timing.remainingWaitSeconds(
                targetSeconds = target,
                lastCallMonoMs = client?.lastRawCallMonoMs ?: 0L,
                minMicroSeconds = 0.14,
            )
            sleepFixed(waitSec)
        }
    }

    private fun sleepEndpointPacing(
        endpoint: String,
        streak: Int = 0,
        itemCount: Int = 1,
        scale: Double = 1.0,
        fallbackFloor: Double = 0.0,
        allowDistraction: Boolean = true,
    ) {
        checkStop()
        if (fastSleep) return
        val timing = client?.timing
        if (timing == null || timing.disabled) {
            if (fallbackFloor > 0.0) sleepFixed(fallbackFloor)
            return
        }
        val target = timing.sampleEndpointDelay(
            endpoint = endpoint,
            streak = streak,
            itemCount = itemCount,
            scale = scale,
            allowDistraction = allowDistraction,
        )
        val waitSec = timing.remainingWaitSeconds(
            targetSeconds = target,
            lastCallMonoMs = client?.lastRawCallMonoMs ?: 0L,
            minMicroSeconds = 0.12,
        )
        sleepFixed(maxOf(fallbackFloor, waitSec))
    }

    private fun sleepRetryPacing(baseMinMs: Long, baseMaxMs: Long) {
        checkStop()
        if (fastSleep) return
        val waitMs = client?.timing?.sampleRetryDelayMs(baseMinMs, baseMaxMs) ?: ((baseMinMs + baseMaxMs) / 2L)
        sleepFixed(waitMs / 1000.0)
    }

    private fun sleepErrorRetry(kind: String = "dialog", attempt: Int = 0) {
        checkStop()
        if (fastSleep) return
        val waitMs = client?.timing?.sampleErrorRetryDelayMs(kind, attempt)
            ?: run {
                val idx = maxOf(0, attempt)
                val baseSec = when (kind) {
                    "cooltime" -> minOf(8.0, 1.15 * Math.pow(1.55, minOf(idx, 4).toDouble()))
                    "day_change", "session" -> minOf(14.0, 2.5 * Math.pow(1.6, minOf(idx, 3).toDouble()))
                    else -> minOf(16.0, 2.2 * Math.pow(1.65, minOf(idx, 4).toDouble()))
                }
                (baseSec * 1000.0).toLong()
            }
        sleepFixed(waitMs / 1000.0)
    }

    private fun reloginAndReload(
        state: LinkedHashMap<String, Any?>,
        reason: String,
        clearReward: Boolean = false,
        retryKind: String = "day_change",
        attempt: Int = 0,
    ): LinkedHashMap<String, Any?> {
        sleepErrorRetry(retryKind, attempt)
        val c = client
        if (c != null) {
            lock.withLock { apiCalls += 1 }
            val loginRes = c.login(readInfo = false)
            syncAlarmClockInventory(unwrapEnvelope(loginRes))
            runCatching { setViewerHash(c) }
        }
        val loaded = reloadCareerState(state, clearReward = clearReward, updateTelemetryFlag = false)
        updateTelemetry(state)
        val turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), lock.withLock { telemetryTurn })
        recordHistory(turn, "Recovery", reason, "relogin")
        return loaded
    }

    private fun rpc(endpoint: String, payload: Map<String, Any?> = emptyMap()): LinkedHashMap<String, Any?> {
        checkStop()
        lock.withLock { apiCalls += 1 }
        val c = client ?: throw IllegalStateException("Client not initialized")
        return c.call(endpoint, payload)
    }

    private fun scenarioEp(op: String): String {
        val prefix = SCENARIO_PREFIXES[scenarioId] ?: "single_mode_venus"
        return "$prefix/$op"
    }

    private fun loadCareer(expected: Map<String, Any?>?, clockCheck: Boolean = false): LinkedHashMap<String, Any?> {
        checkStop()
        lock.withLock { apiCalls += 1 }
        val c = client ?: throw IllegalStateException("Client not initialized")
        val loaded = normalizeCareerState(unwrapEnvelope(c.loadCareer(scenarioId)))
        val chara = JsonCodec.asMap(loaded["chara_info"]).orEmpty()
        if (chara.isEmpty() && !clockCheck) throw IllegalStateException("Career load returned no active trainee")
        val expectedId = JsonCodec.asLong(expected?.get("single_mode_chara_id"))
        val actualId = JsonCodec.asLong(chara["single_mode_chara_id"])
        val scenario = JsonCodec.asInt(chara["scenario_id"], scenarioId)
        if ((expectedId > 0 && actualId > 0 && expectedId != actualId) || (scenario > 0 && scenario != scenarioId)) {
            throw IllegalStateException("Active career changed. Refresh and resume the new career.")
        }
        return loaded
    }

    private fun recordHistory(turn: Int, kind: String, action: String, detail: String = "") {
        lock.withLock {
            lastAction = action
            val tsSec = Math.round((System.currentTimeMillis() / 1000.0) * 1000.0) / 1000.0
            history.add(
                linkedMapOf(
                    "turn" to turn,
                    "kind" to kind,
                    "type" to kind,
                    "action" to action,
                    "detail" to detail,
                    "snapshot" to detail,
                    "ts" to tsSec,
                )
            )
            if (history.size > 80) {
                history = history.subList(history.size - 80, history.size).toMutableList()
            }
        }
    }

    private fun autobuySkillsEnabled(): Boolean {
        if (runtimeDir != null) {
            val flagPath = runtimeDir.resolve(AUTOBUY_SKILLS_FLAG)
            if (Files.isRegularFile(flagPath)) {
                return runCatching {
                    Files.readAllBytes(flagPath).toString(Charsets.UTF_8).trim().lowercase() in ON_VALUES
                }.getOrDefault(false)
            }
        }
        return (System.getenv(AUTOBUY_SKILLS_ENV) ?: "0").trim().lowercase() in ON_VALUES
    }

    private fun terminalSkillBundle(
        chara: Map<String, Any?>?,
        purchaseMode: String = "auto",
        filterMasks: List<Int>? = null,
        skillWhitelist: List<Int>? = null,
        skillPriorities: Map<*, *>? = null,
        skillBlacklist: Collection<Int>? = null,
        fallbackScoremax: Boolean = true,
        rejectedSkills: Collection<Int>? = null,
    ): List<Map<String, Int>> {
        val shop = activeCatalog()?.skillShop ?: return emptyList()
        return shop.bundle(
            chara,
            purchaseMode = purchaseMode,
            filterMasks = filterMasks,
            skillWhitelist = skillWhitelist,
            skillPriorities = skillPriorities,
            skillBlacklist = skillBlacklist,
            fallbackScoremax = fallbackScoremax,
            rejectedSkills = rejectedSkills,
        )
    }

    private fun isMasterSquarePhase(state: Map<String, Any?>): Boolean {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: return false
        return JsonCodec.asInt(chara["playing_state"], 0) == 10
    }

    private fun squareBoardSignature(state: Map<String, Any?>): SquareBoardSig {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        val live = JsonCodec.asMap(state["live_data_set"]) ?: emptyMap()
        val turn = JsonCodec.asInt(chara["turn"], lock.withLock { telemetryTurn })
        val playingState = JsonCodec.asInt(chara["playing_state"], 0)
        val board = JsonCodec.asList(live["next_square_info_array"]) ?: emptyList()
        val offered = mutableListOf<Pair<Int, Int>>()
        for (item in board) {
            val row = JsonCodec.asMap(item) ?: continue
            offered.add(JsonCodec.asInt(row["square_id"], 0) to JsonCodec.asInt(row["square_num"], 0))
        }
        return SquareBoardSig(turn, playingState, offered)
    }

    private fun squareStateSignature(state: Map<String, Any?>): SquareStateSig? {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        val live = JsonCodec.asMap(state["live_data_set"]) ?: return null
        val perf = JsonCodec.asMap(live["live_performance_info"]) ?: return null
        val keys = listOf("dance", "passion", "vocal", "visual", "mental")
        val balances = mutableListOf<Int>()
        for (k in keys) {
            val v = JsonCodec.asLongOrNull(perf[k]) ?: return null
            balances.add(v.toInt())
        }
        fun songIds(key: String): List<Int> {
            val vals = JsonCodec.asList(live[key]) ?: return emptyList()
            return vals.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }.distinct().sorted()
        }
        return SquareStateSig(
            turn = JsonCodec.asInt(chara["turn"], lock.withLock { telemetryTurn }),
            playingState = JsonCodec.asInt(chara["playing_state"], 0),
            balances = balances,
            masterIds = songIds("master_live_id_array"),
            nextIds = songIds("next_live_id_array"),
        )
    }

    private fun syncRejectedSquares(state: Map<String, Any?>) {
        if (rejectedSquares.isNotEmpty() && (!isMasterSquarePhase(state) || rejectedSquareBoard != squareBoardSignature(state))) {
            rejectedSquares.clear()
            rejectedSquareBoard = null
        }
    }

    private fun reconcileRejectedSquare(exc: StateRecoveryException, state: Map<String, Any?>) {
        val attempt = pendingSquareAttempt
        pendingSquareAttempt = null
        if (attempt == null) return
        if (exc.endpoint != "single_mode_live/master_square") return
        if (exc.ambiguous || exc.code == null) return
        if (attempt.playingState != 10 || !isMasterSquarePhase(state)) return
        if (attempt.turn <= 0 || attempt.squareId <= 0) return
        if (attempt.board.offered.isEmpty()) return
        if (attempt.board.offered.none { it.first == attempt.squareId }) return
        if (squareBoardSignature(state) != attempt.board) return
        val beforeState = attempt.state ?: return
        if (squareStateSignature(state) != beforeState) return
        val pair = listOf(attempt.turn, attempt.squareId)
        if (rejectedSquareBoard != attempt.board) {
            rejectedSquares.clear()
            rejectedSquareBoard = attempt.board
        }
        if (pair !in rejectedSquares) {
            rejectedSquares.add(pair)
            trimPairList(rejectedSquares, 32)
        }
    }

    private fun isCmActive(): Boolean = JsonCodec.asBool(cmOptions?.get("cm_mode"), false)

    private fun buyTerminalSkills(state: LinkedHashMap<String, Any?>) {
        if (isCmActive() || (scenarioId == 5 && modelMode in setOf("scoremaxxer", "parent_farmer"))) return
        val chara = JsonCodec.asMap(state["chara_info"]) ?: return
        if (JsonCodec.asInt(chara["skill_point"], 0) <= 0) return
        val finished = JsonCodec.asMap(state["single_mode_finish_common"]) != null
        val turn = JsonCodec.asInt(chara["turn"], 0)
        val playingState = JsonCodec.asInt(chara["playing_state"], 0)
        val pendingEvents = !JsonCodec.asList(state["unchecked_event_array"]).isNullOrEmpty()
        val atFinishScreen = turn >= UmaDumpExport.FINAL_CAREER_TURN && playingState == 5 && !pendingEvents
        if (!finished && !atFinishScreen && turn <= UmaDumpExport.FINAL_CAREER_TURN) return
        val bundle = terminalSkillBundle(chara, rejectedSkills = rejectedSkills)
        if (bundle.isEmpty()) {
            _terminalSkillsBought = true
            return
        }
        executeRpcStep(
            linkedMapOf(
                "endpoint" to scenarioEp("gain_skills"),
                "payload" to linkedMapOf(
                    "gain_skill_info_array" to bundle,
                    "current_turn" to turn,
                ),
            ),
            state,
        )
        _terminalSkillsBought = true
    }

    private fun updateTelemetry(state: Map<String, Any?>) {
        captureFinalTurnExport(state)
        val chara = JsonCodec.asMap(state["chara_info"])
        val live = JsonCodec.asMap(state["live_data_set"])
        val venus = JsonCodec.asMap(state["venus_data_set"])
        lock.withLock {
            if (chara != null) {
                val turnVal = JsonCodec.asInt(chara["turn"], 0)
                if (turnVal != rejectedTurn) {
                    rejectedSkills.clear()
                    rejectedWisdom = false
                    rejectedTurn = turnVal
                }
                telemetryTurn = turnVal
                telemetryPlayingState = JsonCodec.asInt(chara["playing_state"], 0)
                val cidInt = JsonCodec.asInt(chara["card_id"], 0)
                if (cidInt > 0) telemetryCardId = cidInt.toString()
                val rawSups = JsonCodec.asList(chara["support_card_array"])
                if (!rawSups.isNullOrEmpty()) {
                    val supPairs = mutableListOf<Pair<Int, Int>>()
                    rawSups.forEachIndexed { idxS, item ->
                        val row = JsonCodec.asMap(item)
                        if (row != null) {
                            val scid = JsonCodec.asInt(row["support_card_id"], 0)
                            val pos = JsonCodec.asInt(row["position"], idxS + 1)
                            if (scid > 0) supPairs.add(pos to scid)
                        }
                    }
                    supPairs.sortBy { it.first }
                    if (supPairs.isNotEmpty()) {
                        telemetrySupportCardIds = supPairs.map { it.second }.toMutableList()
                    }
                }
                telemetryStats = linkedMapOf(
                    "hp" to JsonCodec.asInt(chara["vital"], 0),
                    "max_hp" to JsonCodec.asInt(chara["max_vital"], 100),
                    "mood" to JsonCodec.asInt(chara["motivation"], 3),
                    "speed" to JsonCodec.asInt(chara["speed"], 0),
                    "stamina" to JsonCodec.asInt(chara["stamina"], 0),
                    "power" to JsonCodec.asInt(chara["power"], 0),
                    "guts" to JsonCodec.asInt(chara["guts"], 0),
                    "wit" to JsonCodec.asInt(chara["wiz"], 0),
                    "sp" to JsonCodec.asInt(chara["skill_point"], 0),
                    "fans" to JsonCodec.asInt(chara["fans"], 0),
                )
                if (chara["proper_ground_turf"] != null || chara["proper_distance_short"] != null) {
                    telemetryAptitudes = linkedMapOf(
                        "ground" to listOf(
                            JsonCodec.asInt(chara["proper_ground_turf"], 1),
                            JsonCodec.asInt(chara["proper_ground_dirt"], 1),
                        ),
                        "distance" to listOf(
                            JsonCodec.asInt(chara["proper_distance_short"], 1),
                            JsonCodec.asInt(chara["proper_distance_mile"], 1),
                            JsonCodec.asInt(chara["proper_distance_middle"], 1),
                            JsonCodec.asInt(chara["proper_distance_long"], 1),
                        ),
                        "style" to listOf(
                            JsonCodec.asInt(chara["proper_running_style_nige"], 1),
                            JsonCodec.asInt(chara["proper_running_style_senko"], 1),
                            JsonCodec.asInt(chara["proper_running_style_sashi"], 1),
                            JsonCodec.asInt(chara["proper_running_style_oikomi"], 1),
                        ),
                        "source" to "wire",
                    )
                }
            }
            val rawRh = JsonCodec.asList(state["race_history"])
            if (rawRh != null) {
                val rhList = mutableListOf<LinkedHashMap<String, Int>>()
                for (item in rawRh) {
                    val row = JsonCodec.asMap(item) ?: continue
                    val tR = JsonCodec.asInt(row["turn"], 0)
                    if (tR > 0) {
                        rhList.add(
                            linkedMapOf(
                                "turn" to tR,
                                "program_id" to JsonCodec.asInt(row["program_id"], 0),
                                "result_rank" to JsonCodec.asInt(row["result_rank"], 0),
                            )
                        )
                    }
                }
                telemetryRaceHistory = rhList
            }
            if (live != null) {
                val perf = JsonCodec.asMap(live["live_performance_info"])
                if (perf != null) {
                    telemetryTokens = linkedMapOf(
                        "da" to JsonCodec.asInt(perf["dance"], 0),
                        "pa" to JsonCodec.asInt(perf["passion"], 0),
                        "vo" to JsonCodec.asInt(perf["vocal"], 0),
                        "vi" to JsonCodec.asInt(perf["visual"], 0),
                        "me" to JsonCodec.asInt(perf["mental"], 0),
                    )
                }
                telemetrySongs = linkedMapOf(
                    "mastered" to (JsonCodec.asList(live["master_live_id_array"])?.size ?: 0),
                    "staged" to (JsonCodec.asList(live["next_live_id_array"])?.size ?: 0),
                    "concerts_done" to (JsonCodec.asList(live["live_result_array"])?.size ?: 0),
                )
            }
            if (venus != null) {
                val vMap = mutableMapOf<Int, Int>()
                for (item in JsonCodec.asList(venus["venus_chara_info_array"]) ?: emptyList()) {
                    val row = JsonCodec.asMap(item) ?: continue
                    val gcid = JsonCodec.asInt(row["chara_id"], 0)
                    if (gcid in setOf(9040, 9041, 9042)) {
                        vMap[gcid] = JsonCodec.asInt(row["venus_level"], 0)
                    }
                }
                var actG = 0
                for (item in JsonCodec.asList(venus["venus_spirit_active_effect_info_array"]) ?: emptyList()) {
                    val eff = JsonCodec.asMap(item) ?: continue
                    val gid = JsonCodec.asInt(eff["chara_id"], 0)
                    if (gid in setOf(9040, 9041, 9042)) {
                        actG = gid
                        break
                    }
                }
                val pyramid = mutableListOf<LinkedHashMap<String, Any?>>()
                for (item in JsonCodec.asList(venus["spirit_info_array"]) ?: emptyList()) {
                    val sp = JsonCodec.asMap(item) ?: continue
                    val snum = JsonCodec.asInt(sp["spirit_num"], 0)
                    if (snum in 1..15) {
                        pyramid.add(
                            linkedMapOf(
                                "num" to snum,
                                "spirit_id" to JsonCodec.asInt(sp["spirit_id"], 0),
                                "effect_group_id" to JsonCodec.asInt(sp["effect_group_id"], 0),
                            )
                        )
                    }
                }
                pyramid.sortBy { JsonCodec.asInt(it["num"], 0) }
                val rhist = (JsonCodec.asList(venus["venus_race_history_array"]) ?: emptyList())
                    .mapNotNull { JsonCodec.asMap(it) }
                telemetryGm = linkedMapOf(
                    "venus_levels" to listOf(vMap[9040] ?: 0, vMap[9041] ?: 0, vMap[9042] ?: 0),
                    "active_goddess" to actG,
                    "active_goddess_label" to (GODDESS_LABELS[actG] ?: ""),
                    "pyramid" to pyramid,
                    "gm_race_wins" to rhist.count { JsonCodec.asInt(it["result_rank"], 99) == 1 },
                    "gm_race_total" to rhist.size,
                )
            }
        }
    }

    private fun bootstrapOrResumeState(
        initialState: Map<String, Any?>?,
        accountData: Map<String, Any?>?,
    ): LinkedHashMap<String, Any?> {
        if (initialState != null) {
            if (accountData != null) {
                val acctInit = unwrapEnvelope(accountData)
                val rawInitItems = acctInit["item_list"] ?: acctInit["user_item_array"]
                if (JsonCodec.asList(rawInitItems) != null) {
                    alarmClockInventory = Catalog.itemCount(rawInitItems, 95)
                    alarmClockInventoryKnown = true
                }
            }
            val normalized = normalizeCareerState(unwrapEnvelope(initialState))
            val chara = JsonCodec.asMap(normalized["chara_info"]) ?: emptyMap()
            var inferredScen = JsonCodec.asInt(chara["scenario_id"], 0)
            if (inferredScen !in SCENARIO_PREFIXES) {
                if (inferredScen == 0 && JsonCodec.asMap(normalized["venus_data_set"]) != null) {
                    inferredScen = 5
                } else if (!isScenarioSupported(inferredScen)) {
                    throw IllegalStateException("Career scenario $inferredScen is not supported (only Grand Masters is supported)")
                }
            }
            if (expectedScenarioId != null && inferredScen != expectedScenarioId) {
                throw IllegalStateException(
                    "Career scenario $inferredScen, not ${scenarioLabel(expectedScenarioId)} ($expectedScenarioId)"
                )
            }
            if (!isModelUnlocked(inferredScen, modelMode)) {
                throw ModeSealedException("${modelLabel(modelMode)} is sealed for ${scenarioLabel(inferredScen)}")
            }
            scenarioId = inferredScen
            client?.setScenario(inferredScen)
            updateTelemetry(normalized)
            return normalized
        }

        val acct = if (accountData != null) {
            unwrapEnvelope(accountData)
        } else {
            lock.withLock { apiCalls += 1 }
            val c = client ?: throw IllegalStateException("Client not initialized")
            unwrapEnvelope(c.login(readInfo = false))
        }

        lock.withLock {
            _latestAccountData = LinkedHashMap(acct)
            _latestAccountDataVersion += 1
        }

        val rawItems = acct["item_list"] ?: acct["user_item_array"]
        if (JsonCodec.asList(rawItems) != null) {
            alarmClockInventory = Catalog.itemCount(rawItems, 95)
            alarmClockInventoryKnown = true
        } else {
            alarmClockInventory = 0
            alarmClockInventoryKnown = false
        }
        val activeLight = JsonCodec.asMap(acct["single_mode_chara_light"] ?: acct["single_mode_chara"])
        if (activeLight != null && JsonCodec.asLong(activeLight["single_mode_chara_id"], 0L) > 0L) {
            val activeScen = JsonCodec.asInt(activeLight["scenario_id"], 0)
            if (!isScenarioSupported(activeScen)) {
                throw IllegalStateException("Career scenario $activeScen is not supported (only Grand Masters is supported)")
            }
            if (expectedScenarioId != null && activeScen != expectedScenarioId) {
                throw IllegalStateException(
                    "Career scenario $activeScen, not ${scenarioLabel(expectedScenarioId)} ($expectedScenarioId)"
                )
            }
            if (!isModelUnlocked(activeScen, modelMode)) {
                throw ModeSealedException("${modelLabel(modelMode)} is sealed for ${scenarioLabel(activeScen)}")
            }
            scenarioId = activeScen
            client?.setScenario(activeScen)
            sleepEndpointPacing(scenarioEp("load"), allowDistraction = false)
            val loaded = loadCareer(activeLight)
            updateTelemetry(loaded)
            val turn = JsonCodec.asInt(JsonCodec.asMap(loaded["chara_info"])?.get("turn"), 1)
            recordHistory(turn, "Resume", "Resumed active ${scenarioLabel(activeScen)} career", "Turn $turn")
            return loaded
        }

        throw IllegalStateException("no active career (start one in-game)")
    }

    private fun applyEventResult(state: LinkedHashMap<String, Any?>, result: Map<String, Any?>) {
        val pending = JsonCodec.asList(state["unchecked_event_array"])
        val turn = JsonCodec.asMap(state["chara_info"])?.get("turn")
        mergeCareerState(state, unwrapEnvelope(result))
        if (!pending.isNullOrEmpty() && state["unchecked_event_array"] == pending) {
            reloadCareerState(state, updateTelemetryFlag = false)
            if (state["unchecked_event_array"] == pending && JsonCodec.asMap(state["chara_info"])?.get("turn") == turn) {
                throw IllegalStateException("Event queue unchanged after reload")
            }
        }
    }

    private fun drainSingleChoiceEvents(state: LinkedHashMap<String, Any?>): Boolean {
        for (evIdx in 0 until 64) {
            checkStop()
            val events = JsonCodec.asList(state["unchecked_event_array"]) ?: emptyList()
            if (events.isEmpty()) return false
            val ev = JsonCodec.asMap(events[0]) ?: return false
            val eventId = strictPositiveInt(ev["event_id"])
                ?: throw IllegalStateException("Queued event has no usable event_id: ${ev["event_id"]}")
            val storyId = nonNegativeIntOrNull(ev["story_id"])
            val storyInt = storyId ?: 0
            val choices = eventChoices(ev)
            if (choices.size > 1 || eventId == LEGACY_EVENT_ID || storyInt == LEGACY_STORY_ID) {
                return true
            }
            val turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), 1)
            val charaId = nonNegativeIntOrZero(ev["chara_id"])
            sleepEndpointPacing(scenarioEp("check_event"), streak = evIdx)
            val res = rpc(
                scenarioEp("check_event"),
                linkedMapOf(
                    "event_id" to eventId,
                    "chara_id" to charaId,
                    "choice_number" to 0,
                    "current_turn" to turn,
                ),
            )
            if (storyInt > 0) pendingDrainedStories.add(storyInt)
            applyEventResult(state, res)
            updateTelemetry(state)
        }
        throw IllegalStateException("64 undrained single-choice events in a row")
    }

    private fun sampleCranePlushieCount(): Int {
        val values = intArrayOf(6, 7, 8, 9, 10, 11, 12, 13)
        val weights = intArrayOf(234, 189, 153, 124, 100, 81, 66, 53)
        client?.timing?.let { return it.weightedChoice(values, weights) }
        var r = kotlin.random.Random.nextInt(1000)
        for (i in values.indices) {
            r -= weights[i]
            if (r < 0) return values[i]
        }
        return values.last()
    }

    private fun buildCraneResult(chara: Map<String, Any?>?, count: Int = sampleCranePlushieCount()): LinkedHashMap<String, Any?> {
        if (count <= 0) {
            return linkedMapOf(
                "result_state" to 1,
                "result_value" to 0,
                "result_detail_array" to null,
            )
        }
        val cardId = JsonCodec.asInt(chara?.get("card_id"), 0)
        val charaId = if (cardId >= 100000) {
            cardId / 100
        } else {
            val rawCid = JsonCodec.asInt(chara?.get("chara_id"), 0)
            if (rawCid >= 1000) rawCid else 1001
        }
        val faces = arrayOf("WaraiB", "WaraiC", "WaraiD")
        val timing = client?.timing
        val details = ArrayList<LinkedHashMap<String, Any?>>(count)
        for (i in 0 until count) {
            val faceIdx = timing?.nextInt(faces.size) ?: kotlin.random.Random.nextInt(faces.size)
            details.add(
                linkedMapOf(
                    "get_id" to (i + 1),
                    "chara_id" to charaId,
                    "dress_id" to 2,
                    "motion" to "Catch01",
                    "face" to faces[faceIdx],
                ),
            )
        }
        return linkedMapOf(
            "result_state" to 3,
            "result_value" to count,
            "result_detail_array" to details,
        )
    }

    private fun completeMinigameIfActive(state: LinkedHashMap<String, Any?>): Boolean {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        if (JsonCodec.asInt(chara["playing_state"], 0) != 6) return false
        val events = JsonCodec.asList(state["unchecked_event_array"])
        if (events != null && events.isNotEmpty()) return false
        val firstCount = sampleCranePlushieCount()
        val retryCounts = if (firstCount > 6) intArrayOf(firstCount, 6, 0) else intArrayOf(firstCount, 0)
        val turnInit = JsonCodec.asInt(chara["turn"], 1).coerceAtLeast(1)
        val endpoint = scenarioEp("minigame_end")
        for (attempt in retryCounts.indices) {
            checkStop()
            val charaNow = JsonCodec.asMap(state["chara_info"]) ?: chara
            val turnNow = JsonCodec.asInt(charaNow["turn"], turnInit).coerceAtLeast(1)
            if (JsonCodec.asInt(charaNow["playing_state"]) != 6 || turnNow != turnInit ||
                !JsonCodec.asList(state["unchecked_event_array"]).isNullOrEmpty()) return true
            val mgResult = buildCraneResult(charaNow, retryCounts[attempt])
            if (attempt == 0) {
                sleepEndpointPacing(endpoint, itemCount = retryCounts[attempt])
            } else {
                sleepRetryPacing(350L, 850L)
            }
            val res = try {
                rpc(
                    endpoint,
                    linkedMapOf(
                        "result" to mgResult,
                        "current_turn" to turnNow,
                    ),
                )
            } catch (exc: StateRecoveryException) {
                if (!exc.isActionRejection() || attempt + 1 >= retryCounts.size) throw exc
                val gotTry = JsonCodec.asInt(mgResult["result_value"], 0)
                val nextCount = retryCounts[attempt + 1]
                recordHistory(
                    turnNow,
                    "Recovery",
                    "Claw machine ($gotTry plushies) rejected; retrying with $nextCount",
                    "minigame_fallback",
                )
                reloadCareerState(state, updateTelemetryFlag = false)
                updateTelemetry(state)
                continue
            }
            mergeCareerState(state, unwrapEnvelope(res))
            if (JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state")) == 6 &&
                JsonCodec.asList(state["unchecked_event_array"]).isNullOrEmpty()) {
                reloadCareerState(state, updateTelemetryFlag = false)
            }
            updateTelemetry(state)
            val got = JsonCodec.asInt(mgResult["result_value"], 0)
            val label = if (got > 0) "Won claw machine ($got plushies)" else "Completed claw machine"
            recordHistory(turnNow, "Minigame", label, "Turn $turnNow")
            return true
        }
        return false
    }

    private fun setViewerHash(c: UmaClient) {
        val rawVid = c.viewerId.toString().trim()
        if (rawVid.isEmpty() || rawVid == "0") {
            throw IllegalStateException("Client viewer identity is unavailable")
        }
        val material = if (accountSalt.isNotEmpty()) "$accountSalt:$rawVid" else rawVid
        val digest = MessageDigest.getInstance("SHA-256").digest(material.toByteArray(Charsets.UTF_8))
        viewerIdHash = UmaCrypto.bytesToHex(digest)
    }

    private fun syncAlarmClockInventory(data: Map<String, Any?>) {
        for (key in listOf("user_item", "user_item_array", "item_list", "update_item_array")) {
            val ui = data[key] ?: continue
            val uiMap = JsonCodec.asMap(ui)
            if (uiMap != null) {
                if (JsonCodec.asInt(uiMap["item_id"], 0) == 95 && uiMap["number"] != null) {
                    alarmClockInventory = JsonCodec.asInt(uiMap["number"], alarmClockInventory).coerceAtLeast(0)
                    alarmClockInventoryKnown = true
                    return
                }
                continue
            }
            val uiList = JsonCodec.asList(ui) ?: continue
            for (raw in uiList) {
                val entry = JsonCodec.asMap(raw) ?: continue
                if (JsonCodec.asInt(entry["item_id"], 0) == 95 && entry["number"] != null) {
                    alarmClockInventory = JsonCodec.asInt(entry["number"], alarmClockInventory).coerceAtLeast(0)
                    alarmClockInventoryKnown = true
                    return
                }
            }
        }
        client?.itemMap?.get(95)?.let { n ->
            alarmClockInventory = n.coerceAtLeast(0)
            alarmClockInventoryKnown = true
        }
    }

    private fun clocksBudget(state: Map<String, Any?>): Pair<Int, Int> {
        if (!alarmClockInventoryKnown) {
            client?.itemMap?.get(95)?.let { n ->
                alarmClockInventory = n.coerceAtLeast(0)
                alarmClockInventoryKnown = true
            }
        }
        val home = JsonCodec.asMap(state["home_info"]) ?: emptyMap()
        val freeClocks = JsonCodec.asInt(home["available_free_continue_num"], 0).coerceAtLeast(0)
        val rawAvail = home["available_continue_num"]
        val totalAvail = if (rawAvail != null && rawAvail !is Boolean && JsonCodec.asLongOrNull(rawAvail) != null) {
            val careerCap = JsonCodec.asInt(rawAvail, 0).coerceAtLeast(0)
            if (alarmClockInventoryKnown) {
                minOf(careerCap, freeClocks + alarmClockInventory.coerceAtLeast(0))
            } else {
                careerCap
            }
        } else {
            (freeClocks + alarmClockInventory.coerceAtLeast(0)).coerceAtLeast(0)
        }
        return totalAvail to minOf(freeClocks, totalAvail)
    }

    internal fun applyContinue(state: LinkedHashMap<String, Any?>, data: Map<String, Any?>, contType: Int) {
        val home = JsonCodec.asMap(state["home_info"]).orEmpty()
        val before = alarmClockInventory.takeIf { alarmClockInventoryKnown }
        lock.withLock { clocksUsed++ }
        syncAlarmClockInventory(data)
        if (contType == 2 && before != null) {
            alarmClockInventory = minOf(alarmClockInventory, (before - 1).coerceAtLeast(0))
        }
        mergeCareerState(state, data)
        val current = LinkedHashMap(JsonCodec.asMap(state["home_info"]).orEmpty())
        for (key in listOf("available_continue_num", "available_free_continue_num")) {
            val previous = JsonCodec.asLongOrNull(home[key]) ?: continue
            val used = if (key == "available_continue_num" || contType == 1) 1 else 0
            val remaining = (previous.toInt() - used).coerceAtLeast(0)
            current[key] = JsonCodec.asInt(current[key], remaining).coerceIn(0, remaining)
        }
        if (current.isNotEmpty()) state["home_info"] = current
    }

    private fun refreshHomeInfoForClock(state: LinkedHashMap<String, Any?>): Boolean {
        val home = JsonCodec.asMap(state["home_info"]) ?: emptyMap()
        val rawAvail = home["available_continue_num"]
        val hasAvail = rawAvail != null && rawAvail !is Boolean && JsonCodec.asLongOrNull(rawAvail) != null
        if (!hasAvail || JsonCodec.asInt(rawAvail, 0) > 0) {
            val current = JsonCodec.asMap(state["chara_info"]).orEmpty()
            val fresh = loadCareer(current, clockCheck = true)
            val chara = JsonCodec.asMap(fresh["chara_info"]).orEmpty()
            val turn = JsonCodec.asInt(current["turn"])
            val phase = JsonCodec.asInt(current["playing_state"])
            if ((phase == 3 || phase == 14) &&
                (JsonCodec.asInt(chara["turn"], turn) != turn || JsonCodec.asInt(chara["playing_state"], phase) != phase)) {
                state.clear()
                state.putAll(fresh)
                updateTelemetry(state)
                return false
            }
            JsonCodec.asMap(fresh["home_info"])?.let { state["home_info"] = it }
        }
        return true
    }

    private fun racePhaseAfterReload(state: Map<String, Any?>, turn: Int, expected: Int): Int {
        val chara = JsonCodec.asMap(state["chara_info"])
        if (JsonCodec.asInt(chara?.get("turn"), turn) != turn) return 0
        return JsonCodec.asInt(chara?.get("playing_state"), expected)
    }

    private fun decodeRacePayload(
        payload: Map<String, Any?>,
        state: Map<String, Any?>,
        smCid: Long,
        defaultRank: Int,
        allowStateScenario: Boolean = false,
    ): Pair<Int, Int> {
        val vds = JsonCodec.asMap(payload["venus_data_set"]) ?: emptyMap()
        val stateVds = JsonCodec.asMap(state["venus_data_set"]) ?: emptyMap()
        val rsi = JsonCodec.asMap(payload["race_start_info"])
            ?: JsonCodec.asMap(vds["race_start_info"])
            ?: JsonCodec.asMap(state["race_start_info"])
            ?: JsonCodec.asMap(stateVds["race_start_info"])
            ?: emptyMap()
        val decodedPid = JsonCodec.asInt(rsi["program_id"], 0)
        val horses = JsonCodec.asList(rsi["race_horse_data"])
        var scenarioB64 = (payload["race_scenario"] as? String) ?: (vds["race_scenario"] as? String)
        if (allowStateScenario && scenarioB64 == null) {
            scenarioB64 = (state["race_scenario"] as? String) ?: (stateVds["race_scenario"] as? String)
        }
        val rank = if (scenarioB64 != null && horses != null && smCid > 0L) {
            RaceDecoder.decodePlayerRank(scenarioB64, horses, smCid)
        } else {
            defaultRank
        }
        return rank to decodedPid
    }

    private fun reloadCareerState(
        state: LinkedHashMap<String, Any?>,
        clearReward: Boolean = false,
        resetMasterSquare: Boolean = true,
        updateTelemetryFlag: Boolean = true,
    ): LinkedHashMap<String, Any?> {
        val loaded = loadCareer(JsonCodec.asMap(state["chara_info"]))
        state.clear()
        state.putAll(loaded)
        if (clearReward) state.remove("race_reward_info")
        if (resetMasterSquare) {
            prevEndpointWasMasterSquare = false
            masterSquareStreak = 0
        }
        if (updateTelemetryFlag) updateTelemetry(state)
        return loaded
    }

    private fun recordRejectedProgram(turn: Int, pid: Int) {
        if (pid <= 0) return
        val pair = listOf(turn, pid)
        if (pair !in rejectedPrograms) {
            rejectedPrograms.add(pair)
            trimPairList(rejectedPrograms, 32)
        }
    }

    private fun executeRaceMacro(op: String, params: Map<String, Any?>, state: LinkedHashMap<String, Any?>) {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        var turn = JsonCodec.asInt(chara["turn"], JsonCodec.asInt(params["current_turn"], 1))
        var pid = JsonCodec.asInt(
            params["program_id"]
                ?: JsonCodec.asMap(state["race_start_info"])?.get("program_id")
                ?: chara["race_program_id"],
            0,
        )
        val mandatory = JsonCodec.asBool(params["mandatory"], false)
        val rawTargetRank = params["target_rank"]
        val targetRank = if (rawTargetRank == null || rawTargetRank is Boolean) {
            18
        } else {
            JsonCodec.asInt(rawTargetRank, 18).coerceIn(0, 18)
        }
        var phase = (params["phase"] ?: "start").toString().ifBlank { "start" }

        if (op == "race_macro") {
            if (pid <= 0) throw BrainApiException("race_macro missing positive program_id")
            if (listOf(turn, pid) in rejectedPrograms) {
                recordHistory(turn, "Race", "Program $pid already raced this turn", "Skipped")
                return
            }
            state.remove("race_reward_info")
            val liveRsi = JsonCodec.asMap(state["race_start_info"])
            val livePid = JsonCodec.asInt(liveRsi?.get("program_id"), 0)
            val entryRes: LinkedHashMap<String, Any?>? = if (pid > 0 && livePid == pid) {
                recordHistory(turn, "Race", "Program $pid already entered", "Starting")
                null
            } else {
                var resEntry: LinkedHashMap<String, Any?>? = null
                for (entryTry in 0 until 2) {
                    sleepEndpointPacing(scenarioEp("race_entry"))
                    try {
                        resEntry = rpc(scenarioEp("race_entry"), linkedMapOf("program_id" to pid, "current_turn" to turn))
                        break
                    } catch (exc: StateRecoveryException) {
                        if (exc.code == 1503 && entryTry == 0) {
                            reloginAndReload(state, "Date changed (1503) during race entry")
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs in setOf(2, 3, 4)) break
                            continue
                        }
                        if (exc.code != 102 && exc.code != 205) throw exc
                        recordHistory(turn, "Race", "Program $pid was already entered", "Starting directly")
                        resEntry = null
                        break
                    }
                }
                resEntry
            }
            if (entryRes != null) {
                mergeCareerState(state, unwrapEnvelope(entryRes))
                updateTelemetry(state)
                if (drainSingleChoiceEvents(state)) {
                    recordHistory(turn, "Race", "Entered race $pid (awaiting pre-race choice)", "Multi-choice")
                    return
                }
            }
            val psAfterEntry = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
            phase = when (psAfterEntry) {
                3 -> "end"
                4 -> "out"
                else -> "start"
            }
        }

        if (op == "race_resume_macro") {
            if (drainSingleChoiceEvents(state)) return
        }

        if (phase == "start") {
            val runningStyleRaw = params["running_style"]
            val requestedStyle = if (modelMode == "parent_farmer") {
                JsonCodec.asInt(parentOptions?.get("parent_running_style"), 0)
            } else 0
            val runningStyle = when {
                runningStyleRaw !is Number -> -1
                requestedStyle in 1..4 -> requestedStyle
                else -> runningStyleRaw.toInt()
            }
            if (runningStyle in 1..4 && pid > 0) {
                sleepEndpointPacing(scenarioEp("change_running_style"), allowDistraction = false)
                try {
                    val styleRes = rpc(
                        scenarioEp("change_running_style"),
                        linkedMapOf("program_id" to pid, "running_style" to runningStyle, "current_turn" to turn),
                    )
                    mergeCareerState(state, unwrapEnvelope(styleRes))
                } catch (exc: StateRecoveryException) {
                    if (exc.code !in setOf(102, 205, 1503)) throw exc
                    if (requestedStyle in 1..4) {
                        if (exc.code == 1503) {
                            reloginAndReload(state, "Date changed (1503) during style selection")
                        } else {
                            reloadCareerState(state)
                        }
                        val current = JsonCodec.asMap(state["chara_info"])
                        if (JsonCodec.asInt(current?.get("playing_state"), 0) != 2 || JsonCodec.asInt(current?.get("turn"), 0) != turn) return
                        if (JsonCodec.asInt(current?.get("race_running_style"), 0) != requestedStyle) {
                            throw BrainApiException("Running style change rejected. Check the race in game.")
                        }
                    }
                }
            }
        }

        var rank = 0
        val smCid = JsonCodec.asLong(JsonCodec.asMap(state["chara_info"])?.get("single_mode_chara_id"), 0L)

        if (phase == "start") {
            var startRes: LinkedHashMap<String, Any?>? = null
            for (startTry in 0 until 3) {
                sleepEndpointPacing(scenarioEp("race_start"))
                try {
                    startRes = rpc(scenarioEp("race_start"), linkedMapOf("is_short" to 1, "current_turn" to turn))
                    break
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        102 -> {
                            val loaded = reloadCareerState(state)
                            when (racePhaseAfterReload(loaded, turn, 3)) {
                                4 -> phase = "out"
                                3 -> startRes = linkedMapOf("data" to loaded)
                                else -> return
                            }
                            break
                        }
                        1503 -> {
                            if (startTry >= 2) throw exc
                            val loaded = reloginAndReload(state, "Date changed (1503) during race start", attempt = startTry)
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 4) {
                                phase = "out"
                                break
                            }
                            if (curPs == 3) {
                                startRes = linkedMapOf("data" to loaded)
                                break
                            }
                            if (curPs != 2 && state["race_start_info"] == null) return
                            continue
                        }
                        in RACE_SIM_RETRY_CODES, 208 -> {
                            if (startTry >= 2) throw exc
                            sleepErrorRetry(if (exc.code == 208) "cooltime" else "dialog", startTry)
                            val loaded = reloadCareerState(state)
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 4) {
                                phase = "out"
                                break
                            }
                            if (curPs == 3) {
                                startRes = linkedMapOf("data" to loaded)
                                break
                            }
                            if (curPs != 2 && state["race_start_info"] == null) return
                            continue
                        }
                        205 -> {
                            reloadCareerState(state)
                            val curTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 4) {
                                phase = "out"
                                break
                            }
                            if (curPs == 3 && state["race_start_info"] != null) {
                                startRes = linkedMapOf("data" to LinkedHashMap(state))
                                break
                            }
                            recordRejectedProgram(curTurn, pid)
                            recordHistory(curTurn, "Race", "Program $pid refused to start (205)", "Reloaded")
                            return
                        }
                        else -> throw exc
                    }
                }
            }
            if (phase == "start" && startRes != null) {
                val startData = unwrapEnvelope(startRes)
                mergeCareerState(state, startData)
                val (decodedRank, decodedPid) = decodeRacePayload(startData, state, smCid, rank)
                rank = decodedRank
                if (pid <= 0 && decodedPid > 0) {
                    pid = decodedPid
                }
                phase = "end"
            }
        } else if (phase == "end") {
            rank = decodeRacePayload(state, state, smCid, 0, allowStateScenario = true).first
        }

        if (phase == "end" && rank > 0) {
            val canClock: Boolean
            val clockLimit: Int
            if (scenarioId == 4 && burnClocks) {
                canClock = true
                clockLimit = 1
            } else {
                canClock = mandatory && targetRank < 18
                clockLimit = targetRank
            }

            if (canClock && rank > clockLimit && !refreshHomeInfoForClock(state)) return
            var (clocksAvailable, freeClocks) = clocksBudget(state)
            var refusedOnce = false
            var skipToOut = false
            while (canClock && rank > clockLimit && clocksAvailable > 0) {
                val contType = if (freeClocks > 0) 1 else 2
                sleepEndpointPacing(scenarioEp("continue"))
                var needRaceRestart = false
                var contRes: LinkedHashMap<String, Any?>? = null
                try {
                    contRes = rpc(
                        scenarioEp("continue"),
                        linkedMapOf("current_turn" to turn, "continue_type" to contType),
                    )
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        1503 -> {
                            reloginAndReload(state, "Date changed (1503) during clock retry")
                            val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                            turn = JsonCodec.asInt(curChara["turn"], turn)
                            val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                            if (curPs == 4) {
                                skipToOut = true
                                break
                            }
                            if (curPs == 2) {
                                needRaceRestart = true
                            } else if (state["race_start_info"] == null && curPs !in setOf(2, 3, 4)) {
                                return
                            } else {
                                val nextBudget = clocksBudget(state)
                                clocksAvailable = nextBudget.first
                                freeClocks = nextBudget.second
                                if (refusedOnce || clocksAvailable <= 0) break
                                refusedOnce = true
                                continue
                            }
                        }
                        102, 208 -> {
                            sleepErrorRetry(if (exc.code == 208) "cooltime" else "dialog", 0)
                            reloadCareerState(state)
                            val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                            turn = JsonCodec.asInt(curChara["turn"], turn)
                            val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                            if (curPs == 4) {
                                skipToOut = true
                                break
                            }
                            if (curPs == 2) {
                                needRaceRestart = true
                            } else if (state["race_start_info"] == null && curPs !in setOf(2, 3, 4)) {
                                return
                            } else {
                                break
                            }
                        }
                        205 -> {
                            reloadCareerState(state)
                            val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                            val curTurn = JsonCodec.asInt(curChara["turn"], turn)
                            val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                            recordRejectedProgram(curTurn, pid)
                            turn = curTurn
                            if (curPs == 4) {
                                skipToOut = true
                                break
                            }
                            if (curPs == 2) {
                                needRaceRestart = true
                            } else if (state["race_start_info"] == null) {
                                return
                            } else {
                                val nextBudget = clocksBudget(state)
                                clocksAvailable = nextBudget.first
                                freeClocks = nextBudget.second
                                val nextContType = if (freeClocks > 0) 1 else 2
                                if (refusedOnce || clocksAvailable <= 0 || nextContType == contType) break
                                refusedOnce = true
                                sleepRetryPacing(650L, 1450L)
                                continue
                            }
                        }
                        else -> throw exc
                    }
                }
                if (!needRaceRestart && contRes != null) {
                    applyContinue(state, unwrapEnvelope(contRes), contType)
                }
                val remaining = clocksBudget(state)
                clocksAvailable = minOf(clocksAvailable - 1, remaining.first)
                freeClocks = minOf(freeClocks - (if (contType == 1) 1 else 0), remaining.second)
                if (drainSingleChoiceEvents(state)) return

                sleepEndpointPacing(scenarioEp("race_start"), scale = 0.82)
                val retryRes: LinkedHashMap<String, Any?> = try {
                    rpc(scenarioEp("race_start"), linkedMapOf("is_short" to 1, "current_turn" to turn))
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        102, 1503 -> {
                            val loaded = if (exc.code == 1503) {
                                reloginAndReload(state, "Date changed (1503) during clock race restart")
                            } else reloadCareerState(state)
                            when (racePhaseAfterReload(loaded, turn, 3)) {
                                4 -> {
                                    skipToOut = true
                                    break
                                }
                                3 -> loaded
                                else -> return
                            }
                        }
                        in RACE_SIM_RETRY_CODES, 208 -> {
                            sleepErrorRetry(if (exc.code == 208) "cooltime" else "dialog", 0)
                            val reloaded = reloadCareerState(state)
                            if (JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0) == 2) {
                                rpc(scenarioEp("race_start"), linkedMapOf("is_short" to 1, "current_turn" to turn))
                            } else {
                                linkedMapOf("data" to reloaded)
                            }
                        }
                        205 -> {
                            val reloaded = reloadCareerState(state)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 4) {
                                skipToOut = true
                                break
                            }
                            if (state["race_start_info"] == null && curPs !in setOf(2, 3, 4)) return
                            linkedMapOf("data" to reloaded)
                        }
                        else -> throw exc
                    }
                }
                val retryData = unwrapEnvelope(retryRes)
                mergeCareerState(state, retryData)
                rank = decodeRacePayload(retryData, state, smCid, 0).first
                val curClocks = lock.withLock { clocksUsed }
                recordHistory(turn, "Race", "Clock used · retry $curClocks", if (rank > 0) "Program $pid · rank $rank" else "Program $pid")
            }
            if (skipToOut) phase = "out"
        }

        var resultRank = rank
        if (phase == "end") {
            for (endTry in 0 until 4) {
                sleepEndpointPacing(scenarioEp("race_end"), fallbackFloor = 0.16)
                val endRes = try {
                    rpc(scenarioEp("race_end"), linkedMapOf("current_turn" to turn))
                } catch (exc: StateRecoveryException) {
                    val endCode = exc.code
                    if (endCode == 1503) {
                        val loaded = reloginAndReload(state, "Date changed (1503) during race finish", attempt = endTry)
                        val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                        turn = JsonCodec.asInt(curChara["turn"], turn)
                        val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                        if (curPs == 4 || JsonCodec.asMap(state["race_reward_info"]) != null) {
                            linkedMapOf("data" to loaded)
                        } else if (curPs == 2) {
                            sleepEndpointPacing(scenarioEp("race_start"), scale = 0.82)
                            val rsRes = rpc(scenarioEp("race_start"), linkedMapOf("is_short" to 1, "current_turn" to turn))
                            val rsData = unwrapEnvelope(rsRes)
                            mergeCareerState(state, rsData)
                            resultRank = decodeRacePayload(rsData, state, smCid, resultRank).first
                            continue
                        } else if (state["race_start_info"] == null && state["race_reward_info"] == null && curPs !in setOf(2, 3, 4)) {
                            recordRejectedProgram(turn, pid)
                            return
                        } else {
                            continue
                        }
                    } else if (endCode == 208 && endTry < 3) {
                        sleepErrorRetry("cooltime", endTry)
                        val loaded = reloadCareerState(state)
                        val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                        turn = JsonCodec.asInt(curChara["turn"], turn)
                        val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                        if (curPs == 4 || JsonCodec.asMap(state["race_reward_info"]) != null) {
                            linkedMapOf("data" to loaded)
                        } else if (state["race_start_info"] == null && state["race_reward_info"] == null && curPs !in setOf(2, 3, 4)) {
                            recordRejectedProgram(turn, pid)
                            return
                        } else {
                            continue
                        }
                    } else if (endCode == 205) {
                        val loaded = reloadCareerState(state)
                        val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                        turn = JsonCodec.asInt(curChara["turn"], turn)
                        val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                        if (curPs == 4 || JsonCodec.asMap(state["race_reward_info"]) != null) {
                            linkedMapOf("data" to loaded)
                        } else if (curPs == 2 && endTry < 2) {
                            sleepEndpointPacing(scenarioEp("race_start"), scale = 0.82)
                            val rsRes = rpc(scenarioEp("race_start"), linkedMapOf("is_short" to 1, "current_turn" to turn))
                            val rsData = unwrapEnvelope(rsRes)
                            mergeCareerState(state, rsData)
                            resultRank = decodeRacePayload(rsData, state, smCid, resultRank).first
                            continue
                        } else {
                            recordRejectedProgram(turn, pid)
                            recordHistory(turn, "Race", "Program $pid already settled (205)", "Reloaded")
                            return
                        }
                    } else if (endCode != 102) {
                        throw exc
                    } else {
                        val loaded = reloadCareerState(state)
                        if (racePhaseAfterReload(loaded, turn, 4) != 4) return
                        if (state["race_start_info"] == null && state["race_reward_info"] == null) {
                            val curTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            recordRejectedProgram(curTurn, pid)
                            recordHistory(curTurn, "Race", "Program $pid already settled (102)", "Skipped")
                            return
                        }
                        linkedMapOf("data" to loaded)
                    }
                }
                val endData = unwrapEnvelope(endRes)
                mergeCareerState(state, endData)
                val rewardInfo = JsonCodec.asMap(endData["race_reward_info"])
                if (rewardInfo != null && rewardInfo["result_rank"] != null) {
                    resultRank = JsonCodec.asInt(rewardInfo["result_rank"], resultRank)
                }
                phase = "out"
                break
            }
        }

        if (phase == "out") {
            var outRes: LinkedHashMap<String, Any?>? = null
            for (outTry in 0 until 2) {
                sleepEndpointPacing(scenarioEp("race_out"))
                try {
                    outRes = rpc(scenarioEp("race_out"), linkedMapOf("current_turn" to turn))
                    break
                } catch (exc: StateRecoveryException) {
                    if (exc.code == 1503 && outTry == 0) {
                        reloginAndReload(state, "Date changed (1503) during race exit")
                        val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                        turn = JsonCodec.asInt(curChara["turn"], turn)
                        val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                        if (curPs == 4 || JsonCodec.asMap(state["race_reward_info"]) != null) continue
                        recordRejectedProgram(turn, pid)
                        return
                    }
                    if (exc.code != 102 && exc.code != 205) throw exc
                    reloadCareerState(state, clearReward = true)
                    val curTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                    recordRejectedProgram(curTurn, pid)
                    recordHistory(curTurn, "Race", "Program $pid already out", "Reloaded")
                    return
                }
            }
            if (outRes == null) return
            mergeCareerState(state, unwrapEnvelope(outRes), clearRace = true)
            val rewardInfo = JsonCodec.asMap(state["race_reward_info"])
            if (rewardInfo != null && rewardInfo["result_rank"] != null) {
                resultRank = JsonCodec.asInt(rewardInfo["result_rank"], resultRank)
            }
            state.remove("race_reward_info")
            recordRejectedProgram(turn, pid)
            if (pid > 0 && resultRank > 0) {
                pendingSettledRaces.add(
                    linkedMapOf(
                        "turn" to turn,
                        "program_id" to pid,
                        "result_rank" to resultRank,
                    )
                )
            }
            recordHistory(
                turn, "Race",
                if (resultRank > 0) "Program $pid finished P$resultRank" else "Program $pid finished",
                if (resultRank > 0) "Rank $resultRank" else "Rank unavailable",
            )
            val hasMulti = drainSingleChoiceEvents(state)
            val postTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), 0)
            if (!hasMulti && postTurn <= turn) {
                reloadCareerState(state, clearReward = true)
            } else {
                updateTelemetry(state)
            }
        }
    }

    private fun executeVenusRaceMacro(params: Map<String, Any?>, state: LinkedHashMap<String, Any?>) {
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        var turn = JsonCodec.asInt(chara["turn"], JsonCodec.asInt(params["current_turn"], 1))
        var phase = (params["phase"] ?: "entry").toString().ifBlank { "entry" }
        var rank = 0
        val smCid = JsonCodec.asLong(chara["single_mode_chara_id"], 0L)

        if (phase == "entry") {
            for (veTry in 0 until 2) {
                sleepEndpointPacing("single_mode_venus/venus_race_entry")
                try {
                    val entryRes = rpc(
                        "single_mode_venus/venus_race_entry",
                        linkedMapOf("current_turn" to turn),
                    )
                    mergeCareerState(state, unwrapEnvelope(entryRes))
                    updateTelemetry(state)
                    if (drainSingleChoiceEvents(state)) return
                    break
                } catch (exc: StateRecoveryException) {
                    if (exc.code == 1503 && veTry == 0) {
                        reloginAndReload(state, "Date changed (1503) during GM race entry")
                        turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                        if (JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0) in setOf(13, 14, 15)) break
                        continue
                    }
                    if (exc.code != 102 && exc.code != 205) throw exc
                    break
                }
            }
            val curPsVe = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
            phase = when (curPsVe) {
                15 -> "out"
                14 -> "end"
                else -> "start"
            }
        }

        if (phase == "start") {
            var startRes: LinkedHashMap<String, Any?>? = null
            for (vsTry in 0 until 3) {
                sleepEndpointPacing("single_mode_venus/venus_race_start")
                try {
                    startRes = rpc(
                        "single_mode_venus/venus_race_start",
                        linkedMapOf("is_short" to 1, "current_turn" to turn),
                    )
                    break
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        102 -> {
                            val loaded = reloadCareerState(state)
                            when (racePhaseAfterReload(loaded, turn, 14)) {
                                15 -> phase = "out"
                                14 -> startRes = linkedMapOf("data" to loaded)
                                else -> return
                            }
                            break
                        }
                        1503 -> {
                            if (vsTry >= 2) throw exc
                            val loaded = reloginAndReload(state, "Date changed (1503) during GM race start", attempt = vsTry)
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) {
                                phase = "out"
                                break
                            }
                            if (curPs == 14) {
                                startRes = linkedMapOf("data" to loaded)
                                break
                            }
                            if (curPs != 13) return
                            continue
                        }
                        in RACE_SIM_RETRY_CODES, 208 -> {
                            if (vsTry >= 2) throw exc
                            sleepErrorRetry(if (exc.code == 208) "cooltime" else "dialog", vsTry)
                            val loaded = reloadCareerState(state)
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) {
                                phase = "out"
                                break
                            }
                            if (curPs == 14) {
                                startRes = linkedMapOf("data" to loaded)
                                break
                            }
                            if (curPs != 13) return
                            continue
                        }
                        205 -> {
                            reloadCareerState(state)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) {
                                phase = "out"
                                break
                            }
                            if (curPs == 14) {
                                startRes = linkedMapOf("data" to LinkedHashMap(state))
                                break
                            }
                            return
                        }
                        else -> throw exc
                    }
                }
            }
            if (phase == "start" && startRes != null) {
                val startData = unwrapEnvelope(startRes)
                mergeCareerState(state, startData)
                rank = decodeRacePayload(startData, state, smCid, rank).first
                phase = "end"
            }
        } else if (phase == "end") {
            rank = decodeRacePayload(state, state, smCid, rank, allowStateScenario = true).first
        }

        if (phase == "end" && burnClocks && rank > 1) {
            if (!refreshHomeInfoForClock(state)) return
            var (clocksAvailable, freeClocks) = clocksBudget(state)
            var refusedOnce = false
            while (burnClocks && rank > 1 && clocksAvailable > 0) {
                val contType = if (freeClocks > 0) 1 else 2
                sleepEndpointPacing("single_mode_venus/venus_race_continue")
                val contRes = try {
                    rpc(
                        "single_mode_venus/venus_race_continue",
                        linkedMapOf("current_turn" to turn, "continue_type" to contType),
                    )
                } catch (exc: StateRecoveryException) {
                    val vcCode = exc.code
                    when (vcCode) {
                        1503 -> reloginAndReload(state, "Date changed (1503) during GM clock retry")
                        102, 208 -> {
                            sleepErrorRetry(if (vcCode == 208) "cooltime" else "dialog", 0)
                            reloadCareerState(state)
                        }
                        205 -> reloadCareerState(state)
                        else -> throw exc
                    }
                    val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                    turn = JsonCodec.asInt(curChara["turn"], turn)
                    val curPs = JsonCodec.asInt(curChara["playing_state"], 0)
                    if (curPs == 15) {
                        phase = "out"
                        break
                    }
                    if (curPs != 13 && curPs != 14) return
                    if (curPs == 13) {
                        sleepEndpointPacing("single_mode_venus/venus_race_start", scale = 0.82)
                        val retryRes = rpc(
                            "single_mode_venus/venus_race_start",
                            linkedMapOf("is_short" to 1, "current_turn" to turn),
                        )
                        val retryData = unwrapEnvelope(retryRes)
                        mergeCareerState(state, retryData)
                        rank = decodeRacePayload(retryData, state, smCid, 0).first
                        val nextBudget = clocksBudget(state)
                        clocksAvailable = minOf(clocksAvailable - 1, nextBudget.first)
                        freeClocks = minOf(freeClocks - (if (contType == 1) 1 else 0), nextBudget.second)
                        continue
                    }
                    val nextBudget = clocksBudget(state)
                    clocksAvailable = nextBudget.first
                    freeClocks = nextBudget.second
                    val nextContType = if (freeClocks > 0) 1 else 2
                    if (vcCode in setOf(102, 208) || refusedOnce || clocksAvailable <= 0 || (vcCode == 205 && nextContType == contType)) break
                    refusedOnce = true
                    sleepRetryPacing(650L, 1450L)
                    continue
                }

                applyContinue(state, unwrapEnvelope(contRes), contType)
                val curClocks = lock.withLock { clocksUsed }
                val remaining = clocksBudget(state)
                clocksAvailable = minOf(clocksAvailable - 1, remaining.first)
                freeClocks = remaining.second
                if (drainSingleChoiceEvents(state)) return

                sleepEndpointPacing("single_mode_venus/venus_race_start", scale = 0.82)
                val retryRes: LinkedHashMap<String, Any?> = try {
                    rpc(
                        "single_mode_venus/venus_race_start",
                        linkedMapOf("is_short" to 1, "current_turn" to turn),
                    )
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        102, 1503 -> {
                            val loaded = if (exc.code == 1503) {
                                reloginAndReload(state, "Date changed (1503) during GM clock restart")
                            } else reloadCareerState(state)
                            when (racePhaseAfterReload(loaded, turn, 14)) {
                                15 -> {
                                    phase = "out"
                                    break
                                }
                                14 -> loaded
                                else -> return
                            }
                        }
                        in RACE_SIM_RETRY_CODES, 208 -> {
                            sleepErrorRetry(if (exc.code == 208) "cooltime" else "dialog", 0)
                            val reloaded = reloadCareerState(state)
                            if (JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0) == 13) {
                                rpc("single_mode_venus/venus_race_start", linkedMapOf("is_short" to 1, "current_turn" to turn))
                            } else {
                                linkedMapOf("data" to reloaded)
                            }
                        }
                        205 -> {
                            val reloaded = reloadCareerState(state)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) {
                                phase = "out"
                                break
                            }
                            if (curPs !in setOf(13, 14)) return
                            linkedMapOf("data" to reloaded)
                        }
                        else -> throw exc
                    }
                }
                val retryData = unwrapEnvelope(retryRes)
                mergeCareerState(state, retryData)
                rank = decodeRacePayload(retryData, state, smCid, 0).first
                recordHistory(turn, "GM Race", "Clock used · retry $curClocks", if (rank > 0) "Grand Masters race · rank $rank" else "Grand Masters race")
            }
        }

        var resultRank = rank
        if (phase == "end") {
            for (vendTry in 0 until 3) {
                sleepEndpointPacing("single_mode_venus/venus_race_end", fallbackFloor = 0.16)
                val endRes: LinkedHashMap<String, Any?> = try {
                    rpc(
                        "single_mode_venus/venus_race_end",
                        linkedMapOf("current_turn" to turn),
                    )
                } catch (exc: StateRecoveryException) {
                    when (exc.code) {
                        1503 -> {
                            if (vendTry >= 2) throw exc
                            val loaded = reloginAndReload(state, "Date changed (1503) during GM race finish", attempt = vendTry)
                            turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) linkedMapOf("data" to loaded)
                            else if (curPs == 14) continue
                            else return
                        }
                        208 -> {
                            if (vendTry >= 2) throw exc
                            sleepErrorRetry("cooltime", vendTry)
                            val loaded = reloadCareerState(state)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) linkedMapOf("data" to loaded)
                            else if (curPs == 14) continue
                            else return
                        }
                        205 -> {
                            val loaded = reloadCareerState(state)
                            val curPs = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("playing_state"), 0)
                            if (curPs == 15) linkedMapOf("data" to loaded)
                            else return
                        }
                        102 -> {
                            val loaded = reloadCareerState(state)
                            if (racePhaseAfterReload(loaded, turn, 15) != 15) return
                            loaded
                        }
                        else -> throw exc
                    }
                }
                val endData = unwrapEnvelope(endRes)
                mergeCareerState(state, endData)
                val endVds = JsonCodec.asMap(endData["venus_data_set"]) ?: emptyMap()
                val rewardInfo = JsonCodec.asMap(endData["race_reward_info"])
                    ?: JsonCodec.asMap(endVds["race_reward_info"])
                if (rewardInfo != null && rewardInfo["result_rank"] != null) {
                    resultRank = JsonCodec.asInt(rewardInfo["result_rank"], resultRank)
                }
                phase = "out"
                break
            }
        }

        if (phase == "out") {
            var outRes: LinkedHashMap<String, Any?>? = null
            for (voutTry in 0 until 2) {
                sleepEndpointPacing("single_mode_venus/venus_race_out")
                try {
                    outRes = rpc(
                        "single_mode_venus/venus_race_out",
                        linkedMapOf("current_turn" to turn),
                    )
                    break
                } catch (exc: StateRecoveryException) {
                    if (exc.code == 1503 && voutTry == 0) {
                        reloginAndReload(state, "Date changed (1503) during GM race exit")
                        val curChara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
                        turn = JsonCodec.asInt(curChara["turn"], turn)
                        if (JsonCodec.asInt(curChara["playing_state"], 0) == 15) continue
                        return
                    }
                    if (exc.code != 102 && exc.code != 205) throw exc
                    reloadCareerState(state, clearReward = true)
                    return
                }
            }
            if (outRes == null) return
            val outData = unwrapEnvelope(outRes)
            mergeCareerState(state, outData, clearRace = true)
            val venus = JsonCodec.asMap(state["venus_data_set"])
            val reward = JsonCodec.asMap(outData["race_reward_info"])
                ?: JsonCodec.asMap(JsonCodec.asMap(outData["venus_data_set"])?.get("race_reward_info"))
                ?: if (resultRank == 0) JsonCodec.asMap(state["race_reward_info"] ?: venus?.get("race_reward_info")) else null
            resultRank = JsonCodec.asInt(reward?.get("result_rank"), resultRank)
            state.remove("race_reward_info")
            if (venus != null) state["venus_data_set"] = venus - setOf("race_start_info", "race_scenario", "race_reward_info")
            recordHistory(
                turn,
                "GM Race",
                if (resultRank > 0) "Grand Masters race finished P$resultRank" else "Grand Masters race finished",
                if (resultRank > 0) "Rank $resultRank" else "Rank unavailable",
            )
            val hasMulti = drainSingleChoiceEvents(state)
            val postTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), 0)
            if (!hasMulti && postTurn <= turn) {
                reloadCareerState(state, clearReward = true)
            } else {
                updateTelemetry(state)
            }
        }
    }

    private fun StateRecoveryException.isActionRejection() =
        !ambiguous && recovery != "abort" && code in setOf(102, 205, 2501)

    private fun StateRecoveryException.isSkillRejection() =
        !ambiguous && recovery != "abort" && code in setOf(102, 200, 205, 2501, 2502)

    private fun executeRpcStep(params: Map<String, Any?>, state: LinkedHashMap<String, Any?>) {
        val endpoint = (params["endpoint"] ?: "").toString().trim()
        val payload = LinkedHashMap<String, Any?>(JsonCodec.asMap(params["payload"]) ?: emptyMap())
        if (endpoint.isEmpty()) throw BrainApiException("rpc_step missing endpoint")
        val turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), JsonCodec.asInt(payload["current_turn"], 1))

        if (endpoint.endsWith("/master_square")) {
            sleepEndpointPacing(
                endpoint = endpoint,
                streak = masterSquareStreak,
                fallbackFloor = if (prevEndpointWasMasterSquare) 0.08 else 0.0,
            )
            syncRejectedSquares(state)
            val prevLive = JsonCodec.asMap(state["live_data_set"])
            val rawBeforeArr = if (prevLive != null && prevLive["master_live_id_array"] != null) {
                JsonCodec.asList(prevLive["master_live_id_array"])
            } else {
                null
            }
            val beforeSongs = rawBeforeArr?.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }?.toSet()
            val prevMastered = lock.withLock { telemetrySongs["mastered"] ?: 0 }
            pendingSquareAttempt = if (isMasterSquarePhase(state)) {
                SquareAttempt(
                    turn = turn,
                    squareId = JsonCodec.asInt(payload["square_id"], 0),
                    playingState = 10,
                    board = squareBoardSignature(state),
                    state = squareStateSignature(state),
                )
            } else {
                null
            }
            val res = rpc(endpoint, payload)
            pendingSquareAttempt = null
            rejectedSquares.clear()
            rejectedSquareBoard = null
            mergeCareerState(state, unwrapEnvelope(res))
            reloadCareerState(state, resetMasterSquare = false)
            prevEndpointWasMasterSquare = true
            masterSquareStreak += 1

            val sqId = payload["square_id"]?.toString() ?: ""
            val afterArr = JsonCodec.asList(JsonCodec.asMap(state["live_data_set"])?.get("master_live_id_array")) ?: emptyList()
            val afterSongs = afterArr.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }.toSet()
            val gained = if (beforeSongs != null) (afterSongs - beforeSongs).sorted() else emptyList()
            val masteredNow = lock.withLock { telemetrySongs["mastered"] ?: 0 }
            val isSong = if (beforeSongs != null) gained.isNotEmpty() else masteredNow > prevMastered

            val lesson = JsonCodec.asMap(params["lesson"]) ?: emptyMap()
            val lessonKind = (lesson["kind"] ?: "").toString().trim().lowercase()
            val lessonLabel = (lesson["label"] ?: "").toString().trim()
            val lessonDetail = (lesson["detail"] ?: "").toString().trim()
            if (lessonLabel.isNotEmpty()) {
                val historyKind = if (isSong || lessonKind == "song") "Song" else "Lesson"
                val label = if (historyKind == "Song" && gained.isNotEmpty()) "$lessonLabel ${gained[0]}" else lessonLabel
                val detail = if (lessonDetail.isNotEmpty()) "$lessonDetail · Songs: $masteredNow" else "Songs: $masteredNow"
                val action = if (lessonDetail.isNotEmpty()) "$label · slot $sqId · $lessonDetail" else "$label · slot $sqId"
                recordHistory(turn, historyKind, action, detail)
            } else if (isSong) {
                val label = if (gained.isNotEmpty()) "Learned song ${gained[0]}" else "Learned song"
                recordHistory(turn, "Song", "$label · slot $sqId", "Songs: $masteredNow")
            } else {
                recordHistory(turn, "Lesson", "Technique lesson · slot $sqId", "Songs: $masteredNow")
            }
            return
        }

        if (endpoint.endsWith("/spirit_use")) {
            prevEndpointWasMasterSquare = false
            masterSquareStreak = 0
            sleepEndpointPacing(endpoint)
            val res = try {
                rpc(endpoint, payload)
            } catch (exc: StateRecoveryException) {
                if (!exc.isActionRejection()) throw exc
                rejectedWisdom = true
                rejectedTurn = turn
                reloadCareerState(state)
                recordHistory(turn, "Recovery", "Goddess Wisdom refused by server", "Reloaded")
                return
            }
            mergeCareerState(state, unwrapEnvelope(res))
            reloadCareerState(state)
            val gLabel = lock.withLock {
                (telemetryGm["active_goddess_label"]?.toString() ?: "").ifEmpty { "Goddess Wisdom" }
            }
            recordHistory(turn, "Wisdom", "Activated $gLabel", "Turn $turn")
            return
        }

        if (endpoint.endsWith("/factor_select")) {
            prevEndpointWasMasterSquare = false
            masterSquareStreak = 0
            val reqTurn = JsonCodec.asInt(payload["current_turn"], turn)
            val rawSkillIds = JsonCodec.asList(payload["skill_id_array"])
            val skillIds = rawSkillIds?.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }
            val careerFailed = JsonCodec.asBool(payload["career_failed"], false)
            var evCnt = skillIds?.size ?: 0
            val c = client ?: throw IllegalStateException("Client not initialized")
            sleepEndpointPacing(endpoint)
            val res: LinkedHashMap<String, Any?> = try {
                checkStop()
                lock.withLock { apiCalls += 1 }
                c.factorSelect(skillIdArray = skillIds, currentTurn = reqTurn)
            } catch (exc: StateRecoveryException) {
                if (!exc.isActionRejection()) throw exc
                if (!skillIds.isNullOrEmpty()) {
                    var fallbackRes: LinkedHashMap<String, Any?>? = null
                    if (skillIds.size > 1) {
                        for (candSid in skillIds) {
                            try {
                                checkStop()
                                lock.withLock { apiCalls += 1 }
                                fallbackRes = c.factorSelect(skillIdArray = listOf(candSid), currentTurn = reqTurn)
                                evCnt = 1
                                break
                            } catch (rejected: StateRecoveryException) {
                                if (!rejected.isActionRejection()) throw rejected
                            }
                        }
                    }
                    fallbackRes ?: run {
                        checkStop()
                        lock.withLock { apiCalls += 1 }
                        evCnt = 0
                        c.factorSelect(skillIdArray = null, currentTurn = reqTurn)
                    }
                } else {
                    reloadCareerState(state)
                    if (
                        JsonCodec.asMap(state["single_mode_factor_select_common"]) != null ||
                        JsonCodec.asMap(state["single_mode_factor_lottery_common"]) != null ||
                        JsonCodec.asMap(state["resume_factor_select"]) != null ||
                        isCareerSettled(state)
                    ) {
                        return
                    }
                    throw exc
                }
            }
            mergeCareerState(state, unwrapEnvelope(res))
            updateTelemetry(state)
            if (careerFailed) {
                recordHistory(turn, "Finish", "Career failed · rolling sparks", "Turn $turn")
            } else {
                recordHistory(turn, "Evolution", "Evolved $evCnt skill(s)", "Turn $turn")
            }
            return
        }

        if (endpoint.endsWith("/finish")) {
            prevEndpointWasMasterSquare = false
            masterSquareStreak = 0
            val reqTurn = JsonCodec.asInt(payload["current_turn"], turn)
            val lotteryId = JsonCodec.asInt(payload["factor_lottery_id"], 1)
            val careerFailed = JsonCodec.asBool(payload["career_failed"], false)
            val c = client ?: throw IllegalStateException("Client not initialized")
            sleepEndpointPacing(endpoint)
            checkStop()
            lock.withLock { apiCalls += 1 }
            val res = c.finishCareer(currentTurn = reqTurn, factorLotteryId = lotteryId)
            mergeCareerState(state, unwrapEnvelope(res))
            captureLoopBlueprint(state)
            updateTelemetry(state)
            recordHistory(
                turn,
                "Finish",
                if (careerFailed) "Settled failed career" else "Settled career",
                "Turn $turn",
            )
            return
        }

        if (endpoint.endsWith("/gain_skills")) {
            prevEndpointWasMasterSquare = false
            masterSquareStreak = 0
            val rawArr = JsonCodec.asList(payload["gain_skill_info_array"])
                ?: JsonCodec.asList(payload["skill_select_array"])
                ?: JsonCodec.asList(payload["skill_Select_array"])
                ?: emptyList()
            val skillItems = rawArr.mapNotNull { item ->
                val row = JsonCodec.asMap(item) ?: return@mapNotNull null
                val sid = JsonCodec.asInt(row["skill_id"], 0)
                if (sid <= 0) return@mapNotNull null
                val lvl = JsonCodec.asInt(row["level"] ?: row["skill_level"], 1)
                linkedMapOf<String, Any?>("skill_id" to sid, "level" to lvl)
            }
            if (skillItems.isEmpty()) throw BrainApiException("gain_skills missing skill items")
            val reqTurn = JsonCodec.asInt(payload["current_turn"], turn)
            val c = client ?: throw IllegalStateException("Client not initialized")
            sleepEndpointPacing(endpoint, itemCount = skillItems.size)
            val res = try {
                checkStop()
                lock.withLock { apiCalls += 1 }
                c.gainSkills(skillItems, reqTurn)
            } catch (exc: StateRecoveryException) {
                if (!exc.isSkillRejection()) throw exc
                if (skillItems.size > 1) {
                    var boughtAny = false
                    for ((skIdx, item) in skillItems.withIndex()) {
                        sleepEndpointPacing(
                            endpoint = endpoint,
                            streak = skIdx,
                            itemCount = 1,
                            scale = 0.35,
                            allowDistraction = false,
                        )
                        try {
                            checkStop()
                            lock.withLock { apiCalls += 1 }
                            val resI = c.gainSkills(listOf(item), reqTurn)
                            mergeCareerState(state, unwrapEnvelope(resI))
                            boughtAny = true
                        } catch (excI: StateRecoveryException) {
                            if (!excI.isSkillRejection()) throw excI
                            rejectedTurn = turn
                            val sid = JsonCodec.asInt(item["skill_id"], 0)
                            if (sid > 0 && sid !in rejectedSkills) {
                                rejectedSkills.add(sid)
                            }
                        }
                    }
                    rejectedTurn = turn
                    reloadCareerState(state)
                    if (boughtAny) {
                        val spLeft = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("skill_point"), 0)
                        recordHistory(turn, "Skill", "Bought terminal skills", "SP left: $spLeft")
                        return
                    }
                    recordHistory(turn, "Recovery", "Skill purchase refused by server", "Reloaded")
                    return
                }
                rejectedTurn = turn
                for (item in skillItems) {
                    val sid = JsonCodec.asInt(item["skill_id"], 0)
                    if (sid > 0 && sid !in rejectedSkills) {
                        rejectedSkills.add(sid)
                    }
                }
                reloadCareerState(state)
                recordHistory(turn, "Recovery", "Skill purchase refused by server", "Reloaded")
                return
            }
            mergeCareerState(state, unwrapEnvelope(res))
            reloadCareerState(state)
            val sidsStr = skillItems.joinToString(", ") { item ->
                val sid = JsonCodec.asInt(item["skill_id"], 0)
                activeCatalog()?.skillShop?.skillName(sid) ?: sid.toString()
            }
            val label = if (skillItems.size == 1) "Learned skill $sidsStr" else "Learned ${skillItems.size} skills ($sidsStr)"
            val spLeft = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("skill_point"), 0)
            recordHistory(turn, "Skill", label, "SP left: $spLeft")
            return
        }

        prevEndpointWasMasterSquare = false
        masterSquareStreak = 0

        if (endpoint.endsWith("/load")) {
            reloadCareerState(state, resetMasterSquare = false)
            return
        }

        if (endpoint.endsWith("/exec_command")) {
            val rawCmdId = JsonCodec.asInt(payload["command_id"], 0)
            val effCmdId = if (rawCmdId != 0) rawCmdId else JsonCodec.asInt(payload["command_group_id"], 0)
            val partners = mutableListOf<Int>()
            var cmdType = 0
            val cmdArray = JsonCodec.asList(JsonCodec.asMap(state["home_info"])?.get("command_info_array"))
                ?.takeIf { it.isNotEmpty() }
                ?: JsonCodec.asList(JsonCodec.asMap(state["live_data_set"])?.get("command_info_array"))
                ?: emptyList()
            for (item in cmdArray) {
                val row = JsonCodec.asMap(item) ?: continue
                val rowCid = JsonCodec.asInt(row["command_id"]).takeIf { it > 0 }
                    ?: JsonCodec.asInt(row["command_group_id"])
                if (rowCid > 0 && rowCid == effCmdId) {
                    val pList = JsonCodec.asList(row["training_partner_array"]) ?: emptyList()
                    for (p in pList) {
                        JsonCodec.asLongOrNull(p)?.let { partners.add(it.toInt()) }
                    }
                    cmdType = JsonCodec.asInt(row["command_type"], 0)
                    break
                }
            }
            val isTraining = cmdType == 1 || effCmdId in TRAINING_COMMAND_IDS
            val charaBefore = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
            val hpBefore = JsonCodec.asInt(charaBefore["vital"], 100)
            val maxHpBefore = JsonCodec.asInt(charaBefore["max_vital"], 100).coerceAtLeast(1)
            val (preTurn, preSum, preSp) = statSumAndSp(state["chara_info"])
            sleepTurnPacing(
                turn = turn,
                lowEnergy = hpBefore < maxHpBefore * 0.45,
                afterFailure = lastTrainingFailed,
            )
            val res = try {
                rpc(endpoint, payload)
            } catch (exc: StateRecoveryException) {
                val code = exc.code
                if (code == 102 || !exc.isActionRejection()) throw exc
                val sameTurnCount = commandAttempts.count { it[0] == turn }
                if (sameTurnCount >= 3) throw exc
                commandAttempts.add(listOf(turn, effCmdId))
                trimPairList(commandAttempts, 64)
                reloadCareerState(state)
                val pair = listOf(turn, effCmdId)
                if (pair !in rejectedCommands) {
                    rejectedCommands.add(pair)
                    trimPairList(rejectedCommands, 32)
                }
                recordHistory(turn, "Recovery", "Command $effCmdId refused by the server ($code)", "Reloaded")
                return
            }
            val resData = unwrapEnvelope(res)
            val responseState = normalizeCareerState(resData)
            val cmdRes = JsonCodec.asMap(responseState["command_result"]) ?: emptyMap()
            lastCommand = linkedMapOf(
                "turn" to turn,
                "command_id" to (JsonCodec.asInt(cmdRes["command_id"]).takeIf { it > 0 }
                    ?: JsonCodec.asInt(cmdRes["command_group_id"]).takeIf { it > 0 }
                    ?: effCmdId),
                "result_state" to JsonCodec.asInt(cmdRes["result_state"], 0),
                "partners" to partners,
            )
            mergeCareerState(state, resData)
            if (JsonCodec.asMap(responseState["home_info"]) == null || JsonCodec.asMap(responseState["chara_info"]) == null) {
                reloadCareerState(state, updateTelemetryFlag = false)
            }
            prevEndpointWasMasterSquare = false
            updateTelemetry(state)
            val (postTurn, postSum, postSp) = statSumAndSp(state["chara_info"])
            val trainingFailed = isTraining &&
                preSum > 0 &&
                postTurn > preTurn &&
                (postSum < preSum || (postSum == preSum && postSp <= preSp))
            lastTrainingFailed = trainingFailed
            if (trainingFailed) {
                lock.withLock { trainingsFailed += 1 }
            }
            val label = COMMAND_LABELS[effCmdId] ?: "Command $effCmdId"
            val st = lock.withLock { LinkedHashMap(telemetryStats) }
            val detail = if (trainingFailed) {
                "Training failed · HP ${st["hp"]}/${st["max_hp"]}"
            } else {
                "HP ${st["hp"]}/${st["max_hp"]} · SPD ${st["speed"]} WIT ${st["wit"]}"
            }
            recordHistory(
                turn,
                "Turn",
                label,
                detail,
            )
            return
        }

        if (endpoint.endsWith("/check_event") || endpoint.endsWith("/live_start") || endpoint.endsWith("/minigame_end")) {
            val reqPayload = LinkedHashMap<String, Any?>(payload)
            if (endpoint.endsWith("/minigame_end") && JsonCodec.asMap(reqPayload["result"]) == null) {
                reqPayload["result"] = buildCraneResult(JsonCodec.asMap(state["chara_info"]))
            }
            when {
                endpoint.endsWith("/check_event") -> sleepEndpointPacing("check_event_choice")
                endpoint.endsWith("/live_start") -> sleepEndpointPacing(endpoint)
                else -> {
                    val gotPre = JsonCodec.asInt(JsonCodec.asMap(reqPayload["result"])?.get("result_value"), 0)
                    sleepEndpointPacing(endpoint, itemCount = gotPre)
                }
            }
            val res = rpc(endpoint, reqPayload)
            if (endpoint.endsWith("/check_event")) {
                applyEventResult(state, res)
            } else {
                mergeCareerState(state, unwrapEnvelope(res))
            }
            updateTelemetry(state)
            when {
                endpoint.endsWith("/check_event") -> {
                    val choiceNum = reqPayload["choice_number"] ?: 0
                    recordHistory(turn, "Choice", "Event ${reqPayload["event_id"]} -> choice $choiceNum", "Brain choice")
                }
                endpoint.endsWith("/live_start") -> {
                    val mastered = lock.withLock { telemetrySongs["mastered"] ?: 0 }
                    recordHistory(turn, "Concert", "Started Grand Live concert", "Songs: $mastered")
                }
                else -> {
                    val got = JsonCodec.asInt(JsonCodec.asMap(reqPayload["result"])?.get("result_value"), 0)
                    val label = if (got > 0) "Won claw machine ($got plushies)" else "Completed minigame"
                    recordHistory(turn, "Minigame", label, "Turn $turn")
                }
            }
            return
        }

        if (endpoint.endsWith("/race_entry")) {
            val pid = JsonCodec.asInt(payload["program_id"], 0)
            if (pid <= 0) throw BrainApiException("rpc_step race_entry missing program_id")
            executeRaceMacro(
                "race_macro",
                linkedMapOf(
                    "program_id" to pid,
                    "current_turn" to turn,
                    "mandatory" to JsonCodec.asBool(payload["mandatory"], false),
                    "target_rank" to JsonCodec.asInt(payload["target_rank"], 18).let { if (it == 0) 18 else it },
                ),
                state,
            )
            return
        }

        if (endpoint.endsWith("/continue") || endpoint.endsWith("/venus_race_continue")) {
            sleepEndpointPacing(endpoint)
            val res = try {
                rpc(endpoint, payload)
            } catch (exc: StateRecoveryException) {
                if (exc.code != 205) throw exc
                reloadCareerState(state)
                val curTurn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), turn)
                val curPid = JsonCodec.asInt(JsonCodec.asMap(state["race_start_info"])?.get("program_id"), 0)
                if (curPid > 0) recordRejectedProgram(curTurn, curPid)
                recordHistory(curTurn, "Recovery", "$endpoint refused (205)", "Reloaded")
                return
            }
            applyContinue(state, unwrapEnvelope(res), JsonCodec.asInt(payload["continue_type"]))
            updateTelemetry(state)
            recordHistory(turn, "RPC", endpoint, "Turn $turn")
            return
        }

        sleepEndpointPacing(endpoint)
        val res = rpc(endpoint, payload)
        mergeCareerState(state, unwrapEnvelope(res))
        updateTelemetry(state)
        recordHistory(turn, "RPC", endpoint, "Turn $turn")
    }

    private fun ensureSuccessionLineage(
        state: LinkedHashMap<String, Any?>?,
        accountData: Map<String, Any?>? = null,
        preData: Map<String, Any?>? = null,
        rentalVid: Long = 0L,
        rentalTid: Long = 0L,
    ) {
        if (scenarioId != 5 || state == null) return
        val existing = JsonCodec.asList(state["succession_trained_chara_data"])
        val existingLen = existing?.size ?: 0
        if (preData == null && existingLen >= 6) return
        val (acct, acctVer) = lock.withLock {
            (accountData ?: _latestAccountData) to _latestAccountDataVersion
        }
        val chara = JsonCodec.asMap(state["chara_info"])
        val smCid = JsonCodec.asLong(chara?.get("single_mode_chara_id"), 0L)
        val p1 = JsonCodec.asLong(chara?.get("succession_trained_chara_id_1"), 0L)
        val p2 = JsonCodec.asLong(chara?.get("succession_trained_chara_id_2"), 0L)
        val addLen = JsonCodec.asList(state["add_trained_chara_array"])?.size ?: 0
        val verPart = if (accountData == null) acctVer else -1
        val key = "$smCid:$p1:$p2:$addLen:$verPart"
        if (preData == null && lineageAttemptKey == key) return
        val lineage = StateStripper.buildSuccessionLineage(
            state,
            accountData = acct,
            preData = preData,
            rentalViewerId = rentalVid,
            rentalTrainedCharaId = rentalTid,
        )
        if (preData == null) lineageAttemptKey = key
        if (lineage != null && lineage.size > existingLen) {
            state["succession_trained_chara_data"] = lineage
        }
    }

    private fun decideRecovering(brain: BrainClient, state: LinkedHashMap<String, Any?>): Map<String, Any?> {
        var turn = lock.withLock { telemetryTurn }
        var probeResets = 0
        var statResets = 0
        var transientRetries = 0
        while (true) {
            checkStop()
            syncRejectedSquares(state)
            ensureSuccessionLineage(state)
            val stripped = StateStripper.stripCareerState(state, scenarioId = scenarioId)
            val delta = linkedMapOf<String, Any?>(
                "drained_stories" to pendingDrainedStories.toList(),
                "settled_races" to pendingSettledRaces.map { LinkedHashMap(it) },
                "last_command" to lastCommand?.let { LinkedHashMap(it) },
                "needs_post_square_reload" to false,
                "rejected_programs" to rejectedPrograms.map { it.toList() },
                "rejected_commands" to rejectedCommands.map { it.toList() },
                "rejected_squares" to rejectedSquares.map { it.toList() },
            )
            if (scenarioId == 5) {
                delta["rejected_skills"] = rejectedSkills.toList()
                delta["rejected_wisdom"] = rejectedWisdom
            }
            val options = linkedMapOf<String, Any?>(
                "burn_clocks" to burnClocks,
                "resume" to resumePending,
                "scenario_id" to scenarioId,
                "mode" to modelMode,
            )
            val activeCm = cmOptions
            if (activeCm != null && JsonCodec.asBool(activeCm["cm_mode"], false)) {
                options.putAll(activeCm)
            }
            if (modelMode == "parent_farmer") {
                val activeParent = parentOptions
                if (activeParent != null && activeParent.isNotEmpty()) {
                    options.putAll(activeParent)
                } else {
                    options.putAll(buildParentBrainOptions(defaultParentConfigMap()))
                }
            }

            val onGmWait: ((Map<String, Any?>) -> Unit)? = if (scenarioId == 5) {
                { info ->
                    checkStop()
                    val elapsedS = Math.round(JsonCodec.asDouble(info["elapsed_ms"], 0.0) / 1000.0).toInt()
                    val qDepth = JsonCodec.asInt(info["queue_depth"], 0)
                    val stLabel = (info["status"] ?: "running").toString()
                    val msg = if (stLabel == "queued" && qDepth > 0) {
                        "Queued ($qDepth) · ${elapsedS}s"
                    } else {
                        "Searching · ${elapsedS}s"
                    }
                    lock.withLock { lastAction = msg }
                }
            } else {
                null
            }

            val decision = try {
                brain.decide(
                    viewerIdHash,
                    stripped,
                    delta,
                    options,
                    scenarioId = scenarioId,
                    onWait = onGmWait,
                )
            } catch (exc: BrainApiException) {
                val msg = exc.message.orEmpty()
                val isTransientStatus = exc.statusCode in setOf(502, 503, 504) &&
                    exc.code !in setOf("scenario_unavailable", "gm_disabled")
                val isTransientTransport = exc.statusCode == null &&
                    exc.code != "cancelled" &&
                    (msg.startsWith("decide request failed (") || msg.startsWith("job poll failed ("))
                if ((isTransientStatus || isTransientTransport) && transientRetries < 3) {
                    transientRetries += 1
                    val label = if (exc.statusCode != null) "HTTP ${exc.statusCode}" else "network error"
                    recordHistory(turn, "Recovery", "Brain transient failure ($label); retry $transientRetries/3", "retry")
                    sleepErrorRetry("dialog", transientRetries - 1)
                    continue
                }
                val note = when {
                    exc.statusCode == 422 && exc.code == "stat_regression" && statResets < 2 -> {
                        statResets += 1
                        "Stats dropped; brain session reset $statResets/2"
                    }
                    exc.statusCode == 429 && exc.code == "probe_cap" && probeResets < 4 -> {
                        probeResets += 1
                        "probe cap reached; session reset $probeResets/4"
                    }
                    else -> throw exc
                }
                recordHistory(turn, "Recovery", note, "retry")
                closeBrainCareer(brain)
                resumePending = true
                sleepRetryPacing(750L, 1550L)
                reloadCareerState(state)
                turn = lock.withLock { telemetryTurn }
                continue
            }
            checkStop()
            resumePending = false
            pendingDrainedStories.clear()
            pendingSettledRaces.clear()
            lastCommand = null
            return decision
        }
    }

    private fun closeBrainCareer(brain: BrainClient) {
        try {
            brain.closeCareer(viewerIdHash, scenarioId = scenarioId)
        } catch (exc: Exception) {
            val turn = lock.withLock { telemetryTurn }
            recordHistory(turn, "Cleanup", "Brain session close failed: ${exc.message}", "close_failed")
        }
    }

    private fun formatCountdown(seconds: Double): String {
        val secs = maxOf(0L, seconds.roundToLong())
        val hours = secs / 3600L
        val rem = secs % 3600L
        val mins = rem / 60L
        val sec = rem % 60L
        if (hours > 0L) return "${hours}h ${"%02d".format(mins)}m"
        if (mins > 0L) return "${mins}m ${"%02d".format(sec)}s"
        return "${sec}s"
    }

    private fun captureLoopBlueprint(
        state: Map<String, Any?>?,
        accountData: Map<String, Any?>? = null,
    ) {
        if (state == null) return
        val chara = JsonCodec.asMap(state["chara_info"]) ?: return
        val cardId = JsonCodec.asInt(chara["card_id"], 0)
        if (cardId <= 0) return
        val prev = loopBlueprint ?: emptyMap()
        val rawSups = JsonCodec.asList(chara["support_card_array"])
        val supPairs = mutableListOf<Pair<Int, Int>>()
        var friendCardId = JsonCodec.asInt(prev["friend_card_id"], 0)
        var friendViewerId = JsonCodec.asLong(prev["friend_viewer_id"], 0L)
        var friendLb = JsonCodec.asInt(prev["friend_lb"], 0)
        if (!rawSups.isNullOrEmpty()) {
            rawSups.forEachIndexed { idxS, item ->
                val row = JsonCodec.asMap(item) ?: return@forEachIndexed
                val pos = JsonCodec.asInt(row["position"], idxS + 1)
                val scid = JsonCodec.asInt(row["support_card_id"], 0)
                if (scid <= 0) return@forEachIndexed
                if (pos == 6) {
                    friendCardId = scid
                    val ownerVid = JsonCodec.asLong(row["owner_viewer_id"], 0L)
                    if (ownerVid > 0L) friendViewerId = ownerVid
                    val lbVal = row["limit_break_count"]
                    if (lbVal != null && lbVal !is Boolean) {
                        friendLb = JsonCodec.asInt(lbVal, friendLb)
                    }
                } else if (pos in 1..5) {
                    supPairs.add(pos to scid)
                }
            }
        }
        supPairs.sortBy { it.first }
        @Suppress("UNCHECKED_CAST")
        val prevSups = (prev["support_card_ids"] as? List<Int>) ?: emptyList()
        val supportCardIds = if (supPairs.size == 5) supPairs.map { it.second } else prevSups.toList()

        val p1 = if (chara.containsKey("succession_trained_chara_id_1")) {
            JsonCodec.asLong(chara["succession_trained_chara_id_1"], 0L)
        } else {
            JsonCodec.asLong(prev["parent_id_1"], 0L)
        }
        val p2 = if (chara.containsKey("succession_trained_chara_id_2")) {
            JsonCodec.asLong(chara["succession_trained_chara_id_2"], 0L)
        } else {
            JsonCodec.asLong(prev["parent_id_2"], 0L)
        }
        val acct = if (accountData != null) unwrapEnvelope(accountData) else (lock.withLock { _latestAccountData } ?: emptyMap())
        val myVid = JsonCodec.asLong(JsonCodec.asMap(acct["user_info"])?.get("viewer_id"), 0L)
        val lightAcct = JsonCodec.asMap(acct["single_mode_chara_light"])
        val rental = JsonCodec.asMap(chara["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(state["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(lightAcct?.get("rental_succession_trained_chara"))
        var rentalVid = JsonCodec.asLong(rental?.get("viewer_id"), 0L)
            .takeIf { it > 0L } ?: JsonCodec.asLong(prev["rental_viewer_id"], 0L)
        var rentalTid = JsonCodec.asLong(rental?.get("trained_chara_id"), 0L)
            .takeIf { it > 0L } ?: JsonCodec.asLong(prev["rental_trained_chara_id"], 0L)
        var rentalSlot = JsonCodec.asInt(prev["rental_slot"], 0)
        var rentalCardId = JsonCodec.asInt(rental?.get("card_id"), 0)
            .takeIf { it > 0 } ?: JsonCodec.asInt(prev["rental_card_id"], 0)
        @Suppress("UNCHECKED_CAST")
        var rentalSaddles: List<Int> = (prev["rental_saddles"] as? List<Int>) ?: emptyList()
        @Suppress("UNCHECKED_CAST")
        var rentalFactors: List<Int> = (prev["rental_factors"] as? List<Int>) ?: emptyList()
        val rentalIsCircle = JsonCodec.asBool(rental?.get("is_circle_member"), JsonCodec.asBool(prev["rental_is_circle_member"], false))
        val rentalIsEvent = JsonCodec.asBool(rental?.get("is_event_rental"), JsonCodec.asBool(prev["rental_is_event_rental"], false))

        fun extractFactorSig(rowObj: Map<String, Any?>): List<Int> {
            val outF = mutableListOf<Int>()
            for (item in JsonCodec.asList(rowObj["factor_info_array"]).orEmpty()) {
                val fid = JsonCodec.asInt(JsonCodec.asMap(item)?.get("factor_id"), 0)
                if (fid > 0) outF.add(fid)
            }
            if (outF.isEmpty()) {
                for (item in JsonCodec.asList(rowObj["factor_id_array"]).orEmpty()) {
                    val fid = JsonCodec.asInt(item, 0)
                    if (fid > 0) outF.add(fid)
                }
            }
            outF.sort()
            return outF
        }

        val poolRows = mutableListOf<Map<String, Any?>>()
        for (srcObj in listOf(state, acct)) {
            for (listKey in listOf("add_trained_chara_array", "trained_chara_array", "trained_chara")) {
                for (item in JsonCodec.asList(srcObj[listKey]).orEmpty()) {
                    JsonCodec.asMap(item)?.let { poolRows.add(it) }
                }
            }
        }
        for ((slotIdx, pid) in listOf(1 to p1, 2 to p2)) {
            if (pid <= 0L) continue
            for (rowItem in poolRows) {
                if (JsonCodec.asLong(rowItem["trained_chara_id"], 0L) != pid) continue
                val oVid = JsonCodec.asLong(rowItem["owner_viewer_id"], 0L)
                val oTid = JsonCodec.asLong(rowItem["owner_trained_chara_id"], 0L)
                val rVid = JsonCodec.asLong(rowItem["viewer_id"], 0L)
                val isSaved = JsonCodec.asInt(rowItem["is_saved"], 1)
                val isForeignOwner = oVid > 0L && (myVid <= 0L || oVid != myVid)
                val isForeignViewer = rVid > 0L && myVid > 0L && rVid != myVid
                if (isForeignOwner || isForeignViewer || isSaved == 0) {
                    rentalSlot = slotIdx
                    if (isForeignOwner) {
                        rentalVid = oVid
                        if (oTid > 0L) rentalTid = oTid
                    } else if (isForeignViewer) {
                        rentalVid = rVid
                        if (rentalTid <= 0L) rentalTid = if (oTid > 0L) oTid else pid
                    } else if (oTid > 0L && rentalTid <= 0L) {
                        rentalTid = oTid
                    }
                    val cidR = JsonCodec.asInt(rowItem["card_id"], 0)
                    if (cidR > 0) rentalCardId = cidR
                    val sadList = JsonCodec.asList(rowItem["win_saddle_id_array"])
                    if (sadList != null) {
                        rentalSaddles = sadList.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { v -> v > 0 } }.distinct().sorted()
                    }
                    val fsig = extractFactorSig(rowItem)
                    if (fsig.isNotEmpty()) rentalFactors = fsig
                    break
                }
            }
        }

        val finCommon = JsonCodec.asMap(state["single_mode_finish_common"])
        val finTc = JsonCodec.asMap(finCommon?.get("trained_chara"))
        if (finTc != null) {
            for (item in JsonCodec.asList(finTc["succession_chara_array"]).orEmpty()) {
                val scRow = JsonCodec.asMap(item) ?: continue
                val posId = JsonCodec.asInt(scRow["position_id"], 0)
                if (posId != 10 && posId != 20) continue
                val oVid = JsonCodec.asLong(scRow["owner_viewer_id"], 0L)
                if (oVid > 0L && (myVid <= 0L || oVid != myVid)) {
                    rentalSlot = if (posId == 10) 1 else 2
                    rentalVid = oVid
                    val cidR = JsonCodec.asInt(scRow["card_id"], 0)
                    if (cidR > 0) rentalCardId = cidR
                    val sadList = JsonCodec.asList(scRow["win_saddle_id_array"])
                    if (sadList != null) {
                        rentalSaddles = sadList.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { v -> v > 0 } }.distinct().sorted()
                    }
                    val fsig = extractFactorSig(scRow)
                    if (fsig.isNotEmpty()) rentalFactors = fsig
                    break
                }
            }
        }

        var deckId = JsonCodec.asInt(prev["deck_id"], 1).coerceAtLeast(1)
        if (supportCardIds.isNotEmpty() && acct.isNotEmpty()) {
            val wantSet = supportCardIds.toSet()
            for (item in JsonCodec.asList(acct["support_card_deck_array"]) ?: emptyList()) {
                val deck = JsonCodec.asMap(item) ?: continue
                val dCards = (JsonCodec.asList(deck["support_card_id_array"]) ?: emptyList())
                    .mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }
                if (dCards.size == supportCardIds.size && dCards.toSet() == wantSet) {
                    val did = JsonCodec.asInt(deck["deck_id"], 0)
                    if (did > 0) {
                        deckId = did
                        break
                    }
                }
            }
        }

        val parentStyle = JsonCodec.asInt(parentOptions?.get("parent_running_style"), 0)
        val charaStyle = JsonCodec.asInt(chara["race_running_style"], 0)
        val runningStyle = when {
            parentStyle > 0 -> parentStyle
            charaStyle > 0 -> charaStyle
            else -> JsonCodec.asInt(prev["running_style"], 0)
        }

        loopBlueprint = linkedMapOf(
            "card_id" to cardId,
            "scenario_id" to JsonCodec.asInt(chara["scenario_id"], scenarioId).let { if (it > 0) it else 5 },
            "support_card_ids" to supportCardIds,
            "friend_card_id" to friendCardId,
            "friend_viewer_id" to friendViewerId,
            "friend_lb" to friendLb,
            "parent_id_1" to p1,
            "parent_id_2" to p2,
            "rental_viewer_id" to rentalVid,
            "rental_trained_chara_id" to rentalTid,
            "rental_slot" to rentalSlot,
            "rental_card_id" to rentalCardId,
            "rental_saddles" to rentalSaddles,
            "rental_factors" to rentalFactors,
            "rental_is_circle_member" to rentalIsCircle,
            "rental_is_event_rental" to rentalIsEvent,
            "deck_id" to deckId,
            "running_style" to runningStyle,
        )
    }

    private fun resetPerCareerState() {
        _terminalSkillsBought = false
        _careerFailedThisRun = false
        terminalEvoSig = null
        pendingDrainedStories.clear()
        pendingSettledRaces.clear()
        lastCommand = null
        rejectedPrograms.clear()
        rejectedCommands.clear()
        rejectedSquares.clear()
        rejectedSquareBoard = null
        pendingSquareAttempt = null
        commandAttempts.clear()
        prevEndpointWasMasterSquare = false
        masterSquareStreak = 0
        lastTrainingFailed = false
        rejectedSkills.clear()
        rejectedWisdom = false
        rejectedTurn = 0
        lineageAttemptKey = null
        resumePending = true
        lock.withLock {
            _finalTurnPayload = null
        }
    }

    private fun isCareerSettled(state: Map<String, Any?>): Boolean {
        if (JsonCodec.asMap(state["single_mode_finish_common"]) != null) return true
        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        val careerSt = JsonCodec.asInt(chara["state"], 0)
        val turn = JsonCodec.asInt(chara["turn"], 0)
        return careerSt == 4 || turn > UmaDumpExport.FINAL_CAREER_TURN
    }

    private fun maybeHandleTerminalState(
        state: LinkedHashMap<String, Any?>,
        brain: BrainClient,
    ): String {
        if (isCmActive() || scenarioId != 5 || modelMode !in setOf("scoremaxxer", "parent_farmer")) {
            return "delegate"
        }
        val activeSkillOpts = lock.withLock { skillOptions }
        if (activeSkillOpts == null && !isLoopEnabled()) {
            return "delegate"
        }
        if (!JsonCodec.asList(state["unchecked_event_array"]).isNullOrEmpty()) {
            return "delegate"
        }

        val chara = JsonCodec.asMap(state["chara_info"]) ?: emptyMap()
        val turn = JsonCodec.asInt(chara["turn"], 0)
        val ps = JsonCodec.asInt(chara["playing_state"], 0)
        val careerSt = JsonCodec.asInt(chara["state"], 0)

        if (isCareerSettled(state)) {
            closeBrainCareer(brain)
            return "career_done"
        }

        if (careerSt == 1 || careerSt == 2) {
            _careerFailedThisRun = true
        }

        val resumeFsRaw = JsonCodec.asMap(state["resume_factor_select"])
        val resumeFsAsFactorCommon = resumeFsRaw?.takeIf {
            JsonCodec.asList(it["factor_select_info_array"]) != null ||
                JsonCodec.asInt(it["select_lottery_id"], 0) > 0 ||
                ps == 11 ||
                ps == 20
        }
        val factorCommon = JsonCodec.asMap(state["single_mode_factor_select_common"])
            ?: JsonCodec.asMap(state["single_mode_factor_lottery_common"])
            ?: resumeFsAsFactorCommon
        if (factorCommon != null || ps == 20) {
            if (modelMode == "scoremaxxer" || isLoopEnabled()) {
                val entries = JsonCodec.asList(factorCommon?.get("factor_select_info_array")) ?: emptyList()
                var lotteryId = JsonCodec.asInt(factorCommon?.get("select_lottery_id"), 0)
                if (lotteryId <= 0) {
                    lotteryId = entries.mapNotNull { JsonCodec.asMap(it) }
                        .map { JsonCodec.asInt(it["lottery_id"], 0) }
                        .firstOrNull { it > 0 } ?: 1
                }
                executeRpcStep(
                    linkedMapOf(
                        "endpoint" to scenarioEp("finish"),
                        "payload" to linkedMapOf(
                            "current_turn" to maxOf(1, turn),
                            "factor_lottery_id" to lotteryId,
                            "career_failed" to _careerFailedThisRun,
                        ),
                    ),
                    state,
                )
                closeBrainCareer(brain)
                return "career_done"
            }
            closeBrainCareer(brain)
            return "career_done"
        }

        if (ps in setOf(2, 3, 4, 12, 13, 14, 15)) return "delegate"

        val careerFailed = careerSt == 1 || careerSt == 2
        val atFactorSelect = ps == 11
        val atTerminal = careerFailed || atFactorSelect || (ps == 5 && turn >= UmaDumpExport.FINAL_CAREER_TURN) || careerSt == 3
        if (!atTerminal) return "delegate"

        val opts = activeSkillOpts ?: buildTerminalSkillOptions(null)
        val purchaseMode = (opts["purchase_mode"] ?: "auto").toString().trim().lowercase()

        if (careerFailed) {
            val settleFailed = isLoopEnabled() || (modelMode == "scoremaxxer" && purchaseMode != "manual")
            if (!settleFailed) {
                closeBrainCareer(brain)
                lock.withLock {
                    _finished = true
                    _status = "finished"
                    _error = null
                    loopPhase = ""
                    _result = linkedMapOf(
                        "reason" to "career_failed",
                        "turn" to turn,
                        "runs_completed" to loopRunsCompleted,
                    )
                    lastAction = "FINISHED: career failed on turn $turn"
                }
                recordHistory(turn, "Finish", "Career failed", "Turn $turn")
                return "stop_loop_done"
            }
            executeRpcStep(
                linkedMapOf(
                    "endpoint" to scenarioEp("factor_select"),
                    "payload" to linkedMapOf(
                        "skill_id_array" to null,
                        "current_turn" to maxOf(1, turn),
                        "career_failed" to true,
                    ),
                ),
                state,
            )
            return "continue"
        }

        if (!atFactorSelect) {
            if (purchaseMode == "manual") {
                closeBrainCareer(brain)
                lock.withLock {
                    _finished = true
                    _status = "finished"
                    _error = null
                    loopPhase = ""
                    _result = linkedMapOf(
                        "reason" to "manual_skills_ready",
                        "turn" to turn,
                        "runs_completed" to loopRunsCompleted,
                    )
                    lastAction = "FINISHED: manual skill purchase (buy in-game)"
                }
                recordHistory(turn, "Finish", "Paused for manual skill purchase", "Buy skills in-game")
                return "stop_loop_done"
            }

            if (!_terminalSkillsBought) {
                @Suppress("UNCHECKED_CAST")
                val filterMasks = opts["filter_masks"] as? List<Int>
                @Suppress("UNCHECKED_CAST")
                val skillWhitelist = opts["skill_whitelist"] as? List<Int>
                val skillPriorities = JsonCodec.asMap(opts["skill_priorities"])
                @Suppress("UNCHECKED_CAST")
                val skillBlacklist = opts["skill_blacklist"] as? List<Int>
                val fallbackScoremax = JsonCodec.asBool(opts["fallback_scoremax"], true)
                val bundle = terminalSkillBundle(
                    chara,
                    purchaseMode = purchaseMode,
                    filterMasks = filterMasks,
                    skillWhitelist = skillWhitelist,
                    skillPriorities = skillPriorities,
                    skillBlacklist = skillBlacklist,
                    fallbackScoremax = fallbackScoremax,
                    rejectedSkills = rejectedSkills,
                )
                if (bundle.isNotEmpty()) {
                    for (chunk in bundle.chunked(64)) {
                        executeRpcStep(
                            linkedMapOf(
                                "endpoint" to scenarioEp("gain_skills"),
                                "payload" to linkedMapOf(
                                    "gain_skill_info_array" to chunk,
                                    "current_turn" to maxOf(1, turn),
                                ),
                            ),
                            state,
                        )
                    }
                    _terminalSkillsBought = true
                    return "continue"
                }
                _terminalSkillsBought = true
            }
        }

        if (modelMode == "scoremaxxer" || isLoopEnabled()) {
            val freshChara = JsonCodec.asMap(state["chara_info"]) ?: chara
            val resumeFs = JsonCodec.asMap(state["resume_factor_select"])
            var evoCands: List<Int> = if (resumeFs != null && JsonCodec.asList(resumeFs["skill_id_array"]) != null) {
                (JsonCodec.asList(resumeFs["skill_id_array"]) ?: emptyList())
                    .mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { id -> id > 0 } }
            } else {
                activeCatalog()?.resolveTerminalEvolutions(freshChara) ?: emptyList()
            }
            val fsSig = listOf<Any>(maxOf(1, turn), JsonCodec.asInt(freshChara["skill_point"], 0), evoCands)
            if (evoCands.isNotEmpty() && terminalEvoSig == fsSig) {
                evoCands = emptyList()
            }
            terminalEvoSig = fsSig
            executeRpcStep(
                linkedMapOf(
                    "endpoint" to scenarioEp("factor_select"),
                    "payload" to linkedMapOf(
                        "skill_id_array" to evoCands.ifEmpty { null },
                        "current_turn" to maxOf(1, turn),
                    ),
                ),
                state,
            )
            return "continue"
        }

        closeBrainCareer(brain)
        return "career_done"
    }

    private fun waitInterruptibleLoopPause(waitMs: Long) {
        if (waitMs <= 0L) return
        restWakeLock.withLock {
            if (!stopRequested.get()) {
                try {
                    restWakeCond.await(waitMs, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                }
            }
        }
    }

    private fun waitLoopRest(nextRun: Int): Boolean {
        val cfg = lock.withLock { LinkedHashMap(loopConfig) }
        val loSec = maxOf(0.0, JsonCodec.asDouble(cfg["rest_min_minutes"], 1.0) * 60.0)
        val hiSec = maxOf(loSec, JsonCodec.asDouble(cfg["rest_max_minutes"], 3.0) * 60.0)
        val waitSec = if (fastSleep) {
            0.0
        } else if (hiSec > loSec) {
            loSec + (hiSec - loSec) * Random.nextDouble()
        } else {
            loSec
        }
        if (waitSec <= 0.0) {
            checkStop()
            return isLoopEnabled()
        }
        val endNano = System.nanoTime() + (waitSec * 1_000_000_000.0).roundToLong()
        val doneNow = lock.withLock {
            loopPhase = "resting"
            _status = "resting"
            loopRestTotalSec = waitSec
            loopRestUntilNano = endNano
            lastAction = "Resting ${formatCountdown(waitSec)} before run $nextRun"
            loopRunsCompleted
        }
        recordHistory(
            lock.withLock { telemetryTurn },
            "Rest",
            "Resting ${formatCountdown(waitSec)} before run $nextRun",
            "Runs done: $doneNow",
        )
        try {
            while (true) {
                checkStop()
                if (!isLoopEnabled()) return false
                val remSec = (endNano - System.nanoTime()) / 1_000_000_000.0
                if (remSec <= 0.0) return true
                lock.withLock {
                    lastAction = "Resting ${formatCountdown(remSec)} before run $nextRun"
                }
                val chunkMs = minOf(250L, maxOf(10L, (remSec * 1000.0).roundToLong()))
                waitInterruptibleLoopPause(chunkMs)
            }
        } finally {
            lock.withLock {
                loopRestTotalSec = 0.0
                loopRestUntilNano = 0L
            }
        }
    }

    private fun waitForTpRegen(waitSec: Double, currentTp: Int, needTp: Int = 30): Boolean {
        if (fastSleep || waitSec <= 0.0) {
            checkStop()
            return isLoopEnabled()
        }
        val endNano = System.nanoTime() + (waitSec * 1_000_000_000.0).roundToLong()
        lock.withLock {
            loopPhase = "waiting_tp"
            _status = "resting"
            loopRestTotalSec = waitSec
            loopRestUntilNano = endNano
            lastAction = "Waiting for TP ($currentTp/$needTp · ${formatCountdown(waitSec)})"
        }
        recordHistory(
            lock.withLock { telemetryTurn },
            "TP",
            "Waiting ${formatCountdown(waitSec)} for TP ($currentTp/$needTp)",
            "Auto-loop",
        )
        try {
            while (true) {
                checkStop()
                if (!isLoopEnabled()) return false
                val remSec = (endNano - System.nanoTime()) / 1_000_000_000.0
                if (remSec <= 0.0) return true
                lock.withLock {
                    lastAction = "Waiting for TP ($currentTp/$needTp · ${formatCountdown(remSec)})"
                }
                val chunkMs = minOf(500L, maxOf(10L, (remSec * 1000.0).roundToLong()))
                waitInterruptibleLoopPause(chunkMs)
            }
        } finally {
            lock.withLock {
                loopRestTotalSec = 0.0
                loopRestUntilNano = 0L
            }
        }
    }

    private data class FriendCandidate(
        val viewerId: Long,
        val supportCardId: Int,
        val limitBreakCount: Int,
        val exp: Int,
        val friendState: Int,
    )

    private fun extractFriendCandidates(data: Map<String, Any?>): Pair<List<FriendCandidate>, List<Long>> {
        val friendData = JsonCodec.asMap(data["friend_support_card_data"]) ?: data
        val summaries = JsonCodec.asList(friendData["summary_user_info_array"]) ?: emptyList()
        val cards = JsonCodec.asList(friendData["support_card_data_array"]) ?: emptyList()
        val byKey = LinkedHashMap<Pair<Long, Int>, Map<String, Any?>>()
        for (item in cards) {
            val row = JsonCodec.asMap(item) ?: continue
            val vid = JsonCodec.asLong(row["viewer_id"], 0L)
            val scid = JsonCodec.asInt(row["support_card_id"], 0)
            if (vid > 0L && scid > 0) byKey[vid to scid] = row
        }
        val friendStateByVid = HashMap<Long, Int>()
        for (item in summaries) {
            val info = JsonCodec.asMap(item) ?: continue
            val vid = JsonCodec.asLong(info["viewer_id"], 0L)
            if (vid > 0L) friendStateByVid[vid] = JsonCodec.asInt(info["friend_state"], 0)
        }
        val out = mutableListOf<FriendCandidate>()
        val vids = mutableListOf<Long>()
        val seen = HashSet<Pair<Long, Int>>()
        for (item in summaries) {
            val info = JsonCodec.asMap(item) ?: continue
            val vid = JsonCodec.asLong(info["viewer_id"], 0L)
            val userCard = JsonCodec.asMap(info["user_support_card"])
            val scid = JsonCodec.asInt(info["support_card_id"], 0)
                .takeIf { it > 0 } ?: JsonCodec.asInt(userCard?.get("support_card_id"), 0)
            if (vid <= 0L || scid <= 0 || !seen.add(vid to scid)) continue
            vids.add(vid)
            val cardRow = byKey[vid to scid] ?: userCard ?: emptyMap()
            out.add(
                FriendCandidate(
                    viewerId = vid,
                    supportCardId = scid,
                    limitBreakCount = JsonCodec.asInt(cardRow["limit_break_count"], 0),
                    exp = JsonCodec.asInt(cardRow["exp"], 0),
                    friendState = JsonCodec.asInt(info["friend_state"], 0),
                )
            )
        }
        for ((key, cardRow) in byKey) {
            if (!seen.add(key)) continue
            vids.add(key.first)
            out.add(
                FriendCandidate(
                    viewerId = key.first,
                    supportCardId = key.second,
                    limitBreakCount = JsonCodec.asInt(cardRow["limit_break_count"], 0),
                    exp = JsonCodec.asInt(cardRow["exp"], 0),
                    friendState = friendStateByVid[key.first] ?: 0,
                )
            )
        }
        return out to vids
    }

    private fun selectLoopFriend(
        blueprint: Map<String, Any?>,
        preData: Map<String, Any?>,
    ): Pair<Long, Int> {
        val wantScid = JsonCodec.asInt(blueprint["friend_card_id"], 0)
        val wantVid = JsonCodec.asLong(blueprint["friend_viewer_id"], 0L)
        val wantLb = JsonCodec.asInt(blueprint["friend_lb"], 0)
        if (wantScid <= 0) return 0L to 0

        fun pick(cands: List<FriendCandidate>): Pair<Long, Int>? {
            if (wantVid > 0L) {
                for (row in cands) {
                    if (row.viewerId == wantVid && row.supportCardId == wantScid) {
                        return wantVid to wantScid
                    }
                }
            }
            val matching = cands.filter { it.supportCardId == wantScid }
            if (matching.isEmpty()) return null
            val qualified = matching.filter { it.limitBreakCount >= wantLb }.ifEmpty { matching }
            val best = qualified.sortedWith(
                compareByDescending<FriendCandidate> { if (it.friendState > 0) 1 else 0 }
                    .thenByDescending { it.limitBreakCount }
                    .thenByDescending { it.exp }
            ).first()
            return best.viewerId to best.supportCardId
        }

        val (cands, seenVids) = extractFriendCandidates(preData)
        pick(cands)?.let { return it }

        val c = client
        if (c != null) {
            val exclude = seenVids.distinct().toMutableList()
            for (page in 0 until 5) {
                checkStop()
                sleepEndpointPacing("pre_single_mode/index", allowDistraction = false)
                checkStop()
                lock.withLock { apiCalls += 1 }
                val res = c.preSingleModeReloadFriends(exclude)
                val (nextCands, nextVids) = extractFriendCandidates(unwrapEnvelope(res))
                pick(nextCands)?.let { return it }
                for (vid in nextVids) {
                    if (vid !in exclude) exclude.add(vid)
                }
            }
        }
        return 0L to 0
    }

    private fun liveTpInfo(tpInfo: Map<String, Any?>, serverNowSec: Double): LinkedHashMap<String, Any?> {
        var cur = JsonCodec.asInt(tpInfo["current_tp"], 0)
        val mx = JsonCodec.asInt(tpInfo["max_tp"], 100)
        val rec = JsonCodec.asLong(tpInfo["max_recovery_time"], 0L)
        if (cur < mx && rec > 0L && serverNowSec > 0.0) {
            val rem = rec - serverNowSec.toLong()
            if (rem <= 0L) {
                cur = mx
            } else {
                val missing = minOf(mx.toLong(), (rem + 599L) / 600L).toInt()
                val calc = mx - missing
                if (calc > cur) cur = calc
            }
        }
        return linkedMapOf(
            "current_tp" to cur,
            "max_tp" to mx,
            "max_recovery_time" to rec,
        )
    }

    private fun computeSuccessionRankPoint(
        cardId: Int,
        acct: Map<String, Any?>,
        p1: Long,
        p2: Long,
        preData: Map<String, Any?>? = null,
        rentalVid: Long = 0L,
        rentalTid: Long = 0L,
    ): Int {
        val ownByTid = HashMap<Long, Map<String, Any?>>()
        val vets = JsonCodec.asList(acct["trained_chara_array"] ?: acct["trained_chara"]) ?: emptyList()
        for (item in vets) {
            val row = JsonCodec.asMap(item) ?: continue
            val tid = JsonCodec.asLong(row["trained_chara_id"], 0L)
            if (tid > 0L) ownByTid[tid] = row
        }
        val rentalByKey = HashMap<Pair<Long, Long>, Map<String, Any?>>()
        val rentalByTid = HashMap<Long, Map<String, Any?>>()
        if (preData != null) {
            for (sectionKey in listOf("succession_trained_chara_data", "event_succession_trained_chara_data")) {
                val section = JsonCodec.asMap(preData[sectionKey]) ?: continue
                for (listKey in listOf("succession_trained_chara_array", "trained_chara_array", "trained_chara")) {
                    val rows = JsonCodec.asList(section[listKey]) ?: continue
                    for (item in rows) {
                        val row = JsonCodec.asMap(item) ?: continue
                        val vet = JsonCodec.asMap(row["trained_chara"]) ?: row
                        val tid = JsonCodec.asLong(vet["trained_chara_id"], 0L)
                        val vid = JsonCodec.asLong(vet["viewer_id"] ?: row["viewer_id"], 0L)
                        if (tid <= 0L) continue
                        if (vid > 0L) rentalByKey[vid to tid] = vet
                        rentalByTid.putIfAbsent(tid, vet)
                    }
                }
            }
        }
        fun resolve(pid: Long): Map<String, Any?>? {
            if (pid <= 0L) return null
            ownByTid[pid]?.let { return it }
            if (rentalVid > 0L) {
                rentalByKey[rentalVid to pid]?.let { return it }
            }
            return rentalByTid[pid]
        }
        var p1Row = resolve(p1)
        var p2Row = resolve(p2)
        if (p1Row == null && rentalTid > 0L) {
            p1Row = (if (rentalVid > 0L) rentalByKey[rentalVid to rentalTid] else null) ?: resolve(rentalTid)
        } else if (p2Row == null && rentalTid > 0L) {
            p2Row = (if (rentalVid > 0L) rentalByKey[rentalVid to rentalTid] else null) ?: resolve(rentalTid)
        }
        return activeCatalog()?.calcSuccessionRankPoint(cardId, p1Row, p2Row) ?: 0
    }

    private data class RentalCandidate(
        val viewerId: Long,
        val trainedCharaId: Long,
        val vet: Map<String, Any?>,
        val isEvent: Boolean,
        val summary: Map<String, Any?>?,
    )

    private fun extractRentalCandidates(preData: Map<String, Any?>?): List<RentalCandidate> {
        val out = mutableListOf<RentalCandidate>()
        if (preData == null) return out
        for ((sectionKey, isEvent) in listOf(
            "succession_trained_chara_data" to false,
            "event_succession_trained_chara_data" to true,
        )) {
            val section = JsonCodec.asMap(preData[sectionKey]) ?: continue
            val summaries = HashMap<Long, Map<String, Any?>>()
            for (item in JsonCodec.asList(section["summary_user_info_array"]).orEmpty()) {
                val sRow = JsonCodec.asMap(item) ?: continue
                val svid = JsonCodec.asLong(sRow["viewer_id"], 0L)
                if (svid > 0L) summaries[svid] = sRow
            }
            for (listKey in listOf("succession_trained_chara_array", "trained_chara_array", "trained_chara")) {
                val rows = JsonCodec.asList(section[listKey]) ?: continue
                for (item in rows) {
                    val row = JsonCodec.asMap(item) ?: continue
                    val vet = JsonCodec.asMap(row["trained_chara"]) ?: row
                    val tid = JsonCodec.asLong(vet["trained_chara_id"], 0L)
                    val vid = JsonCodec.asLong(vet["viewer_id"] ?: row["viewer_id"], 0L)
                    if (tid > 0L && vid > 0L) {
                        out.add(RentalCandidate(vid, tid, vet, isEvent, summaries[vid]))
                    }
                }
            }
        }
        return out
    }

    private fun isCircleMemberViewer(viewerId: Long, acct: Map<String, Any?>, summary: Map<String, Any?>?): Boolean {
        if (viewerId <= 0L) return false
        val circleData = JsonCodec.asMap(acct["circle_data"])
        var myCircleId = 0L
        if (circleData != null) {
            myCircleId = JsonCodec.asLong(JsonCodec.asMap(circleData["circle_info"])?.get("circle_id"), 0L)
            for (item in JsonCodec.asList(circleData["circle_user_array"]).orEmpty()) {
                val cu = JsonCodec.asMap(item) ?: continue
                if (JsonCodec.asLong(cu["viewer_id"], 0L) == viewerId) return true
            }
        }
        if (myCircleId > 0L && summary != null) {
            val sc = JsonCodec.asMap(summary["circle_info"])
            if (JsonCodec.asLong(sc?.get("circle_id"), 0L) == myCircleId) return true
        }
        return false
    }

    private fun maxDailyRentals(acct: Map<String, Any?>, preData: Map<String, Any?>): Int {
        var best = 0
        for (src in listOf(preData, acct)) {
            val cdef = JsonCodec.asMap(src["common_define"])
            if (cdef != null) {
                for (k in listOf("new_single_mode_trained_chara_rental_max_num", "single_mode_trained_chara_rental_max_num")) {
                    val v = JsonCodec.asInt(cdef[k], 0)
                    if (v > best) best = v
                }
            }
            for (k in listOf("single_mode_trained_chara_rental_max_num", "single_mode_rental_succession_max_num")) {
                val v = JsonCodec.asInt(src[k], 0)
                if (v > best) best = v
            }
        }
        return if (best > 0) best else 5
    }

    private fun startNextLoopCareer(previousCharaId: Long = 0L): Pair<LinkedHashMap<String, Any?>?, String?> {
        val nextRun = lock.withLock { loopRunIndex + 1 }
        val blueprint = loopBlueprint?.let { LinkedHashMap(it) }
        val cardId = JsonCodec.asInt(blueprint?.get("card_id"), 0)
        if (blueprint == null || cardId <= 0) {
            return null to "Loop stopped: missing career launch setup"
        }
        @Suppress("UNCHECKED_CAST")
        val supportCardIds = (blueprint["support_card_ids"] as? List<Int>) ?: emptyList()
        if (supportCardIds.size != 5) {
            return null to "Loop stopped: incomplete support card deck"
        }
        if (JsonCodec.asInt(blueprint["friend_card_id"], 0) <= 0) {
            return null to "Loop stopped: missing friend support card"
        }
        val p1 = JsonCodec.asLong(blueprint["parent_id_1"], 0L)
        val p2 = JsonCodec.asLong(blueprint["parent_id_2"], 0L)
        val hasRentalHint = JsonCodec.asLong(blueprint["rental_viewer_id"], 0L) > 0L ||
            JsonCodec.asLong(blueprint["rental_trained_chara_id"], 0L) > 0L ||
            JsonCodec.asInt(blueprint["rental_slot"], 0) in 1..2
        if ((p1 <= 0L && p2 <= 0L) || ((p1 <= 0L || p2 <= 0L) && !hasRentalHint)) {
            return null to "Loop stopped: missing succession parents"
        }
        val c = client ?: return null to "Loop stopped: client not initialized"

        lock.withLock {
            loopPhase = "starting"
            _status = "running"
            lastAction = "Preparing run $nextRun..."
        }

        while (true) {
            checkStop()
            val doneCount = lock.withLock { loopRunsCompleted }
            if (!isLoopEnabled()) {
                return null to "Loop ended after $doneCount run(s)"
            }

            checkStop()
            lock.withLock { apiCalls += 1 }
            val acctRes = c.refreshAccount()
            val acct = unwrapEnvelope(acctRes)
            if (acct.isNotEmpty()) {
                syncAlarmClockInventory(acct)
                lock.withLock {
                    _latestAccountData = LinkedHashMap(acct)
                    _latestAccountDataVersion += 1
                }
            }

            val activeLight = JsonCodec.asMap(acct["single_mode_chara_light"] ?: acct["single_mode_chara"])
            if (activeLight != null && JsonCodec.asLong(activeLight["single_mode_chara_id"], 0L) > 0L) {
                val activeCid = JsonCodec.asLong(activeLight["single_mode_chara_id"], 0L)
                if (previousCharaId > 0L && activeCid == previousCharaId) {
                    return null to "Loop paused: previous career is still active on server"
                }
                val loaded = loadCareer(activeLight)
                resetPerCareerState()
                lock.withLock {
                    loopRunIndex = nextRun
                    loopPhase = "running"
                }
                updateTelemetry(loaded)
                captureLoopBlueprint(loaded, acct)
                recordHistory(
                    JsonCodec.asInt(JsonCodec.asMap(loaded["chara_info"])?.get("turn"), 1),
                    "Loop",
                    "Resumed run $nextRun",
                    "Completed: $doneCount",
                )
                return loaded to null
            }

            sleepEndpointPacing("pre_single_mode/index", allowDistraction = false)
            checkStop()
            lock.withLock { apiCalls += 1 }
            val preData = unwrapEnvelope(c.preSingleMode())

            val tpInfoRaw: Map<String, Any?> = JsonCodec.asMap(preData["tp_info"])
                ?: JsonCodec.asMap(acct["tp_info"])
                ?: c.tpInfo.takeIf { it.isNotEmpty() }
                ?: mapOf("current_tp" to 100, "max_tp" to 100, "max_recovery_time" to 0)
            var tpInfoMap = liveTpInfo(tpInfoRaw, c.serverTimeNow())
            val useTp = 30
            var currentTp = JsonCodec.asInt(tpInfoMap["current_tp"], 0)
            val tpPolicy = lock.withLock {
                (loopConfig["tp_refill"] ?: "stop").toString().trim().lowercase()
            }

            if (currentTp < useTp) {
                if (tpPolicy in setOf("bottles", "bottles_carats")) {
                    val needed = ((useTp - currentTp) + 29) / 30
                    val itemsLive = acct["item_list"] ?: acct["user_item_array"]
                    var ownBottles = Catalog.itemCount(itemsLive, UmaClient.TOUGHNESS_30_ITEM_ID)
                    if (ownBottles <= 0) {
                        ownBottles = synchronized(c.itemMap) { c.itemMap[UmaClient.TOUGHNESS_30_ITEM_ID] ?: 0 }
                    }
                    if (ownBottles >= needed) {
                        sleepEndpointPacing("item/use_recovery_item", allowDistraction = false)
                        checkStop()
                        lock.withLock { apiCalls += 1 }
                        val recRes = c.useTpBottles(count = needed, clientOwnNum = ownBottles)
                        val recData = unwrapEnvelope(recRes)
                        JsonCodec.asMap(recData["tp_info"])?.let { tpInfoMap = LinkedHashMap(it) }
                            ?: c.tpInfo.takeIf { it.isNotEmpty() }?.let { tpInfoMap = LinkedHashMap(it) }
                        currentTp = JsonCodec.asInt(tpInfoMap["current_tp"], 0)
                        val leftBottles = maxOf(0, ownBottles - needed)
                        recordHistory(
                            lock.withLock { telemetryTurn },
                            "TP",
                            "Used Toughness 30 -> $currentTp TP",
                            "${needed}x ($leftBottles left)",
                        )
                    } else if (tpPolicy == "bottles") {
                        return null to "Loop paused: low TP ($currentTp/$useTp) and 0 Toughness 30 left"
                    }
                }

                if (currentTp < useTp && tpPolicy in setOf("bottles_carats", "carats")) {
                    val needed = ((useTp - currentTp) + 29) / 30
                    val coinInfo = JsonCodec.asMap(acct["coin_info"]) ?: c.coinInfo
                    val totalCarats = JsonCodec.asInt(coinInfo["fcoin"], 0) + JsonCodec.asInt(coinInfo["coin"], 0)
                    if (coinInfo.isNotEmpty() && totalCarats < needed * 10) {
                        return null to "Loop paused: low TP ($currentTp/$useTp) and insufficient Carats ($totalCarats)"
                    }
                    sleepEndpointPacing("user/recovery_trainer_point", allowDistraction = false)
                    checkStop()
                    lock.withLock { apiCalls += 1 }
                    val recRes = c.recoverTp(count = needed)
                    val recData = unwrapEnvelope(recRes)
                    JsonCodec.asMap(recData["tp_info"])?.let { tpInfoMap = LinkedHashMap(it) }
                        ?: c.tpInfo.takeIf { it.isNotEmpty() }?.let { tpInfoMap = LinkedHashMap(it) }
                    currentTp = JsonCodec.asInt(tpInfoMap["current_tp"], 0)
                    recordHistory(
                        lock.withLock { telemetryTurn },
                        "TP",
                        "Refilled TP with Carats -> $currentTp",
                        "${needed}x (+${needed * 30} TP)",
                    )
                    if (currentTp < useTp) {
                        return null to "Loop paused: TP still low ($currentTp/$useTp)"
                    }
                } else if (currentTp < useTp && tpPolicy == "wait") {
                    val missingTp = useTp - currentTp
                    val maxTp = JsonCodec.asInt(tpInfoMap["max_tp"], 100)
                    val maxRec = JsonCodec.asLong(tpInfoMap["max_recovery_time"], 0L)
                    val nowSrv = c.serverTimeNow()
                    val waitSec = if (maxRec > 0L && maxTp > currentTp) {
                        val timeToFull = maxOf(0.0, maxRec.toDouble() - nowSrv)
                        val fullMinusTarget = maxOf(0, maxTp - useTp)
                        maxOf(60.0, timeToFull - fullMinusTarget * 600.0)
                    } else {
                        missingTp * 600.0
                    }
                    if (!waitForTpRegen(waitSec, currentTp, useTp)) {
                        return null to "Loop ended after $doneCount run(s)"
                    }
                    refreshCatalogBetweenLoopRuns()
                    continue
                } else if (currentTp < useTp) {
                    return null to "Loop paused: low TP ($currentTp/$useTp)"
                }
            }

            val (friendVid, friendScid) = selectLoopFriend(blueprint, preData)
            if (friendVid <= 0L || friendScid <= 0) {
                return null to "Loop paused: friend support card ${blueprint["friend_card_id"]} not available"
            }

            var rentalVid = JsonCodec.asLong(blueprint["rental_viewer_id"], 0L)
            var rentalTid = JsonCodec.asLong(blueprint["rental_trained_chara_id"], 0L)
            val rentalSlot = JsonCodec.asInt(blueprint["rental_slot"], 0)
            val rentalCardId = JsonCodec.asInt(blueprint["rental_card_id"], 0)
            @Suppress("UNCHECKED_CAST")
            val rentalSaddles = (blueprint["rental_saddles"] as? List<Int>) ?: emptyList()
            @Suppress("UNCHECKED_CAST")
            val rentalFactors = (blueprint["rental_factors"] as? List<Int>) ?: emptyList()
            var rentalIsCircle = JsonCodec.asBool(blueprint["rental_is_circle_member"], false)
            var rentalIsEvent = JsonCodec.asBool(blueprint["rental_is_event_rental"], false)
            var startP1 = p1
            var startP2 = p2
            var usedRentals = 0
            val maxRentals = maxDailyRentals(acct, preData)
            val myVid = JsonCodec.asLong(JsonCodec.asMap(acct["user_info"])?.get("viewer_id"), 0L)
            val rawVets = JsonCodec.asList(acct["trained_chara_array"] ?: acct["trained_chara"])
            var needRental = p1 <= 0L || p2 <= 0L
            val ownIds = HashSet<Long>()
            if (!rawVets.isNullOrEmpty()) {
                for (item in rawVets) {
                    val m = JsonCodec.asMap(item) ?: continue
                    val tidR = JsonCodec.asLong(m["trained_chara_id"], 0L)
                    if (tidR <= 0L) continue
                    if (JsonCodec.asInt(m["is_saved"], 1) == 0) continue
                    val oVid = JsonCodec.asLong(m["owner_viewer_id"], 0L)
                    if (oVid > 0L && (myVid <= 0L || oVid != myVid)) continue
                    val rVid = JsonCodec.asLong(m["viewer_id"], 0L)
                    if (rVid > 0L && myVid > 0L && rVid != myVid) continue
                    ownIds.add(tidR)
                }
                if (p1 in ownIds && p2 in ownIds) {
                    rentalVid = 0L
                    rentalTid = 0L
                    rentalIsCircle = false
                    rentalIsEvent = false
                    needRental = false
                } else {
                    needRental = true
                }
            }
            if (needRental) {
                usedRentals = if (preData["single_mode_rental_succession_num"] != null) {
                    JsonCodec.asInt(preData["single_mode_rental_succession_num"], 0)
                } else {
                    JsonCodec.asInt(acct["single_mode_rental_succession_num"], 0)
                }
                if (usedRentals >= maxRentals) {
                    return null to "Loop paused: daily friend parent borrows exhausted ($usedRentals/$maxRentals)"
                }
                var borrowedPid = 0L
                if (ownIds.isNotEmpty()) {
                    if (p1 in ownIds && p2 !in ownIds) {
                        startP1 = p1
                        startP2 = 0L
                        borrowedPid = p2
                    } else if (p2 in ownIds && p1 !in ownIds) {
                        startP1 = 0L
                        startP2 = p2
                        borrowedPid = p1
                    } else {
                        return null to "Loop paused: own succession parent is no longer in your roster"
                    }
                } else if (p1 <= 0L && p2 > 0L) {
                    startP1 = 0L
                    startP2 = p2
                } else if (p2 <= 0L && p1 > 0L) {
                    startP1 = p1
                    startP2 = 0L
                } else if (rentalSlot == 1) {
                    startP1 = 0L
                    startP2 = p2
                    borrowedPid = p1
                } else if (rentalSlot == 2) {
                    startP1 = p1
                    startP2 = 0L
                    borrowedPid = p2
                }

                val hasRentalCatalog = JsonCodec.asMap(preData["succession_trained_chara_data"]) != null ||
                    JsonCodec.asMap(preData["event_succession_trained_chara_data"]) != null
                val candidates = extractRentalCandidates(preData)
                var matchedCand: RentalCandidate? = null
                if (candidates.isNotEmpty() || hasRentalCatalog) {
                    if (rentalVid > 0L && rentalTid > 0L) {
                        matchedCand = candidates.firstOrNull { it.viewerId == rentalVid && it.trainedCharaId == rentalTid }
                    } else if (rentalVid > 0L) {
                        var byVid = candidates.filter { it.viewerId == rentalVid }
                        if (rentalCardId > 0) {
                            byVid = byVid.filter { JsonCodec.asInt(it.vet["card_id"], 0) == rentalCardId }
                        }
                        if (rentalFactors.isNotEmpty() && byVid.isNotEmpty()) {
                            fun candFactors(vetObj: Map<String, Any?>): List<Int> {
                                val fromInfo = JsonCodec.asList(vetObj["factor_info_array"]).orEmpty()
                                    .mapNotNull { JsonCodec.asMap(it)?.get("factor_id")?.let { v -> JsonCodec.asInt(v, 0) }?.takeIf { v -> v > 0 } }
                                if (fromInfo.isNotEmpty()) return fromInfo.sorted()
                                return JsonCodec.asList(vetObj["factor_id_array"]).orEmpty()
                                    .mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { v -> v > 0 } }
                                    .sorted()
                            }
                            val byFac = byVid.filter { candFactors(it.vet) == rentalFactors }
                            byVid = if (byFac.isNotEmpty()) {
                                byFac
                            } else if (byVid.any { candFactors(it.vet).isNotEmpty() }) {
                                emptyList()
                            } else {
                                byVid
                            }
                        }
                        matchedCand = when {
                            byVid.size == 1 -> byVid[0]
                            byVid.size > 1 -> byVid.maxByOrNull { cand ->
                                var sc = 0
                                if (rentalSaddles.isNotEmpty()) {
                                    val sList = JsonCodec.asList(cand.vet["win_saddle_id_array"])
                                        ?.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { v -> v > 0 } }
                                        ?.distinct()?.sorted()
                                    if (sList == rentalSaddles) sc += 10
                                }
                                sc
                            }
                            else -> null
                        }
                    } else if (rentalTid > 0L || borrowedPid > 0L) {
                        val targetTid = if (rentalTid > 0L) rentalTid else borrowedPid
                        var byTid = candidates.filter { it.trainedCharaId == targetTid }
                        if (rentalCardId > 0) {
                            byTid = byTid.filter { JsonCodec.asInt(it.vet["card_id"], 0) == rentalCardId }
                        }
                        if (byTid.size == 1) {
                            matchedCand = byTid[0]
                        }
                    }
                    if (matchedCand == null) {
                        return null to "Loop paused: borrowed friend parent is no longer available"
                    }
                    rentalVid = matchedCand.viewerId
                    rentalTid = matchedCand.trainedCharaId
                    rentalIsEvent = matchedCand.isEvent
                    rentalIsCircle = isCircleMemberViewer(rentalVid, acct, matchedCand.summary) || rentalIsCircle
                    loopBlueprint?.let { bp ->
                        bp["rental_viewer_id"] = rentalVid
                        bp["rental_trained_chara_id"] = rentalTid
                        bp["rental_is_circle_member"] = rentalIsCircle
                        bp["rental_is_event_rental"] = rentalIsEvent
                    }
                }
                if (rentalVid <= 0L || rentalTid <= 0L) {
                    return null to "Loop paused: borrowed friend parent cannot be auto-rented"
                }
            }

            val items = acct["item_list"] ?: acct["user_item_array"]
            var currentMoney = Catalog.itemCount(items, 59)
            if (currentMoney <= 0) {
                currentMoney = synchronized(c.itemMap) { c.itemMap[59] ?: 0 }
            }
            val succRp = computeSuccessionRankPoint(
                cardId = cardId,
                acct = acct,
                p1 = startP1,
                p2 = startP2,
                preData = preData,
                rentalVid = rentalVid,
                rentalTid = rentalTid,
            )

            var runningStyle = JsonCodec.asInt(blueprint["running_style"], 0)
            if (runningStyle <= 0) {
                val defaultStyles = JsonCodec.asList(preData["default_running_style_array"]) ?: emptyList()
                for (item in defaultStyles) {
                    val entry = JsonCodec.asMap(item) ?: continue
                    if (JsonCodec.asInt(entry["card_id"], 0) == cardId) {
                        val rsVal = JsonCodec.asInt(entry["running_style"], 0)
                        if (rsVal > 0) runningStyle = rsVal
                        break
                    }
                }
            }

            sleepEndpointPacing(scenarioEp("start"), allowDistraction = false)
            checkStop()
            tpInfoMap = liveTpInfo(tpInfoMap, c.serverTimeNow())
            currentTp = JsonCodec.asInt(tpInfoMap["current_tp"], 0)
            lock.withLock { apiCalls += 1 }
            val startRes = try {
                c.startCareer(
                    cardId = cardId,
                    supportCardIds = supportCardIds,
                    friendViewerId = friendVid,
                    friendCardId = friendScid,
                    parentId1 = startP1,
                    parentId2 = startP2,
                    scenarioId = JsonCodec.asInt(blueprint["scenario_id"], scenarioId).let { if (it > 0) it else 5 },
                    deckId = JsonCodec.asInt(blueprint["deck_id"], 1).coerceAtLeast(1),
                    useTp = useTp,
                    tpInfoOverride = tpInfoMap,
                    currentMoney = currentMoney,
                    successionRankPoint = succRp,
                    rentalViewerId = rentalVid,
                    rentalTrainedCharaId = rentalTid,
                    rentalIsCircleMember = rentalIsCircle,
                    rentalIsEventRental = rentalIsEvent,
                    runningStyle = runningStyle,
                )
            } catch (startExc: StateRecoveryException) {
                if (rentalVid > 0L && startExc.isSkillRejection()) {
                    return null to "Loop paused: borrowed friend parent could not be rented (rc=${startExc.code ?: "?"})"
                }
                throw startExc
            }

            val freshState = normalizeCareerState(unwrapEnvelope(startRes))
            resetPerCareerState()
            ensureSuccessionLineage(
                freshState,
                accountData = acct,
                preData = preData,
                rentalVid = rentalVid,
                rentalTid = rentalTid,
            )
            lock.withLock {
                loopRunIndex = nextRun
                loopPhase = "running"
                _status = "running"
                val newChara = JsonCodec.asMap(freshState["chara_info"])
                if (acct.isNotEmpty()) {
                    val updatedAcct = LinkedHashMap(acct)
                    if (rentalVid > 0L && freshState["single_mode_rental_succession_num"] == null) {
                        updatedAcct["single_mode_rental_succession_num"] = usedRentals + 1
                    }
                    val newSmCid = JsonCodec.asLong(newChara?.get("single_mode_chara_id"), 0L)
                    if (newChara != null && newSmCid > 0L) {
                        val light = linkedMapOf<String, Any?>(
                            "single_mode_chara_id" to newSmCid,
                            "card_id" to JsonCodec.asInt(newChara["card_id"], cardId),
                            "scenario_id" to JsonCodec.asInt(newChara["scenario_id"], scenarioId),
                            "turn" to JsonCodec.asInt(newChara["turn"], 1),
                            "succession_trained_chara_id_1" to (newChara["succession_trained_chara_id_1"] ?: startP1),
                            "succession_trained_chara_id_2" to (newChara["succession_trained_chara_id_2"] ?: startP2),
                        )
                        if (rentalTid > 0L) {
                            light["rental_succession_trained_chara"] = selectedRental(preData, rentalVid, rentalTid)
                                ?: mapOf("viewer_id" to rentalVid, "trained_chara_id" to rentalTid)
                        }
                        updatedAcct["single_mode_chara_light"] = light
                        updatedAcct["add_trained_chara_array"] = JsonCodec.asList(freshState["add_trained_chara_array"]).orEmpty()
                    }
                    val freshTp = JsonCodec.asMap(freshState["tp_info"])
                    if (freshTp != null) {
                        updatedAcct["tp_info"] = LinkedHashMap(freshTp)
                    } else {
                        val patchedTp = LinkedHashMap(tpInfoMap)
                        patchedTp["current_tp"] = maxOf(0, currentTp - useTp)
                        updatedAcct["tp_info"] = patchedTp
                    }
                    _latestAccountData = updatedAcct
                    _latestAccountDataVersion += 1
                }
            }
            updateTelemetry(freshState)
            captureLoopBlueprint(freshState, acct)
            recordHistory(
                JsonCodec.asInt(JsonCodec.asMap(freshState["chara_info"])?.get("turn"), 1),
                "Loop",
                "Started run $nextRun",
                "TP ${maxOf(0, currentTp - useTp)} · Runs done: $doneCount",
            )
            return freshState to null
        }
    }

    private fun workerEntry(
        umaClient: UmaClient,
        brainClient: BrainClient,
        initialState: Map<String, Any?>?,
        accountData: Map<String, Any?>?,
        maxSteps: Int,
    ) {
        this.client = umaClient
        this.brain = brainClient
        try {
            runCatalog = catalogProvider()
            umaClient.timing?.beginRun("career")
            checkStop()
            setViewerHash(umaClient)
            var state = bootstrapOrResumeState(initialState, accountData)
            ensureSuccessionLineage(state, accountData = accountData)
            captureLoopBlueprint(state, accountData)
            resumePending = true

            while (true) {
                checkStop()
                var consecutiveRecoveries = 0
                var repeatedRejectKey: Pair<String, Int?>? = null
                var repeatedRejectCount = 0
                var careerCompletedThisRun = false
                var exhaustedMaxSteps = true
                val runCharaId = JsonCodec.asLong(JsonCodec.asMap(state["chara_info"])?.get("single_mode_chara_id"), 0L)

                for (step in 0 until maxSteps) {
                    checkStop()
                    if (lock.withLock { _finished }) {
                        exhaustedMaxSteps = false
                        break
                    }
                    try {
                        drainSingleChoiceEvents(state)
                        checkStop()
                        if (completeMinigameIfActive(state)) {
                            checkStop()
                            drainSingleChoiceEvents(state)
                            checkStop()
                        }

                        when (maybeHandleTerminalState(state, brainClient)) {
                            "continue" -> {
                                consecutiveRecoveries = 0
                                repeatedRejectKey = null
                                repeatedRejectCount = 0
                                continue
                            }
                            "stop_loop_done" -> {
                                exhaustedMaxSteps = false
                                break
                            }
                            "career_done" -> {
                                careerCompletedThisRun = true
                                exhaustedMaxSteps = false
                                break
                            }
                        }

                        if (autobuySkillsEnabled() && !_terminalSkillsBought && !isCmActive() && modelMode != "parent_farmer") {
                            buyTerminalSkills(state)
                        }
                        val decision = decideRecovering(brainClient, state)
                        val op = (decision["op"] ?: "").toString()
                        val params = JsonCodec.asMap(decision["params"])
                            ?: throw BrainApiException("bad decision: params missing")

                        when (op) {
                            "rpc_step" -> executeRpcStep(params, state)
                            "race_macro", "race_resume_macro" -> {
                                prevEndpointWasMasterSquare = false
                                masterSquareStreak = 0
                                executeRaceMacro(op, params, state)
                            }
                            "venus_race_macro" -> {
                                prevEndpointWasMasterSquare = false
                                masterSquareStreak = 0
                                executeVenusRaceMacro(params, state)
                            }
                            "terminal_skills" -> {
                                if (!autobuySkillsEnabled()) throw BrainApiException("Skill purchases are disabled")
                                var skillArr: List<Any?> = JsonCodec.asList(params["gain_skill_info_array"])
                                    ?: JsonCodec.asList(params["skill_select_array"])
                                    ?: JsonCodec.asList(params["skill_Select_array"])
                                    ?: emptyList()
                                if (skillArr.isEmpty() && !isCmActive()) {
                                    skillArr = terminalSkillBundle(JsonCodec.asMap(state["chara_info"]))
                                }
                                val stepPayload = linkedMapOf<String, Any?>("gain_skill_info_array" to skillArr)
                                if (params["current_turn"] != null) {
                                    stepPayload["current_turn"] = params["current_turn"]
                                }
                                executeRpcStep(
                                    linkedMapOf("endpoint" to scenarioEp("gain_skills"), "payload" to stepPayload),
                                    state,
                                )
                            }
                            "terminal_finish" -> throw BrainApiException("Career ending is disabled")
                            else -> throw BrainApiException("Unsupported brain opcode: $op")
                        }
                        consecutiveRecoveries = 0
                        repeatedRejectKey = null
                        repeatedRejectCount = 0
                    } catch (stop: StopCareerLoop) {
                        throw stop
                    } catch (exc: BrainApiException) {
                        if (exc.statusCode == 409) {
                            closeBrainCareer(brainClient)
                            if (exc.code == "career_complete") {
                                careerCompletedThisRun = true
                                exhaustedMaxSteps = false
                                break
                            }
                        }
                        throw exc
                    } catch (exc: StateRecoveryException) {
                        val mode = exc.recovery?.takeIf { it.isNotBlank() } ?: "reconcile"
                        val code = exc.code
                        val ep = exc.endpoint.orEmpty()
                        if (mode == "abort" || code in TERMINAL_RECOVERY_CODES) {
                            throw IllegalStateException("Unrecoverable game error: ${exc.message}", exc)
                        }
                        consecutiveRecoveries += 1
                        val isTransient = exc.ambiguous || code == null || code in TRANSIENT_RECOVERY_CODES || code in RELOGIN_RECOVERY_CODES
                        if (!isTransient) {
                            val rkey = ep to code
                            if (rkey == repeatedRejectKey) {
                                repeatedRejectCount += 1
                            } else {
                                repeatedRejectKey = rkey
                                repeatedRejectCount = 1
                            }
                            if (repeatedRejectCount > 3) {
                                throw IllegalStateException("Repeated rejection (${repeatedRejectCount - 1}x): ${exc.message}", exc)
                            }
                        } else {
                            repeatedRejectKey = null
                            repeatedRejectCount = 0
                        }
                        if (consecutiveRecoveries > 6) {
                            throw IllegalStateException("6 consecutive recovery failures: ${exc.message}", exc)
                        }

                        var recoveryCode = code
                        var recoveryMode = mode
                        while (true) {
                            checkStop()
                            val retryKind = when {
                                recoveryCode == 1503 -> "day_change"
                                recoveryCode in RELOGIN_RECOVERY_CODES || recoveryMode in setOf("rebootstrap_and_reconcile", "replace_identity_and_rebootstrap") -> "session"
                                recoveryCode in setOf(205, 208, 2501, 2502) -> "cooltime"
                                else -> "dialog"
                            }
                            sleepErrorRetry(retryKind, consecutiveRecoveries - 1)
                            val needRelogin = recoveryMode in setOf("rebootstrap_and_reconcile", "replace_identity_and_rebootstrap") ||
                                recoveryCode in RELOGIN_RECOVERY_CODES ||
                                consecutiveRecoveries >= 2
                            try {
                                if (needRelogin) {
                                    lock.withLock { apiCalls += 1 }
                                    val loginRes = umaClient.login(readInfo = false)
                                    syncAlarmClockInventory(unwrapEnvelope(loginRes))
                                    setViewerHash(umaClient)
                                }
                                reloadCareerState(state, updateTelemetryFlag = false)
                                reconcileRejectedSquare(exc, state)
                                updateTelemetry(state)
                            } catch (recExc: StateRecoveryException) {
                                val recMode = recExc.recovery?.takeIf { it.isNotBlank() } ?: "reconcile"
                                if (recMode == "abort" || recExc.code in TERMINAL_RECOVERY_CODES) {
                                    throw IllegalStateException("Unrecoverable game error during recovery: ${recExc.message}", recExc)
                                }
                                if (consecutiveRecoveries >= 6) {
                                    throw IllegalStateException("6 consecutive recovery failures: ${recExc.message}", recExc)
                                }
                                recordHistory(
                                    lock.withLock { telemetryTurn },
                                    "Recovery",
                                    "Recovery retry ($consecutiveRecoveries/6): ${recExc.message}",
                                    "retry",
                                )
                                consecutiveRecoveries++
                                recoveryCode = recExc.code
                                recoveryMode = recMode
                                continue
                            }
                            break
                        }
                        val turn = JsonCodec.asInt(JsonCodec.asMap(state["chara_info"])?.get("turn"), 0)
                        recordHistory(turn, "Recovery", "State reconciled ($consecutiveRecoveries/6)", mode)
                    }
                }

                if (exhaustedMaxSteps && !lock.withLock { _finished } && !careerCompletedThisRun) {
                    throw IllegalStateException("Run hit max_steps=$maxSteps")
                }

                if (lock.withLock { _finished }) break

                if (careerCompletedThisRun) {
                    val finishedCharaId = JsonCodec.asLong(JsonCodec.asMap(state["chara_info"])?.get("single_mode_chara_id"), 0L)
                        .takeIf { it > 0L } ?: runCharaId
                    if (!isLoopEnabled()) {
                        val failedRun = _careerFailedThisRun
                        val (doneCount, turnNow) = lock.withLock {
                            loopRunsCompleted += 1
                            val reason = if (failedRun) "career_failed" else "career_complete"
                            _finished = true
                            _status = "finished"
                            _error = null
                            loopPhase = ""
                            _result = linkedMapOf(
                                "reason" to reason,
                                "turn" to telemetryTurn,
                                "runs_completed" to loopRunsCompleted,
                            )
                            lastAction = if (failedRun) {
                                "FINISHED: career failed on turn $telemetryTurn"
                            } else {
                                "FINISHED: career_complete"
                            }
                            loopRunsCompleted to telemetryTurn
                        }
                        recordHistory(
                            turnNow,
                            "Finish",
                            if (failedRun) "Career failed" else "career complete",
                            if (failedRun) "Turn $turnNow" else "career_complete",
                        )
                        break
                    }

                    if (!isCareerSettled(state)) {
                        val detail = "Loop paused: career ended without settling on server"
                        val (doneCount, turnNow) = lock.withLock {
                            _finished = true
                            _status = "finished"
                            _error = null
                            loopPhase = ""
                            _result = linkedMapOf(
                                "reason" to "loop_paused",
                                "detail" to detail,
                                "turn" to telemetryTurn,
                                "runs_completed" to loopRunsCompleted,
                            )
                            lastAction = "FINISHED: $detail"
                            loopRunsCompleted to telemetryTurn
                        }
                        recordHistory(turnNow, "Loop", detail, "Completed: $doneCount")
                        break
                    }

                    val doneCount = lock.withLock {
                        loopRunsCompleted += 1
                        loopRunsCompleted
                    }

                    val nextRunNum = lock.withLock { loopRunIndex + 1 }
                    if (!waitLoopRest(nextRunNum)) {
                        val turnNow = lock.withLock {
                            _finished = true
                            _status = "finished"
                            _error = null
                            loopPhase = ""
                            _result = linkedMapOf(
                                "reason" to "loop_stopped_after_run",
                                "turn" to telemetryTurn,
                                "runs_completed" to doneCount,
                            )
                            lastAction = "FINISHED: loop ended after $doneCount run(s)"
                            telemetryTurn
                        }
                        recordHistory(turnNow, "Finish", "Loop ended after $doneCount run(s)", "Loop disabled")
                        break
                    }

                    refreshCatalogBetweenLoopRuns()
                    val (nextState, stopReason) = startNextLoopCareer(previousCharaId = finishedCharaId)
                    if (nextState == null) {
                        val detail = stopReason ?: "Loop paused"
                        val turnNow = lock.withLock {
                            _finished = true
                            _status = "finished"
                            _error = null
                            loopPhase = ""
                            _result = linkedMapOf(
                                "reason" to "loop_paused",
                                "detail" to detail,
                                "turn" to telemetryTurn,
                                "runs_completed" to doneCount,
                            )
                            lastAction = "FINISHED: $detail"
                            telemetryTurn
                        }
                        recordHistory(turnNow, "Loop", detail, "Completed: $doneCount")
                        break
                    }

                    state = nextState
                    continue
                }
                break
            }
        } catch (_: StopCareerLoop) {
            lock.withLock {
                _stopped = true
                _status = "stopped"
                lastAction = "STOPPED"
            }
        } catch (exc: Exception) {
            if (stopRequested.get()) {
                lock.withLock {
                    _stopped = true
                    _status = "stopped"
                    lastAction = "STOPPED"
                }
            } else {
                lock.withLock {
                    _error = exc.message ?: exc::class.simpleName ?: "Career error"
                    _status = "error"
                    lastAction = "ERROR: ${exc::class.simpleName ?: "Exception"}"
                }
            }
        } finally {
            betweenRunsSwapThread = null
            runCatalog = null
            runCatching { brainClient.close() }
            lock.withLock {
                endedAtNano = System.nanoTime()
                _running = false
                loopPhase = ""
                if (_status == "running" || _status == "resting") {
                    _status = if (_finished) "finished" else "idle"
                }
            }
            onRunningChanged?.invoke(false)
        }
    }

    companion object {
        private const val AUTOBUY_SKILLS_ENV = "SWEEPY_AUTOBUY_SKILLS"
        private const val AUTOBUY_SKILLS_FLAG = "autobuy_skills"
        private const val LEGACY_EVENT_ID = 205023
        private const val LEGACY_STORY_ID = 400005105
        private val ON_VALUES = setOf("1", "true", "on", "yes", "enabled")
        private val SCENARIO_PREFIXES = mapOf(
            5 to "single_mode_venus",
        )
        private val GODDESS_LABELS = mapOf(
            9040 to "Darley Arabian",
            9041 to "Godolphin Barb",
            9042 to "Byerley Turk",
        )
        private val TRAINING_COMMAND_IDS = setOf(101, 102, 103, 105, 106, 601, 602, 603, 604, 605)
        private val TERMINAL_RECOVERY_CODES = setOf(101, 104, 203, 212, 215, 917, 2505, 2512)
        private val RELOGIN_RECOVERY_CODES = setOf(201, 202, 217, 709, 1503)
        private val RACE_SIM_RETRY_CODES = setOf(2000, 2001, 2002, 2003)
        private val TRANSIENT_RECOVERY_CODES = setOf(100, 102, 103, 105, 106, 200, 208, 429, 500, 502, 503, 504, 2000, 2001, 2002, 2003)
        private val COMMON_WRAPPERS = listOf("single_mode_start_common", "single_mode_load_common")
        private val ENVELOPE_DATA_MARKERS = setOf(
            "home_info",
            "command_result",
            "unchecked_event_array",
            "chara_info",
            "single_mode_start_common",
            "single_mode_load_common",
            "single_mode_factor_select_common",
            "single_mode_factor_lottery_common",
            "single_mode_finish_common",
            "race_start_info",
            "race_reward_info",
            "live_data_set",
            "venus_data_set",
            "succession_trained_chara_data",
            "tp_info",
            "friend_support_card_data",
            "summary_user_info_array",
            "user_info",
        )
        private val LIFT_KEYS = listOf(
            "live_data_set",
            "command_result",
            "chara_info",
            "home_info",
            "unchecked_event_array",
            "race_condition_array",
            "race_random_program_array",
            "race_start_info",
            "race_history",
            "single_mode_finish_common",
            "venus_data_set",
            "succession_trained_chara_data",
            "single_mode_factor_select_common",
            "single_mode_factor_lottery_common",
            "resume_factor_select",
            "add_trained_chara_array",
        )
        private val MERGE_DICT_KEYS = listOf(
            "chara_info",
            "home_info",
            "live_data_set",
            "venus_data_set",
            "race_reward_info",
            "command_result",
            "single_mode_finish_common",
            "succession_trained_chara_data",
            "single_mode_factor_select_common",
            "single_mode_factor_lottery_common",
            "resume_factor_select",
        )

        private val COMMAND_LABELS = mapOf(
            101 to "Speed Training",
            102 to "Power Training",
            103 to "Guts Training",
            105 to "Stamina Training",
            106 to "Wit Training",
            301 to "Outing",
            302 to "Outing",
            303 to "Outing",
            304 to "Summer Outing",
            390 to "Pal Outing",
            401 to "Race",
            601 to "Summer Speed",
            602 to "Summer Stamina",
            603 to "Summer Power",
            604 to "Summer Guts",
            605 to "Summer Wit",
            701 to "Rest",
            801 to "Infirmary",
        )

        private fun defaultStats(): LinkedHashMap<String, Int> = linkedMapOf(
            "hp" to 100,
            "max_hp" to 100,
            "mood" to 3,
            "speed" to 0,
            "stamina" to 0,
            "power" to 0,
            "guts" to 0,
            "wit" to 0,
            "sp" to 0,
            "fans" to 0,
        )

        private fun defaultTokens(): LinkedHashMap<String, Int> = linkedMapOf(
            "da" to 0, "pa" to 0, "vo" to 0, "vi" to 0, "me" to 0,
        )

        private fun defaultSongs(): LinkedHashMap<String, Int> = linkedMapOf(
            "mastered" to 0, "staged" to 0, "concerts_done" to 0,
        )

        private fun defaultGm(): LinkedHashMap<String, Any?> = linkedMapOf(
            "venus_levels" to listOf(0, 0, 0),
            "active_goddess" to 0,
            "active_goddess_label" to "",
            "pyramid" to emptyList<LinkedHashMap<String, Any?>>(),
            "gm_race_wins" to 0,
            "gm_race_total" to 0,
        )

        private fun statSumAndSp(charaRaw: Any?): Triple<Int, Int, Int> {
            val chara = JsonCodec.asMap(charaRaw) ?: return Triple(0, 0, 0)
            val turn = JsonCodec.asInt(chara["turn"], 0)
            val total = JsonCodec.asInt(chara["speed"], 0) +
                JsonCodec.asInt(chara["stamina"], 0) +
                JsonCodec.asInt(chara["power"], 0) +
                JsonCodec.asInt(chara["guts"], 0) +
                JsonCodec.asInt(chara["wiz"], 0)
            val sp = JsonCodec.asInt(chara["skill_point"], 0)
            return Triple(turn, total, sp)
        }

        private fun trimPairList(list: MutableList<List<Int>>, maxSize: Int) {
            if (list.size > maxSize) {
                val keep = list.subList(list.size - maxSize, list.size).toList()
                list.clear()
                list.addAll(keep)
            }
        }

        private fun strictPositiveInt(v: Any?): Int? {
            if (v == null || v is Boolean) return null
            val n = when (v) {
                is Number -> v.toLong()
                else -> return null
            }
            return if (n > 0L && n <= Int.MAX_VALUE) n.toInt() else null
        }

        private fun nonNegativeIntOrZero(v: Any?): Int {
            if (v == null || v is Boolean) return 0
            return when (v) {
                is Number -> v.toInt()
                is String -> v.trim().toIntOrNull() ?: 0
                else -> 0
            }
        }

        private fun nonNegativeIntOrNull(v: Any?): Int? {
            if (v == null || v is Boolean) return null
            return when (v) {
                is Number -> v.toInt()
                is String -> v.trim().toIntOrNull()
                else -> null
            }
        }

        fun unwrapEnvelope(resp: Map<String, Any?>): LinkedHashMap<String, Any?> {
            val inner = JsonCodec.asMap(resp["data"])
            if (inner != null && ENVELOPE_DATA_MARKERS.any { it in inner }) {
                return LinkedHashMap(inner)
            }
            return LinkedHashMap(resp)
        }

        fun normalizeCareerState(raw: Map<String, Any?>): LinkedHashMap<String, Any?> {
            val state = LinkedHashMap(raw)
            for (wrapperKey in COMMON_WRAPPERS) {
                val common = JsonCodec.asMap(state[wrapperKey]) ?: continue
                for (liftKey in LIFT_KEYS) {
                    if (state[liftKey] == null && common.containsKey(liftKey)) {
                        state[liftKey] = common[liftKey]
                    }
                }
            }
            if (state["unchecked_event_array"] == null) {
                state["unchecked_event_array"] = emptyList<Any?>()
            }
            if (state["race_condition_array"] == null) {
                state["race_condition_array"] = emptyList<Any?>()
            }
            return state
        }

        fun mergeCareerState(
            state: LinkedHashMap<String, Any?>,
            updateRaw: Map<String, Any?>,
            clearRace: Boolean = false,
        ) {
            val update = normalizeCareerState(updateRaw)
            val hasWrapper = COMMON_WRAPPERS.any { JsonCodec.asMap(updateRaw[it]) != null }
            for (key in MERGE_DICT_KEYS) {
                val valMap = JsonCodec.asMap(update[key]) ?: continue
                if (key == "live_data_set" || key == "venus_data_set") {
                    val existing = JsonCodec.asMap(state[key])
                    if (existing != null) {
                        val merged = LinkedHashMap(existing)
                        merged.putAll(valMap)
                        state[key] = merged
                        continue
                    }
                }
                state[key] = LinkedHashMap(valMap)
            }
            if ("unchecked_event_array" in updateRaw || hasWrapper) {
                JsonCodec.asList(update["unchecked_event_array"])?.let { state["unchecked_event_array"] = it }
            }
            if ("race_condition_array" in updateRaw || hasWrapper) {
                JsonCodec.asList(update["race_condition_array"])?.let { state["race_condition_array"] = it }
            }
            if ("race_history" in updateRaw || hasWrapper) {
                JsonCodec.asList(update["race_history"])?.let { state["race_history"] = it }
            }
            if ("add_trained_chara_array" in updateRaw || hasWrapper) {
                JsonCodec.asList(update["add_trained_chara_array"])?.let { state["add_trained_chara_array"] = it }
            }
            if (clearRace) {
                state["race_start_info"] = null
                state["race_scenario"] = null
            } else {
                val rsi = update["race_start_info"]
                if (("race_start_info" in updateRaw || hasWrapper) && rsi != null) {
                    state["race_start_info"] = rsi
                }
                if ("race_scenario" in updateRaw && updateRaw["race_scenario"] != null) {
                    state["race_scenario"] = updateRaw["race_scenario"]
                }
            }
        }

        fun eventChoices(event: Map<String, Any?>): List<Any?> {
            val contents = JsonCodec.asMap(event["event_contents_info"])
            if (contents != null) {
                val choices = JsonCodec.asList(contents["choice_array"])
                if (!choices.isNullOrEmpty()) return choices
            }
            return JsonCodec.asList(event["choice_array"]) ?: emptyList()
        }
    }
}

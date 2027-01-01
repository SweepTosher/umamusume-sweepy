package top.mayano.sweepy.core

import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom
import java.util.Random
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

class TimingDna(
    seedPath: Path,
    @Volatile var disabled: Boolean = false,
    @Volatile var turnMin: Double = 2.5,
    @Volatile var turnMax: Double = 5.0,
) {
    val seed: Long = loadOrCreateSeed(seedPath)
    private val lock = Any()

    private val userSigma: Double
    private val userSpeedShift: Double
    private val userTailTau: Double
    private val userAutocorrPhi: Double
    private val userFatigueSlope: Double
    private val userDistractionChance: Double
    private val userDistractionMin: Double
    private val userDistractionMax: Double
    private val userTapBiasX: Double
    private val userTapBiasY: Double
    private val userTapSigmaX: Double
    private val userTapSigmaY: Double
    private val endpointShifts: Map<String, Double>
    private val userTaskPrefs: Map<String, Double>

    val sessionSeed: Long = SecureRandom().nextLong()
    private val rng = Random(sessionSeed)
    private val sessionTempo: Double
    private val sessionSigmaMult: Double
    private val sessionDistractionMult: Double
    private val sessionTapShiftX: Double
    private val sessionTapShiftY: Double
    private val sessionEpJitter: Map<String, Double>
    private var sessionActions: Int = 0
    private var lastSampleMonoMs: Long = System.nanoTime() / 1_000_000L

    private var runKind: String = "session"
    private var runTempo: Double = 1.0
    private var runTailMult: Double = 1.0
    private var runPhaseSlope: Double = 0.06
    private var runActions: Int = 0
    private var flowZ: Double = 0.0
    private var flowPhi: Double = 0.52
    private var cooldownUntilAction: Int = 0

    init {
        val persona = Random(seed)
        fun pUniform(lo: Double, hi: Double) = lo + (hi - lo) * persona.nextDouble()

        userSigma = pUniform(0.18, 0.34)
        userSpeedShift = pUniform(0.84, 1.18)
        userTailTau = pUniform(0.16, 0.52)
        userAutocorrPhi = pUniform(0.55, 0.82)
        userFatigueSlope = pUniform(0.04, 0.16)
        userDistractionChance = pUniform(0.014, 0.052)
        userDistractionMin = pUniform(1.8, 3.8)
        userDistractionMax = pUniform(6.5, 13.5)
        userTapBiasX = pUniform(-24.0, 24.0)
        userTapBiasY = pUniform(-12.0, 12.0)
        userTapSigmaX = pUniform(44.0, 68.0)
        userTapSigmaY = pUniform(22.0, 38.0)
        endpointShifts = BASE_DELAYS.keys.associateWith { pUniform(0.82, 1.22) }
        userTaskPrefs = TASK_PREF_KEYS.associateWith { pUniform(-0.35, 0.35) }

        sessionTempo = randUniformLocked(0.86, 1.18)
        sessionSigmaMult = randUniformLocked(0.85, 1.20)
        sessionDistractionMult = randUniformLocked(0.65, 1.55)
        sessionTapShiftX = randUniformLocked(-10.0, 10.0)
        sessionTapShiftY = randUniformLocked(-6.0, 6.0)
        sessionEpJitter = BASE_DELAYS.keys.associateWith { randUniformLocked(0.90, 1.12) }
        beginRun("session")
    }

    fun beginRun(kind: String = "career") = synchronized(lock) {
        rng.setSeed(SecureRandom().nextLong() xor rng.nextLong())
        runKind = kind.ifBlank { "career" }
        runTempo = randUniformLocked(0.88, 1.14)
        runTailMult = randUniformLocked(0.75, 1.35)
        runPhaseSlope = randUniformLocked(0.03, 0.14)
        runActions = 0
        flowZ = rng.nextGaussian() * 0.55
        flowPhi = (userAutocorrPhi + randUniformLocked(-0.10, 0.10)).coerceIn(0.42, 0.88)
        cooldownUntilAction = 0
    }

    private fun randUniformLocked(lo: Double, hi: Double): Double = lo + (hi - lo) * rng.nextDouble()

    private fun lognormalLocked(mu: Double, sigma: Double): Double = exp(mu + sigma * rng.nextGaussian())

    private fun expovariateLocked(mean: Double): Double {
        val u = max(1e-9, 1.0 - rng.nextDouble())
        return -ln(u) * mean
    }

    private fun stepFlowLocked(): Double {
        val nowMs = System.nanoTime() / 1_000_000L
        val idleS = max(0.0, (nowMs - lastSampleMonoMs) / 1000.0)
        lastSampleMonoMs = nowMs
        if (idleS > 25.0) {
            flowZ *= exp(-idleS / 90.0)
            sessionActions = max(0, (sessionActions * 0.7).toInt())
        }
        sessionActions += 1
        runActions += 1
        val innovScale = sqrt(max(0.0, 1.0 - flowPhi * flowPhi))
        flowZ = (flowPhi * flowZ + innovScale * rng.nextGaussian()).coerceIn(-2.2, 2.2)
        return flowZ
    }

    private fun fatigueMultiplierLocked(): Double {
        val sessDrift = userFatigueSlope * (1.0 - exp(-sessionActions / 160.0))
        val runDrift = (runPhaseSlope * 0.5) * (1.0 - exp(-runActions / 70.0))
        return 1.0 + sessDrift + runDrift
    }

    private fun sampleExLognormalLocked(
        baseMin: Double,
        baseMax: Double,
        baseMean: Double,
        epShift: Double = 1.0,
        contextScale: Double = 1.0,
        allowDistraction: Boolean = true,
    ): Double {
        val z = stepFlowLocked()
        val fatigue = fatigueMultiplierLocked()
        val combinedShift = userSpeedShift *
            sessionTempo *
            runTempo *
            epShift *
            fatigue *
            contextScale.coerceIn(0.35, 2.5)
        val flowMult = exp(0.26 * z)
        val target = max(0.06, baseMean * combinedShift * flowMult)
        val sigma = (userSigma * sessionSigmaMult).coerceIn(0.14, 0.42)
        val mu = ln(target) - (sigma * sigma) / 2.0
        val core = lognormalLocked(mu, sigma)

        val tau = max(0.03, baseMean * combinedShift * 0.14 * userTailTau * runTailMult)
        val tail = expovariateLocked(tau) * 0.45
        var dt = core + tail

        val lo = max(0.08, baseMin * min(1.05, combinedShift * 0.85))
        val hi = max(lo + 0.15, baseMax * max(1.0, combinedShift * 1.15))
        dt = dt.coerceIn(lo, hi)

        if (allowDistraction && runActions >= cooldownUntilAction) {
            val chance = userDistractionChance * sessionDistractionMult * (1.0 + 0.4 * (fatigue - 1.0))
            if (rng.nextDouble() < chance) {
                val lapse = randUniformLocked(userDistractionMin, userDistractionMax) * randUniformLocked(0.75, 1.35)
                dt += lapse
                cooldownUntilAction = runActions + 4 + rng.nextInt(8)
            }
        }
        return dt
    }

    fun uniform(lo: Double, hi: Double): Double = synchronized(lock) { randUniformLocked(lo, hi) }

    fun gauss(mean: Double, stddev: Double): Double = synchronized(lock) { mean + stddev * rng.nextGaussian() }

    fun nextInt(bound: Int): Int = synchronized(lock) { rng.nextInt(bound) }

    fun weightedChoice(values: IntArray, weights: IntArray): Int = synchronized(lock) {
        val total = weights.sum().coerceAtLeast(1)
        var r = rng.nextInt(total)
        for (i in values.indices) {
            r -= weights[i]
            if (r < 0) return@synchronized values[i]
        }
        values.first()
    }

    fun sampleEndpointDelay(
        endpoint: String,
        streak: Int = 0,
        itemCount: Int = 1,
        scale: Double = 1.0,
        allowDistraction: Boolean = true,
        ignoreDisabled: Boolean = false,
    ): Double {
        if (disabled && !ignoreDisabled) return 0.0
        val key = pacingName(endpoint)
        return synchronized(lock) {
            val triple = BASE_DELAYS[key]
                ?: return@synchronized sampleExLognormalLocked(
                    0.22, 1.45, 0.55, epShift = 1.0, contextScale = scale, allowDistraction = false,
                )
            var (realMin, realMax, realAvg) = triple
            val epShift = (endpointShifts[key] ?: 1.0) * (sessionEpJitter[key] ?: 1.0)
            var ctx = scale

            if (key == "gain_skills" && itemCount > 0) {
                val n = min(16, itemCount)
                realMin = max(2.2, 1.8 + 0.45 * n)
                realAvg = min(24.0, 3.6 + 1.35 * n)
                realMax = min(36.0, realAvg * 1.85)
            } else if (key == "minigame_end" && itemCount > 0) {
                val bonus = min(6.0, 0.55 * itemCount)
                realAvg += bonus
                realMax += bonus * 1.2
            }

            if (streak > 0) {
                ctx *= when (key) {
                    "check_event" -> max(0.62, Math.pow(0.88, min(streak, 5).toDouble()))
                    "master_square" -> if (streak == 1) 0.62 else 0.56
                    "circle_donate_multiple", "team_stadium_replay_check" ->
                        max(0.64, Math.pow(0.86, min(streak, 4).toDouble()))
                    else -> max(0.75, Math.pow(0.90, min(streak, 3).toDouble()))
                }
            }

            sampleExLognormalLocked(
                realMin, realMax, realAvg,
                epShift = epShift,
                contextScale = ctx,
                allowDistraction = allowDistraction,
            )
        }
    }

    fun sampleTurnDelay(
        turn: Int = 0,
        lowEnergy: Boolean = false,
        afterFailure: Boolean = false,
    ): Double {
        if (disabled) return 0.0
        val tMin = min(turnMin, turnMax)
        val tMax = max(turnMin, turnMax)
        if (tMax <= 0.0) return 0.0
        val span = max(0.15, tMax - tMin)
        return synchronized(lock) {
            var phaseScale = when {
                turn in 1..24 -> 0.93
                turn in setOf(37, 38, 39, 40, 61, 62, 63, 64) -> 1.14
                turn >= 55 -> 1.09
                else -> 1.0
            }
            if (lowEnergy) phaseScale *= 1.08
            val baseMean = ((tMin + tMax) / 2.0) + randUniformLocked(-0.10, 0.10) * span
            val epShift = (endpointShifts["exec_command"] ?: 1.0) * (sessionEpJitter["exec_command"] ?: 1.0)
            var dt = sampleExLognormalLocked(
                max(0.25, tMin * 0.65),
                max(tMax * 2.4, tMin + 1.5),
                max(0.25, baseMean),
                epShift = epShift,
                contextScale = phaseScale,
                allowDistraction = true,
            )
            if (afterFailure) {
                dt += randUniformLocked(0.75, 2.25)
            }
            min(max(tMax * 4.5, tMax + 12.0), max(tMin * 0.45, dt))
        }
    }

    fun sampleBrowsePause(lo: Double = 1.3, hi: Double = 4.2, ignoreDisabled: Boolean = false): Double {
        if (disabled && !ignoreDisabled) return 0.0
        val low = max(0.15, min(lo, hi))
        val high = max(low + 0.1, max(lo, hi))
        val mean = low + (high - low) * 0.42
        return synchronized(lock) {
            sampleExLognormalLocked(low, high * 1.45, mean, epShift = 1.0, contextScale = 1.0, allowDistraction = true)
        }
    }

    fun sampleRetryDelayMs(baseMinMs: Long, baseMaxMs: Long): Long {
        val lo = min(baseMinMs, baseMaxMs).coerceAtLeast(25L)
        val hi = max(baseMinMs, baseMaxMs).coerceAtLeast(lo + 10L)
        if (disabled) return (lo / 4L).coerceAtLeast(10L)
        return synchronized(lock) { randUniformLocked(lo.toDouble(), hi.toDouble()).toLong() }
    }

    fun sampleErrorRetryDelayMs(
        kind: String = "dialog",
        attempt: Int = 0,
        retryAfterSec: Double? = null,
        ignoreDisabled: Boolean = false,
    ): Long {
        val idx = max(0, attempt)
        val mode = kind.trim().lowercase()
        val ra = retryAfterSec?.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        if (disabled && !ignoreDisabled) {
            val base = when (mode) {
                "cooltime" -> min(1.8, 0.35 + 0.25 * min(idx, 5))
                "day_change", "session" -> min(2.5, 0.55 * 1.5.pow(min(idx, 3)))
                "version", "ticket" -> min(1.2, 0.25 + 0.15 * min(idx, 3))
                else -> min(4.0, 0.45 * 1.6.pow(min(idx, 4)))
            }
            return kotlin.math.ceil(max(base, ra) * 1000.0).toLong().coerceAtLeast(10L)
        }
        val sec = synchronized(lock) {
            val (lo, hi, mean) = when (mode) {
                "cooltime" -> {
                    val m = min(8.5, 1.15 * 1.58.pow(min(idx, 5)))
                    Triple(max(1.02, m * 0.78), min(12.0, m * 1.95), m)
                }
                "day_change", "session" -> {
                    val m = min(14.0, 2.95 * 1.65.pow(min(idx, 3)))
                    Triple(max(1.85, m * 0.68), min(22.0, m * 1.70), m)
                }
                "version", "ticket" -> {
                    val m = min(5.5, 1.35 * 1.50.pow(min(idx, 2)))
                    Triple(max(0.85, m * 0.68), min(7.5, m * 1.65), m)
                }
                else -> {
                    val m = min(18.0, 2.55 * 1.72.pow(min(idx, 4)))
                    Triple(max(1.55, m * 0.68), min(30.0, m * 1.75), m)
                }
            }
            var dt = sampleExLognormalLocked(
                lo,
                hi,
                mean,
                epShift = 1.0,
                contextScale = 1.0,
                allowDistraction = false,
            )
            dt = max(lo, min(hi, dt))
            if (ra > 0.0) {
                dt = max(dt, ra + randUniformLocked(0.55, 1.85))
            }
            dt
        }
        return (sec * 1000.0).toLong().coerceAtLeast(25L)
    }

    fun remainingWaitSeconds(targetSeconds: Double, lastCallMonoMs: Long, minMicroSeconds: Double = 0.0): Double {
        if (disabled || targetSeconds <= 0.0) return 0.0
        if (lastCallMonoMs <= 0L) return targetSeconds
        val nowMs = System.nanoTime() / 1_000_000L
        val elapsedS = max(0.0, (nowMs - lastCallMonoMs) / 1000.0)
        val rem = targetSeconds - elapsedS
        if (rem > 0.0) return rem
        if (minMicroSeconds > 0.0) {
            return synchronized(lock) { randUniformLocked(minMicroSeconds * 0.65, minMicroSeconds * 1.45) }
        }
        return 0.0
    }

    fun orderTasks(tasks: List<String>, humanize: Boolean = true): List<String> {
        if (!humanize || tasks.size <= 1) return tasks
        return synchronized(lock) {
            tasks.mapIndexed { idx, task ->
                val pref = userTaskPrefs[task] ?: 0.0
                val score = rng.nextDouble() + pref * 0.35
                Triple(score, idx, task)
            }.sortedWith(compareBy({ it.first }, { it.second })).map { it.third }
        }
    }

    fun enforceFloorWaitMs(lastCallMonoMs: Long?, nowMonoMs: Long = System.nanoTime() / 1_000_000L): Long {
        if (lastCallMonoMs == null || lastCallMonoMs <= 0L) return 0L
        val floorSec = if (disabled) {
            HARD_CALL_FLOOR_SECONDS
        } else {
            HARD_CALL_FLOOR_SECONDS + synchronized(lock) { randUniformLocked(0.005, 0.055) }
        }
        val elapsedSec = (nowMonoMs - lastCallMonoMs) / 1000.0
        val rem = floorSec - elapsedSec
        return if (rem > 0.0) (rem * 1000.0).toLong().coerceAtLeast(1L) else 0L
    }

    fun makeRaceOutButtonInfo(
        viewerId: Long,
        scenarioId: Int,
        screenH: Int = 864,
        serverNowSec: Double? = null,
    ): String {
        require(viewerId > 0L) { "viewer_id must be positive" }
        require(scenarioId > 0) { "scenario_id must be positive" }

        val windowW = max(1, (screenH * 9) / 16)
        val scaleFactor = 1080.0 / windowW.toDouble()
        val centerX = 991.0 + userTapBiasX + sessionTapShiftX
        val centerY = 144.0 + userTapBiasY + sessionTapShiftY
        val refX = max(844, min(1150, gauss(centerX, userTapSigmaX).toInt()))
        val refY = max(55, min(255, gauss(centerY, userTapSigmaY).toInt()))

        val physicalX = (refX / scaleFactor).toInt()
        val physicalY = (refY / scaleFactor).toInt()

        val clickX = (physicalX * scaleFactor * 10000.0).toInt()
        val clickY = (physicalY * scaleFactor * 10000.0).toInt()

        val baseNow = serverNowSec ?: (System.currentTimeMillis() / 1000.0)
        val clickTs = (baseNow - uniform(2.3, 5.2)).toLong()

        val payload = linkedMapOf<String, Any?>(
            "ViewerId" to viewerId,
            "DeviceId" to 4,
            "ScenarioId" to scenarioId,
            "ClickPosX" to clickX,
            "ClickPosY" to clickY,
            "ClickServerTime" to clickTs,
        )
        return JsonCodec.encode(payload)
    }

    companion object {
        const val HARD_CALL_FLOOR_SECONDS = 0.14
        const val DISABLED_SCHEDULER_YIELD_MS = 1L

        private val TASK_PREF_KEYS = listOf("daily_races", "daily_legend_race", "club", "team_stadium")

        private val BASE_DELAYS: Map<String, Triple<Double, Double, Double>> = mapOf(
            "load_index" to Triple(0.95, 7.50, 2.35),
            "load_career" to Triple(0.55, 4.20, 1.35),
            "pre_single_mode" to Triple(1.10, 6.80, 2.15),
            "start_career" to Triple(1.20, 5.40, 2.10),
            "start_session" to Triple(0.45, 2.60, 0.95),
            "pre_signup" to Triple(0.55, 3.20, 1.05),
            "signup" to Triple(0.55, 3.20, 1.05),
            "check_event" to Triple(0.42, 2.40, 0.92),
            "check_event_choice" to Triple(1.15, 4.80, 2.25),
            "continue" to Triple(1.75, 5.50, 2.95),
            "exec_command" to Triple(1.60, 9.50, 3.10),
            "finish_career" to Triple(1.55, 5.60, 2.85),
            "factor_select" to Triple(1.40, 5.20, 2.60),
            "gain_skills" to Triple(2.80, 34.0, 7.50),
            "read_info" to Triple(0.95, 5.80, 2.10),
            "recovery_trainer_point" to Triple(0.65, 3.40, 1.25),
            "multi_item_exchange" to Triple(2.20, 9.50, 4.40),
            "multi_item_use" to Triple(1.60, 6.80, 3.10),
            "minigame_end" to Triple(14.5, 36.0, 22.5),
            "race_end" to Triple(1.20, 3.90, 2.05),
            "race_entry" to Triple(0.95, 4.20, 1.85),
            "change_running_style" to Triple(0.65, 2.60, 1.20),
            "reserve_race" to Triple(1.40, 5.40, 2.65),
            "race_out" to Triple(1.45, 5.40, 2.65),
            "race_start" to Triple(1.25, 4.80, 2.25),
            "spirit_use" to Triple(1.10, 3.80, 1.95),
            "master_square" to Triple(1.10, 4.10, 2.00),
            "live_start" to Triple(1.05, 3.60, 1.85),
            "trained_chara_load" to Triple(0.75, 2.90, 1.40),
            "present_index" to Triple(0.85, 3.40, 1.65),
            "present_receive_all" to Triple(1.10, 4.20, 2.10),
            "mission_index" to Triple(0.85, 3.40, 1.60),
            "mission_receive" to Triple(1.05, 4.00, 1.95),
            "daily_race_index" to Triple(0.95, 3.60, 1.75),
            "daily_race_skip" to Triple(1.75, 5.60, 2.95),
            "daily_race_entry" to Triple(1.10, 4.10, 2.05),
            "daily_race_reflect" to Triple(0.80, 2.70, 1.35),
            "daily_race_start" to Triple(1.55, 4.80, 2.55),
            "daily_race_replay_check" to Triple(1.75, 5.20, 2.85),
            "daily_legend_race_index" to Triple(1.00, 3.60, 1.80),
            "daily_legend_race_entry" to Triple(1.45, 4.60, 2.40),
            "daily_legend_race_reflect" to Triple(0.85, 2.60, 1.40),
            "daily_legend_race_start" to Triple(1.55, 4.60, 2.50),
            "daily_legend_race_replay_check" to Triple(1.80, 5.40, 2.95),
            "team_stadium_index" to Triple(1.10, 3.80, 1.90),
            "team_stadium_opponent_list" to Triple(1.45, 4.90, 2.55),
            "team_stadium_decide_frame_order" to Triple(1.40, 4.60, 2.40),
            "team_stadium_start" to Triple(1.70, 5.00, 2.75),
            "team_stadium_replay_check" to Triple(0.90, 3.10, 1.60),
            "team_stadium_all_race_end" to Triple(1.65, 5.10, 2.70),
            "circle_room_enter" to Triple(1.20, 4.10, 2.15),
            "circle_get_request_data" to Triple(0.80, 3.00, 1.50),
            "circle_send_item_request" to Triple(1.35, 4.50, 2.35),
            "circle_donate_multiple" to Triple(1.15, 3.90, 2.00),
            "circle_receive" to Triple(0.90, 3.00, 1.60),
        )

        private val PATH_TO_KEY = mapOf(
            "load/index" to "load_index",
            "read_info/index" to "read_info",
            "pre_single_mode/index" to "pre_single_mode",
            "tool/start_session" to "start_session",
            "tool/pre_signup" to "pre_signup",
            "tool/signup" to "signup",
            "user/recovery_trainer_point" to "recovery_trainer_point",
            "item/use_recovery_item" to "recovery_trainer_point",
            "trained_chara/load" to "trained_chara_load",
            "present/index" to "present_index",
            "present/receive_all" to "present_receive_all",
            "mission/index" to "mission_index",
            "mission/receive" to "mission_receive",
            "daily_race/index" to "daily_race_index",
            "daily_race_skip/race_skip" to "daily_race_skip",
            "daily_race/race_entry" to "daily_race_entry",
            "daily_race/reflect_item_effect" to "daily_race_reflect",
            "daily_race/race_start" to "daily_race_start",
            "daily_race/resume" to "daily_race_index",
            "daily_race/replay_check" to "daily_race_replay_check",
            "daily_legend_race/index" to "daily_legend_race_index",
            "daily_legend_race/race_entry" to "daily_legend_race_entry",
            "daily_legend_race/reflect_item_effect" to "daily_legend_race_reflect",
            "daily_legend_race/race_start" to "daily_legend_race_start",
            "daily_legend_race/resume" to "daily_legend_race_index",
            "daily_legend_race/replay_check" to "daily_legend_race_replay_check",
            "team_stadium/index" to "team_stadium_index",
            "team_stadium/opponent_list" to "team_stadium_opponent_list",
            "team_stadium/decide_frame_order" to "team_stadium_decide_frame_order",
            "team_stadium/start" to "team_stadium_start",
            "team_stadium/replay_check" to "team_stadium_replay_check",
            "team_stadium/all_race_end" to "team_stadium_all_race_end",
            "circle/room_enter" to "circle_room_enter",
            "circle_item_request/get_request_data" to "circle_get_request_data",
            "circle_chat/send_item_request" to "circle_send_item_request",
            "circle_item_request/donate" to "circle_donate_multiple",
            "circle_item_request/receive" to "circle_receive",
        )

        private val SCENARIO_PREFIXES = setOf(
            "single_mode", "single_mode_team", "single_mode_live", "single_mode_free", "single_mode_venus"
        )

        private val SCENARIO_ALIASES = mapOf(
            "start" to "start_career",
            "load" to "load_career",
            "finish" to "finish_career",
            "race_continue" to "continue",
            "venus_race_entry" to "race_entry",
            "venus_race_start" to "race_start",
            "venus_race_end" to "race_end",
            "venus_race_out" to "race_out",
            "venus_race_continue" to "continue",
        )

        fun pacingName(endpoint: String): String {
            val clean = endpoint.trim().trim('/')
            if (clean in BASE_DELAYS) return clean
            PATH_TO_KEY[clean]?.let { return it }
            val idx = clean.lastIndexOf('/')
            if (idx > 0) {
                val prefix = clean.substring(0, idx)
                val op = clean.substring(idx + 1)
                if (prefix in SCENARIO_PREFIXES) {
                    return SCENARIO_ALIASES[op] ?: op
                }
            }
            return clean.substringAfterLast('/')
        }

        private fun loadOrCreateSeed(seedPath: Path): Long {
            val resolved = seedPath.toAbsolutePath().normalize()
            if (!Files.exists(resolved)) {
                val seed = 1_000_000L + SecureRandom().nextInt(9_000_000)
                PrivateFiles.atomicWriteUtf8(resolved, "$seed\n")
            }
            val text = Files.readAllBytes(resolved).toString(Charsets.UTF_8).trim()
            val seed = text.toLongOrNull()
                ?: throw IllegalArgumentException("Invalid .timing_dna seed in $resolved")
            if (seed !in 1_000_000L..9_999_999L) {
                throw IllegalArgumentException("Timing DNA seed $seed must be a 7-digit integer")
            }
            return seed
        }
    }
}

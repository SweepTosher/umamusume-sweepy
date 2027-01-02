package top.mayano.sweepy.core

import top.mayano.sweepy.core.JsonCodec.asInt
import top.mayano.sweepy.core.JsonCodec.asList
import top.mayano.sweepy.core.JsonCodec.asLong
import top.mayano.sweepy.core.JsonCodec.asMap
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit

private val UTC_SERVER_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC)
private val DAILY_RELOGIN_CODES = setOf(201, 202, 217, 1503)
private val DAILY_TASK_LOCAL_ABORT_CODES = setOf(500) + ((900..967).toSet() - 917)
private val EMPTY_TEAM_STADIUM_OPPONENT = linkedMapOf<String, Any?>(
    "strength" to 0,
    "opponent_viewer_id" to 0,
    "evaluation_point" to 0,
    "user_info" to null,
    "team_data_array" to null,
    "trained_chara_array" to null,
    "winning_reward_guarantee_status" to 0,
)
private val SHOE_MAP = mapOf(1 to "Sprint", 4 to "Mile", 7 to "Medium", 10 to "Long", 13 to "Dirt")
private val TASK_LABELS = mapOf(
    "daily_races" to "Daily Races",
    "daily_legend_race" to "Legend Race",
    "club" to "Club",
    "team_stadium" to "Team Trials",
)

internal fun pickRacer(veterans: List<Map<String, Any?>>, ground: String, distance: Int, opponentId: Int = 0): Map<String, Any?>? {
    val category = when {
        distance <= 1400 -> "short"
        distance <= 1800 -> "mile"
        distance <= 2400 -> "middle"
        else -> "long"
    }
    return veterans.filter {
        val charaId = (asInt(it["card_id"]) / 100).takeIf { id -> id > 0 } ?: asInt(it["chara_id"])
        (opponentId == 0 || (charaId > 0 && charaId != opponentId)) &&
            (JsonCodec.asLongOrNull(it["trained_chara_id"]) ?: 0) > 0 &&
            asInt(it["proper_ground_$ground"]) in 7..8 && asInt(it["proper_distance_$category"]) in 7..8
    }.maxWithOrNull(compareBy({ asInt(it["rank_score"]) }, { JsonCodec.asLongOrNull(it["trained_chara_id"]) }))
}

internal class DailyRaces(
    private val legendsProvider: () -> List<Map<String, Any?>>,
    private val onRunningChanged: (Boolean) -> Unit = {},
) {
    constructor(assets: AssetSource, onRunningChanged: (Boolean) -> Unit = {}) : this(
        legendsProvider = {
            asList(JsonCodec.decodeAny(assets.readText("daily_legends.json") ?: "[]")).orEmpty().mapNotNull(::asMap)
        },
        onRunningChanged = onRunningChanged,
    )

    val legends: List<Map<String, Any?>> get() = legendsProvider()
    val tasks = listOf("daily_races", "daily_legend_race", "club", "team_stadium")
    private val lock = Object()
    private var workerThread: Thread? = null
    @Volatile var running = false
        private set
    @Volatile private var stopped = false
    private var status = "idle"
    private var error: String? = null
    private var action = ""
    private var started = 0L
    private var ended = 0L
    private var stepStarted = 0L
    private var delay = 0L
    private var step = ""
    @Volatile private var match = ""
    private val results = linkedMapOf<String, Any?>()
    private var totalTasks = 0
    private val history = ArrayList<Map<String, Any?>>()
    private var lastConfig: Map<String, Any?> = normalizeDailyConfig(null)

    fun normalizeTasks(requested: Any?): List<String> {
        if (requested == null || requested == "all") return tasks.toList()
        val raw = when (requested) {
            is String -> requested.split(",").map { it.trim().lowercase() }.filter { it.isNotEmpty() }
            is List<*> -> requested.mapNotNull { it?.toString()?.trim()?.lowercase()?.takeIf { s -> s.isNotEmpty() } }
            else -> emptyList()
        }
        val wanted = raw.filterTo(HashSet()) { it in TASK_LABELS }
        return tasks.filter { it in wanted }
    }

    fun snapshot(): Map<String, Any?> = synchronized(lock) {
        val elapsed = if (started > 0L) maxOf(0.0, ((if (running) System.nanoTime() else ended) - started) / 1e9) else 0.0
        mapOf(
            "running" to running,
            "status" to status,
            "last_action" to action,
            "results" to results.toMap(),
            "total_tasks" to totalTasks,
            "history" to history.map { it.toMap() },
            "config" to lastConfig.toMap(),
            "error" to error,
            "step" to if (running) step else "",
            "match" to match,
            "delay_sec" to delay / 1000.0,
            "step_sec" to if (running) (System.nanoTime() - stepStarted) / 1e9 else 0.0,
            "elapsed_sec" to elapsed,
        )
    }

    fun stop() {
        val worker: Thread?
        synchronized(lock) {
            stopped = true
            lock.notifyAll()
            worker = workerThread
        }
        if (worker != null && worker.isAlive && worker !== Thread.currentThread()) {
            try {
                worker.join(5_000L)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
    }

    private fun record(task: String, act: String, detail: String = "", delayMs: Long = 0L) {
        synchronized(lock) {
            action = act
            history.add(
                mapOf(
                    "task" to task,
                    "label" to (TASK_LABELS[task] ?: task),
                    "action" to act,
                    "detail" to detail,
                    "delay_ms" to delayMs,
                    "ts" to (System.currentTimeMillis() / 100.0).toLong() / 10.0,
                )
            )
            if (history.size > 120) {
                history.subList(0, history.size - 120).clear()
            }
        }
    }

    fun start(
        client: UmaClient,
        account: Map<String, Any?>,
        cfg: Map<String, Any?>,
        requested: Any?,
        accountStale: Boolean = false,
        onAccountRefresh: (Map<String, Any?>) -> Unit,
    ) {
        val normCfg = normalizeDailyConfig(cfg)
        val humanize = normCfg["humanize_timings"] != false
        val normalizedTasks = normalizeTasks(requested)
        require(normalizedTasks.isNotEmpty()) { "Select a task" }
        val selected = client.timing?.orderTasks(normalizedTasks, humanize = humanize) ?: normalizedTasks
        val t: Thread
        synchronized(lock) {
            check(!running) { "Daily tasks already running" }
            client.timing?.beginRun("dailies")
            val session = DailySession(client, normCfg, LinkedHashMap(StateStripper.unwrapData(account)), onAccountRefresh)
            results.clear()
            totalTasks = selected.size
            history.clear()
            lastConfig = normCfg
            error = null
            action = "Starting"
            started = System.nanoTime()
            stepStarted = started
            step = ""
            match = ""
            delay = 0
            stopped = false
            status = "running"
            running = true
            t = Thread({
                try {
                    if (accountStale) {
                        if (!stopped) {
                            val fresh = session.reloadAccount()
                            if (fresh.isNotEmpty()) {
                                session.adoptAccount(fresh)
                                record("account", "Refreshing account")
                            }
                        }
                    }
                    for ((idx, task) in selected.withIndex()) {
                        if (stopped) break
                        session.trialSnapshot = null
                        val label = TASK_LABELS[task] ?: task
                        synchronized(lock) {
                            step = task
                            action = label
                            stepStarted = System.nanoTime()
                            delay = 0
                        }
                        if (idx > 0) {
                            session.browsePause(1.35, 4.2)
                            if (stopped) break
                        }
                        var result: Result<String> = Result.failure(IllegalStateException("Unstarted"))
                        var stopQueue = false
                        for (taskTry in 0 until 2) {
                            result = runCatching {
                                when (task) {
                                    "club" -> session.club()
                                    "team_stadium" -> session.trials()
                                    else -> session.runRace(task == "daily_legend_race")
                                }
                            }
                            if (stopped) return@Thread
                            val err = result.exceptionOrNull() as? StateRecoveryException
                            if (err == null) break
                            val abortGlobal = err.recovery == "abort" && err.code !in DAILY_TASK_LOCAL_ABORT_CODES
                            if (abortGlobal || err.ambiguous || err.code in UmaClient.TERMINAL_RESULT_CODES) {
                                stopQueue = true
                                break
                            }
                            if (err.code !in DAILY_RELOGIN_CODES) break
                            if (taskTry > 0 || err.endpoint == "load/index" || err.endpoint == "tool/start_session") {
                                stopQueue = true
                                break
                            }
                            session.errorRetryPause(if (err.code == 1503) "day_change" else "session", 0)
                            if (stopped) break
                            try {
                                val fresh = StateStripper.unwrapData(client.login(maxRetries = 0, readInfo = false))
                                if (fresh.isNotEmpty()) {
                                    session.adoptAccount(fresh)
                                    record(task, "Re-logged in after rc=${err.code}; retrying")
                                }
                            } catch (e: Exception) {
                                result = Result.failure(e)
                                stopQueue = true
                                break
                            }
                        }
                        if (stopped) break
                        synchronized(lock) {
                            val summary = result.getOrElse {
                                if (it is StateRecoveryException && it.code == 102) when (it.endpoint) {
                                    "daily_legend_race/index" -> "Legend list unavailable (102)"
                                    "daily_legend_race/resume" -> "Could not resume race (102)"
                                    "daily_legend_race/race_start" -> "Race start failed (102)"
                                    else -> "Game server error (102)"
                                } else it.message ?: "Task failed"
                            }
                            val ok = result.isSuccess && !(task == "club" && session.donationRejected) &&
                                !(task == "daily_races" && summary == "Ticket balance changed (102)")
                            results[task] = mapOf("ok" to ok, "summary" to summary)
                        }
                        if (stopQueue) result.getOrThrow()
                    }
                    if (!stopped) {
                        synchronized(lock) {
                            action = "Refreshing account"
                            step = "load/index"
                            stepStarted = System.nanoTime()
                            delay = 0
                            match = ""
                        }
                        val fresh = session.trialSnapshot ?: run {
                            session.browsePause(0.8, 1.9)
                            if (stopped) return@Thread
                            StateStripper.unwrapData(client.refreshAccount())
                        }
                        check(fresh.isNotEmpty()) { "Account refresh failed" }
                        if (!stopped) onAccountRefresh(fresh)
                    }
                } catch (e: Exception) {
                    if (!stopped) synchronized(lock) { error = e.message ?: "Daily tasks failed" }
                } finally {
                    synchronized(lock) {
                        status = if (stopped) "stopped" else if (error != null) "error" else "finished"
                        action = ""
                        step = ""
                        ended = System.nanoTime()
                        running = false
                        if (workerThread === Thread.currentThread()) workerThread = null
                        lock.notifyAll()
                    }
                    onRunningChanged(false)
                }
            }, "DailyRaces").apply { isDaemon = true }
            workerThread = t
        }
        onRunningChanged(true)
        try {
            t.start()
        } catch (exc: Throwable) {
            synchronized(lock) {
                running = false
                status = "error"
                error = exc.message ?: "Failed to start DailyRaces"
                workerThread = null
                lock.notifyAll()
            }
            onRunningChanged(false)
            throw exc
        }
    }

    private inner class DailySession(
        val client: UmaClient,
        val cfg: Map<String, Any?>,
        val account: LinkedHashMap<String, Any?>,
        val onAccountRefresh: (Map<String, Any?>) -> Unit,
    ) {
        var trialSnapshot: Map<String, Any?>? = null

        fun adoptAccount(fresh: Map<String, Any?>) {
            if (fresh.isEmpty()) return
            val merged = LinkedHashMap<String, Any?>(fresh)
            if ("trained_chara_array" !in merged && "trained_chara" !in merged) {
                val roster = account["trained_chara_array"] ?: account["trained_chara"]
                if (roster is List<*>) merged["trained_chara_array"] = roster
            }
            for (pkey in listOf(
                "team_data_array",
                "trained_chara_favorite_array",
                "room_match_entry_chara_id_array",
                "stadium_race_chara_id_array",
            )) {
                if (pkey !in merged && account[pkey] is List<*>) merged[pkey] = account[pkey]
            }
            if ("circle_data" !in merged && account["circle_data"] is Map<*, *>) {
                merged["circle_data"] = account["circle_data"]
            }
            account.clear()
            account.putAll(merged)
            onAccountRefresh(fresh)
        }

        fun reloadAccount(): Map<String, Any?> {
            waitForEndpoint("load/index")
            val fresh = StateStripper.unwrapData(client.refreshAccount())
            if (fresh.isNotEmpty()) adoptAccount(fresh)
            return fresh
        }

        private fun serverUtcNow(): String =
            UTC_SERVER_FMT.format(Instant.ofEpochMilli((client.serverTimeNow() * 1000.0).toLong()))

        private fun itemAmount(itemId: Int): Int {
            synchronized(client.itemMap) {
                client.itemMap[itemId]?.let { return maxOf(0, it) }
            }
            val listRaw = listOf(account["item_list"], account["user_item_array"], account["user_item"])
                .firstOrNull { asList(it)?.isNotEmpty() == true }
                ?: account["item_list"] ?: account["user_item_array"] ?: account["user_item"]
            val single = asMap(listRaw)
            if (single != null && asInt(single["item_id"]) == itemId) {
                return maxOf(0, asInt(single["number"]))
            }
            for (entry in asList(listRaw).orEmpty().mapNotNull(::asMap)) {
                if (asInt(entry["item_id"]) == itemId) return maxOf(0, asInt(entry["number"]))
            }
            return 0
        }

        private fun findTicketBalance(fresh: Map<String, Any?>, itemId: Int): Int {
            for (key in listOf("user_item", "user_item_array", "item_list")) {
                val raw = fresh[key] ?: continue
                val single = asMap(raw)
                if (single != null) {
                    if (asInt(single["item_id"]) == itemId) {
                        val n = single["number"] ?: return -1
                        return maxOf(0, asInt(n, -1))
                    }
                    continue
                }
                val list = asList(raw) ?: continue
                for (entry in list.mapNotNull(::asMap)) {
                    if (asInt(entry["item_id"]) == itemId) {
                        val n = entry["number"] ?: return -1
                        return maxOf(0, asInt(n, -1))
                    }
                }
                if (key == "item_list" || list.isNotEmpty()) return 0
            }
            return -1
        }

        private fun sleepInterruptible(waitMs: Long) {
            if (waitMs <= 0L) return
            val endNs = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(waitMs)
            synchronized(lock) {
                while (!stopped) {
                    val rem = (endNs - System.nanoTime() + 999_999L) / 1_000_000L
                    if (rem <= 0L) break
                    try {
                        lock.wait(rem)
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        stopped = true
                        break
                    }
                }
            }
        }

        fun errorRetryPause(kind: String = "day_change", attempt: Int = 0) {
            val humanize = cfg["humanize_timings"] != false
            val waitMs = client.timing?.sampleErrorRetryDelayMs(kind, attempt, ignoreDisabled = humanize)
                ?: if (humanize) 2500L else 500L
            val clamped = waitMs.coerceIn(250L, 22_000L)
            synchronized(lock) {
                stepStarted = System.nanoTime()
                delay = clamped
            }
            sleepInterruptible(clamped)
        }

        fun browsePause(lo: Double = 1.35, hi: Double = 4.2) {
            if (cfg["humanize_timings"] == false) return
            val timing = client.timing ?: return
            val waitSec = timing.sampleBrowsePause(lo, hi, ignoreDisabled = true).coerceIn(0.15, 18.0)
            val waitMs = (waitSec * 1000.0).toLong()
            synchronized(lock) {
                stepStarted = System.nanoTime()
                delay = waitMs
            }
            sleepInterruptible(waitMs)
        }

        private fun call(
            endpoint: String,
            args: Map<String, Any?> = emptyMap(),
            streak: Int = 0,
            scale: Double = 1.0,
        ): Map<String, Any?> {
            waitForEndpoint(endpoint, streak, scale)
            return StateStripper.unwrapData(client.call(endpoint, args))
        }

        private fun waitForEndpoint(endpoint: String, streak: Int = 0, scale: Double = 1.0) {
            val timing = client.timing
            val waitMs = if (cfg["humanize_timings"] == false || timing == null) 0L
                else ((timing.sampleEndpointDelay(
                    endpoint,
                    streak = streak,
                    scale = scale,
                    ignoreDisabled = true,
                ).coerceIn(0.18, 18.0)) * 1000.0).toLong()
            synchronized(lock) {
                step = endpoint
                stepStarted = System.nanoTime()
                delay = waitMs
            }
            sleepInterruptible(waitMs)
            check(!stopped) { "Stopped" }
        }

        var donationRejected = false

        private fun extractCircleCooldown(me: Long, vararg sources: Map<String, Any?>?): String {
            for (src in sources) {
                if (src == null) continue
                for (u in asList(src["circle_user_array"]).orEmpty().mapNotNull(::asMap)) {
                    if (asLong(u["viewer_id"]) == me) {
                        val s = u["item_request_end_time"]?.toString()?.trim().orEmpty()
                        if (s.isNotEmpty()) return s
                    }
                }
                asMap(src["circle_user"])?.get("item_request_end_time")?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }
                asMap(asMap(src["circle_data"])?.get("circle_user"))?.get("item_request_end_time")?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }
                src["item_request_end_time"]?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }
            }
            return ""
        }

        private fun syncShoesFromAccount(fresh: Map<String, Any?>, stock: MutableMap<Int, Int>) {
            if (asList(fresh["item_list"]) != null) {
                for (shoeId in SHOE_MAP.keys) stock[shoeId] = 0
            }
            for (key in listOf("user_item", "user_item_array", "item_list", "item_info_array", "update_item_array", "current_item_data_array")) {
                val single = asMap(fresh[key])
                if (single != null) {
                    val iid = asInt(single["item_id"])
                    if (iid in SHOE_MAP && single["number"] != null) {
                        val v = maxOf(0, asInt(single["number"]))
                        stock[iid] = v
                        client.itemMap[iid] = v
                    }
                    continue
                }
                for (entry in asList(fresh[key]).orEmpty().mapNotNull(::asMap)) {
                    val iid = asInt(entry["item_id"])
                    if (iid in SHOE_MAP && entry["number"] != null) {
                        val v = maxOf(0, asInt(entry["number"]))
                        stock[iid] = v
                        client.itemMap[iid] = v
                    }
                }
            }
            synchronized(client.itemMap) {
                for (shoeId in SHOE_MAP.keys) {
                    client.itemMap[shoeId]?.let { stock[shoeId] = maxOf(0, it) }
                }
            }
        }

        fun club(): String {
            donationRejected = false
            try {
                return playClub()
            } catch (e: StateRecoveryException) {
                if (e.code == 918) return "Closed"
                throw e
            }
        }

        private fun playClub(): String {
            val circle = asMap(account["circle_data"]) ?: return "Not in a club"
            val member = asMap(circle["circle_user"])
            if (asMap(circle["circle_info"]).isNullOrEmpty() && asLong(member?.get("circle_id")) <= 0 &&
                asLong(circle["circle_id"]) <= 0) return "Not in a club"
            val room = call("circle/room_enter")
            var used = asInt(room["daily_donated_count"])
            val me = JsonCodec.asLongOrNull(asMap(account["user_info"])?.get("viewer_id"))?.takeIf { it > 0L } ?: client.viewerId
            check(me > 0) { "Missing club member ID" }
            val given = mutableSetOf<Long>()
            val totals = mutableMapOf<Long, Int>()
            for (donation in asList(room["circle_item_donate_array"]).orEmpty().mapNotNull(::asMap)) {
                val id = asLong(donation["request_id"])
                totals[id] = (totals[id] ?: 0) + asInt(donation["item_num"])
                if (asLong(donation["viewer_id"]) == me) given.add(id)
            }
            val requests = asList(room["circle_item_request_array"]).orEmpty().mapNotNull(::asMap)
            val nowUtc = serverUtcNow()
            val ownRows = requests.filter { asLong(it["viewer_id"]) == me && asInt(it["received"]) == 0 }
            val ownIsEnd = ownRows.any {
                val end = it["end_time"]?.toString().orEmpty()
                val rid = asLong(it["request_id"] ?: it["id"])
                end.isEmpty() || end <= nowUtc || (totals[rid] ?: 0) >= 10
            }
            var own = ownRows.any {
                val end = it["end_time"]?.toString().orEmpty()
                end.isEmpty() || end > nowUtc
            }
            val actions = mutableListOf<String>()
            var receivedAny = false
            var receiveRes: Map<String, Any?>? = null
            if (ownRows.isNotEmpty() && ownIsEnd) {
                try {
                    val received = call("circle_item_request/receive")
                    receiveRes = received
                    own = false
                    if (asList(received["circle_item_donate_array"]).orEmpty().isNotEmpty()) {
                        receivedAny = true
                        actions.add("Collected shoes")
                    }
                } catch (e: StateRecoveryException) {
                    if (e.code != 5022 && e.code != 5026) throw e
                    if (e.code == 5026) own = false
                }
            }
            var syncedStock = false
            if (receivedAny) {
                val fresh = reloadAccount()
                if (fresh.isNotEmpty()) syncedStock = true
            }
            val stock = mutableMapOf<Int, Int>()
            for (shoeId in SHOE_MAP.keys) stock[shoeId] = itemAmount(shoeId)
            if (syncedStock) syncShoesFromAccount(account, stock)
            var sent = 0
            var donateStreak = 0
            for (row in requests) {
                if (stopped) return "Stopped"
                val end = row["end_time"]?.toString().orEmpty()
                if (asInt(row["received"]) != 0 || (end.isNotEmpty() && end <= serverUtcNow())) continue
                if (asLong(row["viewer_id"]) == me) continue
                val id = asLong(row["request_id"] ?: row["id"])
                val item = asInt(row["item_id"])
                if (used >= 10 || id <= 0 || id in given || item !in SHOE_MAP) continue
                var count = minOf(2, stock[item] ?: 0, 10 - (totals[id] ?: 0))
                if (count <= 0) continue
                val curStreak = donateStreak++
                var verify208 = false
                try {
                    val reply = call("circle_item_request/donate", mapOf(
                        "request_id" to id, "item_num" to count, "client_own_num" to (stock[item] ?: 0),
                    ), streak = curStreak)
                    used = maxOf(used + 1, asInt(reply["daily_donated_count"]))
                    given.add(id)
                    stock[item] = maxOf(0, (stock[item] ?: 0) - count)
                    client.itemMap[item] = stock.getValue(item)
                    sent += count
                } catch (e: StateRecoveryException) {
                    if (e.code in listOf(500, 5020, 5021, 5026)) continue
                    if (e.code == 501 || e.code == 213) {
                        var retried = false
                        if (!syncedStock) {
                            val oldOwn = stock[item] ?: 0
                            val fresh = reloadAccount()
                            syncedStock = true
                            syncShoesFromAccount(fresh, stock)
                            val newOwn = stock[item] ?: 0
                            if (newOwn != oldOwn) {
                                count = minOf(2, newOwn, 10 - (totals[id] ?: 0))
                                if (count <= 0) continue
                                try {
                                    val reply = call("circle_item_request/donate", mapOf(
                                        "request_id" to id, "item_num" to count, "client_own_num" to newOwn,
                                    ))
                                    used = maxOf(used + 1, asInt(reply["daily_donated_count"]))
                                    given.add(id)
                                    stock[item] = maxOf(0, newOwn - count)
                                    client.itemMap[item] = stock.getValue(item)
                                    sent += count
                                    retried = true
                                } catch (retryEx: StateRecoveryException) {
                                    if (retryEx.code in listOf(500, 5020, 5021, 5026)) continue
                                    if (retryEx.code == 208) {
                                        verify208 = true
                                    } else if (retryEx.code != 501 && retryEx.code != 213) {
                                        throw retryEx
                                    }
                                }
                            }
                        }
                        if (!retried && !verify208) {
                            actions.add("Donation rejected (${e.code})")
                            donationRejected = true
                            break
                        }
                    } else if (e.code == 208) {
                        verify208 = true
                    } else {
                        throw e
                    }
                }
                if (verify208) {
                    val fresh = call("circle/room_enter")
                    val confirmed = asList(fresh["circle_item_donate_array"]).orEmpty().mapNotNull(::asMap)
                        .filter { asLong(it["viewer_id"]) == me && asLong(it["request_id"]) == id }
                        .sumOf { asInt(it["item_num"]) }
                    used = maxOf(used + (if (confirmed > 0) 1 else 0), asInt(fresh["daily_donated_count"]))
                    if (confirmed == 0) {
                        donationRejected = true
                        actions.add("Donation unconfirmed (208)")
                        break
                    }
                    sent += confirmed
                    given.add(id)
                    stock[item] = maxOf(0, (stock[item] ?: 0) - confirmed)
                    client.itemMap[item] = stock.getValue(item)
                }
            }
            actions.add("Donated $sent · $used/10 today")
            val cooldown = extractCircleCooldown(me, receiveRes, room, account, member)
            val shoe = asInt(cfg["club_shoe_id"], 1)
            if (!own && (cooldown.isEmpty() || cooldown <= serverUtcNow()) && !stopped && shoe in SHOE_MAP) {
                try {
                    call("circle_chat/send_item_request", mapOf("item_id" to shoe))
                    actions.add("Requested ${SHOE_MAP[shoe]} shoes")
                } catch (e: StateRecoveryException) {
                    if (e.code != 5020 && e.code != 5026) throw e
                    actions.add("Request unavailable")
                }
            }
            return actions.joinToString(" · ")
        }

        private var played = 0
        private var wins = 0
        private var pendingTrial = false

        private fun settleTrial(result: Map<String, Any?>) {
            if (!pendingTrial) return
            played++
            if (asInt(result["final_win_type"]) == 1) wins++
            pendingTrial = false
        }

        private fun finishTrialRounds(start: Map<String, Any?>, matchScale: Double): Map<String, Any?> {
            var checked = maxOf(0, asInt(start["last_checked_round"]))
            val rounds = asList(start["race_result_array"]).orEmpty().mapIndexedNotNull { idx, row ->
                asMap(row)?.let {
                    val r = asInt(it["round"], 0)
                    if (r > 0) r else idx + 1
                }
            }.toSortedSet()
            for (round in rounds) {
                if (round <= checked || round > 5) continue
                match = "Match ${played + 1} · Round $round"
                val reply = call("team_stadium/replay_check", mapOf("round" to round), streak = round - 1, scale = matchScale)
                checked = maxOf(round, asInt(reply["last_checked_round"]))
            }
            val end = call("team_stadium/all_race_end", scale = matchScale)
            settleTrial(end)
            return end
        }

        fun trials(): String {
            fun summary() = "Played $played · $wins " + if (wins == 1) "win" else "wins"
            try {
                val index = call("team_stadium/index")
                val termState = asInt(index["term_state"], 1)
                val raceStatus = asInt(index["race_status"])
                if (termState != 1) {
                    if (termState == 2 && raceStatus == 2) {
                        val settled = call("team_stadium/all_race_end")
                        val wasPending = pendingTrial
                        settleTrial(settled)
                        if (!wasPending) record("team_stadium", "Settled pending match")
                        return if (played > 0) summary() else "Settled pending match · Weekly tally"
                    }
                    return if (played > 0) summary() else "Weekly tally · skipped"
                }
                fun balance(vararg sources: Map<String, Any?>): Int {
                    for (source in sources) {
                        val value = asInt(asMap(source["rp_info"])?.get("current_rp"), -1)
                        if (value >= 0) return value
                    }
                    val fresh = reloadAccount()
                    val value = asInt(asMap(fresh["rp_info"])?.get("current_rp"), -1)
                    check(value >= 0) { "Could not verify remaining RP" }
                    if (value == 0) trialSnapshot = fresh
                    return value
                }
                var preSettled = false
                var rp = when (raceStatus) {
                    2 -> {
                        val settled = call("team_stadium/all_race_end")
                        val wasPending = pendingTrial
                        settleTrial(settled)
                        if (!wasPending) {
                            preSettled = true
                            record("team_stadium", "Settled pending match")
                        }
                        balance(settled)
                    }
                    1 -> {
                        call("team_stadium/decide_frame_order", mapOf("opponent_info" to EMPTY_TEAM_STADIUM_OPPONENT))
                        val start = call("team_stadium/start", mapOf("item_id_array" to emptyList<Int>()))
                        pendingTrial = true
                        val end = finishTrialRounds(start, 1.0)
                        balance(end, start)
                    }
                    else -> balance(index, account)
                }
                if (rp <= 0 && played == 0) return if (preSettled) "Settled pending match" else "No RP left"
                val strength = asInt(cfg["tt_opponent_strength"], 2)
                while (rp > 0 && !stopped) {
                    val matchScale = if (played > 0) 0.90 else 1.0
                    match = "Match ${played + 1} · $rp RP left"
                    val offers = call("team_stadium/opponent_list", streak = played, scale = matchScale)
                    val opponent = asList(offers["opponent_info_array"]).orEmpty().mapNotNull(::asMap)
                        .minWithOrNull(compareBy({ kotlin.math.abs(asInt(it["strength"], 2) - strength) },
                            { asInt(it["strength"], 2) })) ?: break
                    if (stopped) break
                    call("team_stadium/decide_frame_order", mapOf(
                        "opponent_info" to opponent,
                    ), streak = played, scale = matchScale)
                    val start = call("team_stadium/start", mapOf("item_id_array" to emptyList<Int>()), streak = played, scale = matchScale)
                    pendingTrial = true
                    val end = finishTrialRounds(start, matchScale)
                    rp = if (rp > 1) minOf(rp - 1, balance(end, start)) else 0
                    if (rp > 0 && !stopped) browsePause(1.5, 4.2)
                }
            } catch (e: StateRecoveryException) {
                if (e.code != 2800 && e.code != 919) throw e
                return if (played > 0) summary() else "Closed"
            }
            return summary()
        }

        private fun pendingLegendStage(pending: Map<String, Any?>, default: Int = -1): Int {
            pending["state"]?.let { return asInt(it, default) }
            asMap(pending["daily_legend_race_playing_info"])?.get("state")?.let { return asInt(it, default) }
            return default
        }

        private fun resumeLegendStart102(styleVal: Int): Boolean {
            val pending = call("daily_legend_race/resume")
            val stage = pendingLegendStage(pending, 0)
            val args = mapOf("running_style" to styleVal, "is_short" to 1)
            return when (stage) {
                1 -> {
                    call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()))
                    call("daily_legend_race/race_start", args)
                    true
                }
                2 -> {
                    call("daily_legend_race/race_start", args)
                    true
                }
                3, 4 -> true
                else -> false
            }
        }

        fun runRace(legend: Boolean): String {
            try {
                return playRace(legend)
            } catch (e: StateRecoveryException) {
                if ((!legend && e.code == 920) || (legend && (e.code == 958 || e.code == 2101))) return "Closed"
                throw e
            }
        }

        private fun playRace(legend: Boolean): String {
            fun currentVets(): List<Map<String, Any?>> =
                (asList(account["trained_chara_array"])?.takeIf { it.isNotEmpty() }
                    ?: asList(account["trained_chara"])
                    ?: asList(account["trained_chara_array"])).orEmpty().mapNotNull(::asMap)

            val type = if (legend) "daily_legend_race" else "daily_race"
            var settledPending = 0
            var pendingDetail = ""
            var playing = asMap(account["daily_legend_race_playing_info"])
            var index = if (legend && asInt(playing?.get("state")) != 0) null else try {
                call("$type/index")
            } catch (e: StateRecoveryException) {
                if (!legend || e.code != 102) throw e
                val fresh = reloadAccount()
                if (fresh.isNotEmpty() && !fresh.containsKey("daily_legend_race_playing_info")) {
                    account.remove("daily_legend_race_playing_info")
                }
                playing = asMap(account["daily_legend_race_playing_info"])
                null
            }
            if (index == null) {
                if (asInt(playing?.get("state")) != 0) {
                    val pending = call("daily_legend_race/resume")
                    val stage = pendingLegendStage(pending, -1)
                    if (stage == 1 || stage == 2) {
                        val nestedPlay = asMap(pending["daily_legend_race_playing_info"])
                        val runnerId = listOf(pending["trained_chara_id"], nestedPlay?.get("trained_chara_id"), playing?.get("trained_chara_id"))
                            .map { asLong(it) }.firstOrNull { it > 0L } ?: 0L
                        val runner = currentVets().firstOrNull { asLong(it["trained_chara_id"]) == runnerId }
                        val pStyle = styleFromRaw(asInt(runner?.get("running_style")))
                        if (stage == 1) {
                            call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()))
                        }
                        try {
                            call("daily_legend_race/race_start", mapOf("running_style" to pStyle, "is_short" to 1))
                        } catch (e: StateRecoveryException) {
                            if (e.code != 102 || !resumeLegendStart102(pStyle)) throw e
                        }
                    }
                    if (stage in 1..4) {
                        val result = call("daily_legend_race/replay_check")
                        settledPending = 1
                        val pRank = asInt(result["rank"], 0)
                        pendingDetail = if (pRank > 0) " · rank $pRank" else ""
                        if (itemAmount(168) <= 0) {
                            return "Finished pending race$pendingDetail"
                        }
                    } else {
                        check(stage == 0) { "Unfinished race. Finish it in-game." }
                    }
                }
                index = call("$type/index")
            }
            val vets = currentVets()
            var tickets = itemAmount(if (legend) 168 else 96)
            if (tickets <= 0) return if (settledPending > 0) "Finished pending race$pendingDetail" else "No tickets"
            val records = asList(index["${type}_record_array"]).orEmpty().mapNotNull(::asMap)
            val wanted = asInt(cfg["${type}_id"], if (legend) 0 else 4)
            if (!legend) {
                val id = wanted
                require(id in 1..8) { "Unknown daily course" }
                if (records.none { asInt(it["daily_race_id"]) == id && asInt(it["is_cleared"]) == 1 }) {
                    return "Selected race not cleared · tickets kept"
                }
                val distance = if (id <= 4) 1600 else 2000
                val racer = pickRacer(vets, "turf", distance) ?: error("No A/S racer for Turf ${distance}m")
                if (stopped) return "Stopped"
                val styleVal = resolveStyle(racer)
                var beforeTickets = tickets
                fun skipArgs(count: Int) = mapOf(
                    "daily_race_id" to id, "trained_chara_id" to racer["trained_chara_id"],
                    "race_skip_count" to count, "running_style" to styleVal, "client_own_num" to count,
                )
                try {
                    call("daily_race_skip/race_skip", skipArgs(tickets))
                } catch (e: StateRecoveryException) {
                    if (e.code == 102) {
                        val fresh = reloadAccount()
                        val remaining = findTicketBalance(fresh, 96)
                        when (remaining) {
                            0 -> {
                                client.itemMap[96] = 0
                                return "Used $tickets tickets · balance confirmed"
                            }
                            tickets -> if (!stopped) call("daily_race_skip/race_skip", skipArgs(tickets)) else return "Stopped"
                            else -> return "Ticket balance changed (102)"
                        }
                    } else if (e.code == 501 || e.code == 213) {
                        val fresh = reloadAccount()
                        val remaining = findTicketBalance(fresh, 96)
                        if (remaining < 0) throw e
                        client.itemMap[96] = remaining
                        if (remaining == 0) return "No tickets"
                        if (remaining == tickets) throw e
                        tickets = remaining
                        beforeTickets = tickets
                        if (!stopped) call("daily_race_skip/race_skip", skipArgs(tickets)) else return "Stopped"
                    } else {
                        throw e
                    }
                }
                if (itemAmount(96) >= beforeTickets) {
                    client.itemMap[96] = maxOf(0, beforeTickets - tickets)
                }
                return "Skipped race $id × $tickets"
            }
            val id = wanted.takeIf { it > 0 } ?: DEFAULT_LEGEND
            if (records.none { asInt(it["daily_legend_race_id"]) == id }) {
                return if (settledPending > 0) "Finished pending race$pendingDetail" else "Selected legend unavailable"
            }
            val race = legends.firstOrNull { asInt(it["id"]) == id } ?: error("Unknown legend course")
            val racer = pickRacer(vets, race["ground"].toString(), asInt(race["distance"]), asInt(race["chara_id"]))
                ?: return if (settledPending > 0) "Finished pending race$pendingDetail" else error("No eligible A/S racer")
            val styleVal = resolveStyle(racer)
            var runs = settledPending
            var detail = if (settledPending > 0) pendingDetail.removePrefix(" · ").ifEmpty { "settled" } else "Stopped"
            while (!stopped && (runs - settledPending) < tickets) {
                val beforeTickets = itemAmount(168)
                if (beforeTickets <= 0) break
                val runIdx = runs - settledPending
                val repeatScale = if (runIdx > 0) 0.84 else 1.0
                var resumedReady = false
                try {
                    call("daily_legend_race/race_entry", mapOf(
                        "daily_legend_race_id" to race["id"], "trained_chara_id" to racer["trained_chara_id"],
                    ), streak = runIdx, scale = repeatScale)
                } catch (e: StateRecoveryException) {
                    if (e.code != 102) throw e
                    check(resumeLegendStart102(styleVal)) { "Race entry unconfirmed (102)" }
                    resumedReady = true
                }
                if (!resumedReady) {
                    try {
                        call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()), streak = runIdx, scale = repeatScale)
                    } catch (e: StateRecoveryException) {
                        if (e.code != 102) throw e
                        check(resumeLegendStart102(styleVal)) { "Race preparation unconfirmed (102)" }
                        resumedReady = true
                    }
                }
                if (!resumedReady) {
                    val args = mapOf("running_style" to styleVal, "is_short" to 1)
                    try {
                        call("daily_legend_race/race_start", args, streak = runIdx, scale = repeatScale)
                    } catch (e: StateRecoveryException) {
                        if (e.code != 102) throw e
                        check(resumeLegendStart102(styleVal)) { "Race start unconfirmed (102)" }
                    }
                }
                val end = call("daily_legend_race/replay_check", streak = runIdx, scale = repeatScale)
                if (itemAmount(168) >= beforeTickets) {
                    client.itemMap[168] = maxOf(0, beforeTickets - 1)
                }
                runs++
                val r = asInt(end["rank"], 0)
                detail = if (r > 0) "rank $r" else "settled"
            }
            val prefix = if (settledPending > 0) "Finished pending race$pendingDetail · " else ""
            return "$prefix${race["name"]} × ${runs - settledPending} · $detail"
        }

        private fun styleFromRaw(raw: Int): Int = when {
            raw == 5 -> 1
            raw in 1..4 -> raw
            else -> 2
        }

        private fun resolveStyle(racer: Map<String, Any?>): Int {
            val override = asInt(cfg["running_style"], 0)
            val raw = if (override > 0) override else asInt(racer["running_style"], 2)
            return styleFromRaw(raw)
        }
    }
}

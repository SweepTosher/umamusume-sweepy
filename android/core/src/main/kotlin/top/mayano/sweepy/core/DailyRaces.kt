package top.mayano.sweepy.core

import top.mayano.sweepy.core.JsonCodec.asLong
import top.mayano.sweepy.core.JsonCodec.asInt
import top.mayano.sweepy.core.JsonCodec.asList
import top.mayano.sweepy.core.JsonCodec.asMap

internal fun pickRacer(veterans: List<Map<String, Any?>>, ground: String, distance: Int, opponentId: Int = 0): Map<String, Any?>? {
    val category = when {
        distance < 1600 -> "short"
        distance < 2000 -> "mile"
        distance < 2500 -> "middle"
        else -> "long"
    }
    return veterans.filter {
        val charaId = (asInt(it["card_id"]) / 100).takeIf { id -> id > 0 } ?: asInt(it["chara_id"])
        (opponentId == 0 || (charaId > 0 && charaId != opponentId)) &&
            (JsonCodec.asLongOrNull(it["trained_chara_id"]) ?: 0) > 0 &&
            asInt(it["proper_ground_$ground"]) in 7..8 && asInt(it["proper_distance_$category"]) in 7..8
    }.maxWithOrNull(compareBy({ asInt(it["rank_score"]) }, { JsonCodec.asLongOrNull(it["trained_chara_id"]) }))
}

internal class DailyRaces(assets: AssetSource, private val onRunningChanged: (Boolean) -> Unit = {}) {
    val legends by lazy {
        asList(JsonCodec.decodeAny(assets.readText("daily_legends.json") ?: "[]")).orEmpty().mapNotNull(::asMap)
    }
    val tasks = listOf("daily_races", "daily_legend_race", "club", "team_stadium")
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

    @Synchronized fun snapshot() = mapOf(
        "running" to running, "status" to status, "last_action" to action,
        "results" to results.toMap(), "error" to error,
        "step" to step, "match" to match, "delay_sec" to delay / 1000.0,
        "step_sec" to if (running) (System.nanoTime() - stepStarted) / 1e9 else 0.0,
        "elapsed_sec" to ((if (running) System.nanoTime() else ended) - started) / 1e9,
    )

    fun stop() { stopped = true }

    @Synchronized fun start(
        client: UmaClient, account: Map<String, Any?>, cfg: Map<String, Any?>, requested: Any?,
        onAccountRefresh: (Map<String, Any?>) -> Unit,
    ) {
        check(!running) { "Daily tasks already running" }
        val humanize = cfg["humanize_timings"] != false
        client.timing?.beginRun("dailies")
        val selected = client.timing?.orderTasks(
            tasks.filter { requested == "all" || it in asList(requested).orEmpty() },
            humanize = humanize,
        ) ?: tasks.filter { requested == "all" || it in asList(requested).orEmpty() }
        require(selected.isNotEmpty()) { "Select a task" }
        val session = DailySession(client, cfg, LinkedHashMap(StateStripper.unwrapData(account)))
        results.clear()
        error = null
        action = ""
        started = System.nanoTime()
        stepStarted = started
        step = ""
        match = ""
        delay = 0
        stopped = false
        status = "running"
        running = true
        onRunningChanged(true)
        kotlin.concurrent.thread(name = "DailyRaces") {
            try {
                for ((idx, task) in selected.withIndex()) {
                    if (stopped) break
                    session.trialSnapshot = null
                    if (idx > 0) {
                        session.browsePause(1.35, 4.2)
                        if (stopped) break
                    }
                    synchronized(this) {
                        action = when (task) {
                            "club" -> "Club shoes"
                            "team_stadium" -> "Team Trials"
                            "daily_races" -> "Daily races"
                            else -> "Legend race"
                        }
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
                        if (stopped) return@thread
                        val err = result.exceptionOrNull() as? StateRecoveryException
                        if (err == null) break
                        if (err.recovery == "abort" || err.ambiguous || err.code in UmaClient.TERMINAL_RESULT_CODES) {
                            stopQueue = true
                            break
                        }
                        if (err.code !in setOf(201, 202, 217, 709, 1503)) break
                        if (taskTry > 0 || err.endpoint == "load/index" || err.endpoint == "tool/start_session") {
                            stopQueue = true
                            break
                        }
                        session.errorRetryPause(if (err.code == 1503) "day_change" else "session", 0)
                        if (stopped) break
                        try {
                            val fresh = StateStripper.unwrapData(client.login(maxRetries = 0, readInfo = false))
                            session.account.clear()
                            session.account.putAll(fresh)
                        } catch (e: Exception) {
                            result = Result.failure(e)
                            stopQueue = true
                            break
                        }
                    }
                    if (stopped) break
                    synchronized(this) {
                        val summary = result.getOrElse {
                            if (it is StateRecoveryException && it.code == 102) when (it.endpoint) {
                                "daily_legend_race/index" -> "Legend list unavailable (102). No race entered."
                                "daily_legend_race/resume" -> "Could not resume the pending race (102)."
                                "daily_legend_race/race_start" -> "Legend race start failed (102). Check the pending race."
                                else -> "Game server error (102)."
                            } else it.message ?: "Task failed"
                        }
                        results[task] = mapOf("ok" to (result.isSuccess && !(task == "club" && session.donationRejected)), "summary" to summary)
                    }
                    if (stopQueue) result.getOrThrow()
                }
                if (!stopped) {
                    synchronized(this) {
                        action = "Refreshing account"
                        step = "load/index"
                        stepStarted = System.nanoTime()
                        delay = 0
                        match = ""
                    }
                    val fresh = session.trialSnapshot ?: run {
                        session.browsePause(0.8, 1.9)
                        if (stopped) return@thread
                        StateStripper.unwrapData(client.refreshAccount())
                    }
                    check(fresh.isNotEmpty()) { "Account refresh failed" }
                    if (!stopped) onAccountRefresh(fresh)
                }
            } catch (e: Exception) {
                if (!stopped) synchronized(this) { error = e.message ?: "Daily tasks failed" }
            } finally {
                synchronized(this) {
                    status = if (stopped) "stopped" else if (error != null) "error" else "finished"
                    action = ""
                    ended = System.nanoTime()
                    running = false
                }
                onRunningChanged(false)
            }
        }
    }

    private inner class DailySession(
        val client: UmaClient,
        val cfg: Map<String, Any?>,
        val account: LinkedHashMap<String, Any?>,
    ) {
        var trialSnapshot: Map<String, Any?>? = null

        private fun reloadAccount(): Map<String, Any?> {
            waitForEndpoint("load/index")
            return StateStripper.unwrapData(client.refreshAccount())
        }

        private fun sleepInterruptible(waitMs: Long) {
            if (waitMs <= 0L) return
            val endMs = (System.nanoTime() / 1_000_000L) + waitMs
            while (!stopped) {
                val rem = endMs - (System.nanoTime() / 1_000_000L)
                if (rem <= 0L) break
                Thread.sleep(minOf(50L, rem))
            }
        }

        fun errorRetryPause(kind: String = "day_change", attempt: Int = 0) {
            val humanize = cfg["humanize_timings"] != false
            val waitMs = client.timing?.sampleErrorRetryDelayMs(kind, attempt, ignoreDisabled = humanize)
                ?: if (humanize) 2500L else 500L
            val clamped = waitMs.coerceIn(250L, 22_000L)
            synchronized(this@DailyRaces) {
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
            synchronized(this@DailyRaces) {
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
            synchronized(this@DailyRaces) {
                step = endpoint
                stepStarted = System.nanoTime()
                delay = waitMs
            }
            sleepInterruptible(waitMs)
            check(!stopped) { "Stopped" }
        }

        var donationRejected = false

        fun club(): String {
            val circle = asMap(account["circle_data"]) ?: return "Not in a club"
            val member = asMap(circle["circle_user"])
            if (asMap(circle["circle_info"]).isNullOrEmpty() && asLong(member?.get("circle_id")) <= 0 &&
                asLong(circle["circle_id"]) <= 0) return "Not in a club"
            val room = call("circle/room_enter")
            var used = asInt(room["daily_donated_count"])
            var receivedAny = false
            try {
                val received = call("circle_item_request/receive")
                if (asList(received["circle_item_donate_array"]).orEmpty().isNotEmpty()) receivedAny = true
            } catch (e: StateRecoveryException) {
                if (e.code != 5022 && e.code != 5026) throw e
            }
            var syncedStock = false
            if (receivedAny) {
                reloadAccount()
                syncedStock = true
            }
            val me = client.viewerId
            check(me > 0) { "Missing club member ID" }
            val given = mutableSetOf<Long>()
            val totals = mutableMapOf<Long, Int>()
            for (donation in asList(room["circle_item_donate_array"]).orEmpty().mapNotNull(::asMap)) {
                val id = asLong(donation["request_id"])
                totals[id] = (totals[id] ?: 0) + asInt(donation["item_num"])
                if (asLong(donation["viewer_id"]) == me) given.add(id)
            }
            val stock = client.itemMap.toMutableMap()
            val shoes = mapOf(1 to "Sprint", 4 to "Mile", 7 to "Medium", 10 to "Long", 13 to "Dirt")
            val now = java.time.LocalDateTime.now(java.time.ZoneOffset.UTC)
                .truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString().replace('T', ' ')
            val requests = asList(room["circle_item_request_array"]).orEmpty().mapNotNull(::asMap)
            val own = requests.any {
                val end = it["end_time"]?.toString().orEmpty()
                asLong(it["viewer_id"]) == me && asInt(it["received"]) == 0 && (end.isEmpty() || end > now)
            }
            var sent = 0
            var note = ""
            var donateStreak = 0
            for (row in requests) {
                if (stopped) return "Stopped"
                val end = row["end_time"]?.toString().orEmpty()
                if (asInt(row["received"]) != 0 || (end.isNotEmpty() && end <= now)) continue
                if (asLong(row["viewer_id"]) == me) continue
                val id = asLong(row["request_id"] ?: row["id"])
                val item = asInt(row["item_id"])
                if (used >= 10 || id <= 0 || id in given || item !in shoes) continue
                var count = minOf(2, stock[item] ?: 0, 10 - (totals[id] ?: 0))
                if (count <= 0) continue
                val curStreak = donateStreak++
                try {
                    val reply = call("circle_item_request/donate", mapOf(
                        "request_id" to id, "item_num" to count, "client_own_num" to stock.getValue(item),
                    ), streak = curStreak)
                    used = maxOf(used + 1, asInt(reply["daily_donated_count"]))
                    given.add(id)
                    stock[item] = maxOf(0, stock.getValue(item) - count)
                    client.itemMap[item] = stock.getValue(item)
                    sent += count
                } catch (e: StateRecoveryException) {
                    if (e.code in listOf(5020, 5021, 5026)) continue
                    if (e.code == 501) {
                        var retried = false
                        if (!syncedStock) {
                            val oldOwn = stock.getValue(item)
                            reloadAccount()
                            syncedStock = true
                            for (shoeId in shoes.keys) {
                                client.itemMap[shoeId]?.let { stock[shoeId] = it }
                            }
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
                                    if (retryEx.code in listOf(5020, 5021, 5026)) continue
                                    if (retryEx.code != 501) throw retryEx
                                }
                            }
                        }
                        if (!retried) {
                            note = " · Donation rejected (501)"
                            donationRejected = true
                            break
                        }
                        continue
                    }
                    if (e.code != 208) throw e
                    val fresh = call("circle/room_enter")
                    val confirmed = asList(fresh["circle_item_donate_array"]).orEmpty().mapNotNull(::asMap)
                        .filter { asLong(it["viewer_id"]) == me && asLong(it["request_id"]) == id }
                        .sumOf { asInt(it["item_num"]) }
                    used = maxOf(used + (if (confirmed > 0) 1 else 0), asInt(fresh["daily_donated_count"]))
                    if (confirmed == 0) {
                        donationRejected = true
                        note = " · Donation unconfirmed (208)"
                        break
                    }
                    sent += confirmed
                    given.add(id)
                    stock[item] = maxOf(0, stock.getValue(item) - confirmed)
                    client.itemMap[item] = stock.getValue(item)
                }
            }
            val summary = "Donated $sent · $used/10 today$note"
            val cooldown = (member?.get("item_request_end_time") ?: room["item_request_end_time"])?.toString().orEmpty()
            if (own || cooldown > now || stopped) return summary
            val shoe = asInt(cfg["club_shoe_id"], 1)
            return try {
                call("circle_chat/send_item_request", mapOf("item_id" to shoe))
                "$summary · Requested ${shoes[shoe]} shoes"
            } catch (e: StateRecoveryException) {
                if (e.code != 5020 && e.code != 5026) throw e
                "$summary · Request unavailable"
            }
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

        fun trials(): String {
            fun summary() = "Played $played · $wins " + if (wins == 1) "win" else "wins"
            try {
                val index = call("team_stadium/index")
                if (asInt(index["term_state"], 1) != 1) return if (played > 0) summary() else "Weekly tally · skipped"
                fun balance(vararg sources: Map<String, Any?>): Int {
                    for (source in sources) {
                        val value = asInt(asMap(source["rp_info"])?.get("current_rp"), -1)
                        if (value >= 0) return value
                    }
                    val fresh = reloadAccount()
                    val value = asInt(asMap(fresh["rp_info"])?.get("current_rp"), -1)
                    if (value <= 0) trialSnapshot = fresh
                    check(value >= 0) { "Could not verify remaining RP" }
                    return value
                }
                var rp = if (asInt(index["race_status"]) == 2) {
                    val settled = call("team_stadium/all_race_end")
                    settleTrial(settled)
                    balance(settled)
                } else {
                    balance(index, account)
                }
                if (rp <= 0 && played == 0) return "No RP left"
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
                    var checked = maxOf(0, asInt(start["last_checked_round"]))
                    val rounds = asList(start["race_result_array"]).orEmpty().mapIndexedNotNull { idx, row ->
                        asMap(row)?.let { if ("round" in it) asInt(it["round"]) else idx + 1 }
                    }.toSortedSet()
                    for (round in rounds) {
                        if (round <= checked || round > 5) continue
                        match = "Match ${played + 1} · Round $round"
                        val reply = call("team_stadium/replay_check", mapOf("round" to round), streak = round - 1, scale = matchScale)
                        checked = maxOf(round, asInt(reply["last_checked_round"]))
                    }
                    val end = call("team_stadium/all_race_end", scale = matchScale)
                    settleTrial(end)
                    rp = if (rp > 1) minOf(rp - 1, balance(end, start)) else 0
                    if (rp > 0 && !stopped) browsePause(1.5, 4.2)
                }
            } catch (e: StateRecoveryException) {
                if (e.code != 2800 && e.code != 919) throw e
                return if (played > 0) summary() else "Team Trials closed"
            }
            return summary()
        }

        fun runRace(legend: Boolean): String {
            val vets = asList(account["trained_chara_array"] ?: account["trained_chara"]).orEmpty().mapNotNull(::asMap)
            val type = if (legend) "daily_legend_race" else "daily_race"
            var settledPending = 0
            var pendingDetail = ""
            var playing = asMap(account["daily_legend_race_playing_info"])
            var index = if (legend && asInt(playing?.get("state")) != 0) null else try {
                call("$type/index")
            } catch (e: StateRecoveryException) {
                if (!legend || e.code != 102) throw e
                val fresh = reloadAccount()
                playing = asMap(fresh["daily_legend_race_playing_info"])
                null
            }
            if (index == null) {
                if (asInt(playing?.get("state")) != 0) {
                    val stage = asInt(call("daily_legend_race/resume")["state"], -1)
                    if (stage == 1 || stage == 2) {
                        val runnerId = asLong(playing?.get("trained_chara_id"))
                        val runner = vets.firstOrNull { asLong(it["trained_chara_id"]) == runnerId }
                        if (stage == 1) {
                            call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()))
                        }
                        call("daily_legend_race/race_start", mapOf("running_style" to style(runner.orEmpty()), "is_short" to 1))
                    }
                    if (stage in 1..4) {
                        val result = call("daily_legend_race/replay_check")
                        settledPending = 1
                        pendingDetail = result["rank"]?.let { " · rank $it" } ?: ""
                        if ((client.itemMap[168] ?: 0) <= 0) {
                            return "Finished pending Legend Race$pendingDetail"
                        }
                    } else {
                        check(stage == 0) { "Unfinished Legend Race. Finish it in game." }
                    }
                }
                index = call("$type/index")
            }
            val tickets = client.itemMap[if (legend) 168 else 96] ?: 0
            if (tickets <= 0) return if (settledPending > 0) "Finished pending Legend Race$pendingDetail" else "No tickets"
            val records = asList(index["${type}_record_array"]).orEmpty().mapNotNull(::asMap)
            val wanted = asInt(cfg["${type}_id"], if (legend) 0 else 4)
            if (!legend) {
                val id = wanted
                require(id in 1..8) { "Unknown daily course" }
                if (records.none { asInt(it["daily_race_id"]) == id && asInt(it["is_cleared"]) == 1 }) {
                    return "Selected daily race not cleared · tickets kept"
                }
                val distance = if (id <= 4) 1600 else 2000
                val racer = pickRacer(vets, "turf", distance) ?: error("No A/S racer for Turf ${distance}m")
                if (stopped) return "Stopped"
                val args = mapOf(
                    "daily_race_id" to id, "trained_chara_id" to racer["trained_chara_id"],
                    "race_skip_count" to tickets, "running_style" to style(racer), "client_own_num" to tickets,
                )
                try {
                    call("daily_race_skip/race_skip", args)
                } catch (e: StateRecoveryException) {
                    if (e.code != 102) throw e
                    val fresh = reloadAccount()
                    val items = asList(fresh["user_item"] ?: fresh["user_item_array"] ?: fresh["item_list"])
                    val ticket = items.orEmpty().mapNotNull(::asMap).firstOrNull { asInt(it["item_id"]) == 96 }
                    when (asInt(ticket?.get("number"), -1)) {
                        0 -> return "Used $tickets tickets · balance confirmed"
                        tickets -> if (!stopped) call("daily_race_skip/race_skip", args) else return "Stopped"
                        else -> throw e
                    }
                }
                return "Skipped race $id × $tickets"
            }
            val id = wanted.takeIf { it > 0 } ?: DEFAULT_LEGEND
            if (records.none { asInt(it["daily_legend_race_id"]) == id }) {
                return if (settledPending > 0) "Finished pending Legend Race$pendingDetail" else "Selected legend unavailable"
            }
            val race = legends.firstOrNull { asInt(it["id"]) == id } ?: error("Unknown legend course")
            val racer = pickRacer(vets, race["ground"].toString(), asInt(race["distance"]), asInt(race["chara_id"]))
                ?: return if (settledPending > 0) "Finished pending Legend Race$pendingDetail" else error("No eligible A/S racer other than the Legend opponent")
            var runs = settledPending
            var detail = if (settledPending > 0) pendingDetail.removePrefix(" · ").ifEmpty { "settled" } else "Stopped"
            while (!stopped && (runs - settledPending) < tickets && (client.itemMap[168] ?: 0) > 0) {
                val runIdx = runs - settledPending
                val repeatScale = if (runIdx > 0) 0.84 else 1.0
                call("daily_legend_race/race_entry", mapOf(
                    "daily_legend_race_id" to race["id"], "trained_chara_id" to racer["trained_chara_id"],
                ), streak = runIdx, scale = repeatScale)
                call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()), streak = runIdx, scale = repeatScale)
                val args = mapOf("running_style" to style(racer), "is_short" to 1)
                try {
                    call("daily_legend_race/race_start", args, streak = runIdx, scale = repeatScale)
                } catch (e: StateRecoveryException) {
                    if (e.code != 102) throw e
                    when (asInt(call("daily_legend_race/resume")["state"])) {
                        1 -> {
                            call("daily_legend_race/reflect_item_effect", mapOf("item_id_array" to emptyList<Int>()))
                            call("daily_legend_race/race_start", args)
                        }
                        2 -> call("daily_legend_race/race_start", args)
                        3, 4 -> Unit
                        else -> throw e
                    }
                }
                val end = call("daily_legend_race/replay_check", streak = runIdx, scale = repeatScale)
                runs++
                detail = end["rank"]?.let { "rank $it" } ?: "settled"
            }
            val prefix = if (settledPending > 0) "Finished pending race$pendingDetail · " else ""
            return "$prefix${race["name"]} × ${runs - settledPending} · $detail"
        }

        private fun style(racer: Map<String, Any?>) = asInt(racer["running_style"]).takeIf { it in 1..4 } ?: 2
    }
}

package top.mayano.sweepy.core

import java.time.LocalDate
import java.time.ZoneOffset

internal data class AccountSnapshot(
    val raw: LinkedHashMap<String, Any?>,
    val dashboard: LinkedHashMap<String, Any?>,
    val loadedAtMs: Long = System.nanoTime() / 1_000_000L,
    val utcDay: String = LocalDate.now(ZoneOffset.UTC).toString(),
    val rosterSession: String = java.util.UUID.randomUUID().toString(),
    val careerRaw: LinkedHashMap<String, Any?>? = null,
) {
    fun update(
        catalog: Catalog,
        data: Map<String, Any?>,
        careerData: Map<String, Any?>? = null,
        partial: Boolean = false,
        refreshed: Boolean = false,
    ): AccountSnapshot {
        val latest = if (partial) LinkedHashMap(raw).apply {
            remove("single_mode_chara_light")
            remove("single_mode_chara")
            if ("trained_chara_array" in data || "trained_chara" in data) {
                remove("trained_chara")
                remove("trained_chara_array")
            }
            putAll(data)
        } else LinkedHashMap(data)

        val missingRoster = "trained_chara_array" !in latest && "trained_chara" !in latest
        if (missingRoster) {
            val roster = raw["trained_chara_array"] ?: raw["trained_chara"]
            if (roster is List<*>) latest["trained_chara_array"] = roster
        }
        val keep = when {
            "user_info" !in latest -> ACCOUNT_PROTECTION_KEYS
            missingRoster -> ROSTER_PROTECTION_KEYS
            else -> listOf("room_match_entry_chara_id_array")
        }
        for (key in keep) {
            if (key !in latest && key in raw) latest[key] = raw[key]
        }
        val nextDash = catalog.formatAccountStatus(latest, careerData)
        val prevCar = JsonCodec.asMap(dashboard["career"])
        val nextCar = JsonCodec.asMutableMap(nextDash["career"])
        val sameCareer = prevCar != null && nextCar != null &&
            JsonCodec.asLong(prevCar["single_mode_chara_id"]) > 0 &&
            prevCar["single_mode_chara_id"] == nextCar["single_mode_chara_id"]
        if (sameCareer && prevCar != null && nextCar != null) {
            val keys = mutableListOf("aptitudes", "race_history", "support_card_ids", "won_g1s")
            if (JsonCodec.asInt(nextCar["chara_id"], 0) <= 0) {
                keys.add("mandatory_turns")
            }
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
        val nextCareerRaw = careerData?.let { LinkedHashMap(it) }
            ?: if (sameCareer && prevCar != null && nextCar != null && prevCar["turn"] == nextCar["turn"]) careerRaw else null
        return if (refreshed) AccountSnapshot(latest, nextDash, rosterSession = rosterSession, careerRaw = nextCareerRaw)
        else copy(raw = latest, dashboard = nextDash, careerRaw = nextCareerRaw)
    }

    fun reformatForCatalog(catalog: Catalog): AccountSnapshot {
        val nextDash = catalog.formatAccountStatus(raw, careerRaw)
        val prevCar = JsonCodec.asMap(dashboard["career"])
        val nextCar = JsonCodec.asMutableMap(nextDash["career"])
        if (prevCar != null && nextCar != null &&
            JsonCodec.asLong(prevCar["single_mode_chara_id"]) > 0 &&
            prevCar["single_mode_chara_id"] == nextCar["single_mode_chara_id"]
        ) {
            val prevTurn = JsonCodec.asInt(prevCar["turn"], 0)
            val nextTurn = JsonCodec.asInt(nextCar["turn"], 0)
            val keys = mutableListOf("aptitudes", "race_history", "support_card_ids")
            if (careerRaw == null) {
                keys.add("won_g1s")
                val priorWins = JsonCodec.asList(prevCar["parent_g1_wins"])
                nextCar["parent_g1_wins"] = JsonCodec.asList(nextCar["parent_g1_wins"]).orEmpty()
                    .mapIndexed { i, wins -> wins ?: priorWins?.getOrNull(i) }
                if (JsonCodec.asInt(nextCar["fans"], 0) == 0 && JsonCodec.asInt(prevCar["fans"], 0) > 0) {
                    nextCar["fans"] = prevCar["fans"]
                }
            }
            if (prevTurn > nextTurn) {
                nextCar["turn"] = prevCar["turn"]
                if (JsonCodec.asInt(prevCar["fans"], 0) > JsonCodec.asInt(nextCar["fans"], 0)) {
                    nextCar["fans"] = prevCar["fans"]
                }
            }
            if (prevTurn >= nextTurn) {
                keys.add("gm")
                JsonCodec.asMap(prevCar["stats"])?.let { stats ->
                    nextCar["stats"] = stats + JsonCodec.asMap(nextCar["stats"]).orEmpty()
                }
            }
            for (key in keys) {
                if (key !in nextCar && key in prevCar) nextCar[key] = prevCar[key]
            }
        }
        return copy(dashboard = nextDash)
    }

    fun withRoster(
        rows: List<Map<String, Any?>>,
        data: Map<String, Any?> = emptyMap(),
    ): AccountSnapshot {
        val merged = LinkedHashMap(raw)
        merged["trained_chara_array"] = rows
        if ("trained_chara" in merged) merged["trained_chara"] = rows
        for (key in ROSTER_PROTECTION_KEYS) {
            if (data[key] is List<*>) merged[key] = data[key]
        }
        return copy(raw = merged)
    }

    fun currentRunner(snap: LinkedHashMap<String, Any?>): LinkedHashMap<String, Any?> {
        val career = JsonCodec.asMap(dashboard["career"])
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

    fun render(runnerSnap: Map<String, Any?>): LinkedHashMap<String, Any?> {
        val dash = LinkedHashMap(dashboard)
        val career = JsonCodec.asMap(dash["career"])?.let { LinkedHashMap(it) }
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
        return dash
    }

    private companion object {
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
    }
}

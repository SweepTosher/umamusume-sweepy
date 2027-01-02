package top.mayano.sweepy.core

import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

interface AssetSource {
    fun readBytes(relativePath: String): ByteArray?
    fun readText(relativePath: String): String? = readBytes(relativePath)?.toString(Charsets.UTF_8)
}

object UmaDumpExport {
    const val FINAL_CAREER_TURN = 78

    private val REQUIRED_NUMBER_FIELDS = listOf(
        "card_id", "speed", "stamina", "power", "guts", "wiz", "motivation", "skill_point",
        "race_running_style", "proper_distance_short", "proper_distance_mile",
        "proper_distance_middle", "proper_distance_long", "proper_running_style_nige",
        "proper_running_style_senko", "proper_running_style_sashi", "proper_running_style_oikomi",
        "proper_ground_turf", "proper_ground_dirt",
    )
    private val OPTIONAL_NUMBER_FIELDS = listOf("fans", "talent_level", "turn", "single_mode_chara_id", "scenario_id")
    private val SKILL_FIELDS = listOf("skill_id", "level")
    private val HINT_FIELDS = listOf("group_id", "rarity", "level")
    private val UNSAFE_RE = Regex("[<>:\"/\\\\|?*\\x00-\\x1F]")
    private val SPACE_RE = Regex("\\s+")
    private val TS_FMT = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")

    fun isFinalTurn(chara: Map<String, Any?>?): Boolean {
        val turn = JsonCodec.asLongOrNull(chara?.get("turn")) ?: return false
        return turn >= FINAL_CAREER_TURN
    }

    private fun extractRows(values: Any?, fields: List<String>): List<LinkedHashMap<String, Long>>? {
        val list = JsonCodec.asList(values) ?: return null
        val rows = mutableListOf<LinkedHashMap<String, Long>>()
        for (item in list) {
            val m = JsonCodec.asMap(item) ?: return null
            val row = LinkedHashMap<String, Long>()
            for (f in fields) {
                val num = JsonCodec.asLongOrNull(m[f]) ?: return null
                row[f] = num
            }
            rows.add(row)
        }
        return rows
    }

    fun buildFinalTurnPayload(state: Map<String, Any?>?): LinkedHashMap<String, Any?>? {
        if (state == null) return null
        val chara = JsonCodec.asMap(state["chara_info"]) ?: return null
        val info = LinkedHashMap<String, Any?>()
        for (f in REQUIRED_NUMBER_FIELDS) {
            val num = JsonCodec.asLongOrNull(chara[f]) ?: return null
            info[f] = num
        }
        val skills = extractRows(chara["skill_array"], SKILL_FIELDS) ?: return null
        info["skill_array"] = skills
        val tips = extractRows(chara["skill_tips_array"] ?: emptyList<Any?>(), HINT_FIELDS) ?: return null
        info["skill_tips_array"] = tips
        for (f in OPTIONAL_NUMBER_FIELDS) {
            JsonCodec.asLongOrNull(chara[f])?.let { info[f] = it }
        }
        return linkedMapOf("chara_info" to info)
    }

    private val PRIVATE_KEY_MARKERS = listOf(
        "authkey", "sessionticket", "deviceid", "udid", "steamid", "accesstoken", "refreshtoken",
    )
    private val PRIVATE_EXACT_KEYS = setOf(
        "auth_key", "session_ticket", "device_id", "udid", "steam_id", "access_token", "refresh_token", "adid",
    )

    private fun scrubSecrets(value: Any?): Any? = when (value) {
        is Map<*, *> -> {
            val out = LinkedHashMap<String, Any?>()
            for ((k, v) in value) {
                val ks = k?.toString() ?: continue
                val kl = ks.lowercase()
                val compact = kl.replace("_", "").replace("-", "")
                if (kl in PRIVATE_EXACT_KEYS || PRIVATE_KEY_MARKERS.any { it in compact }) continue
                out[ks] = scrubSecrets(v)
            }
            out
        }
        is List<*> -> value.map { scrubSecrets(it) }
        else -> value
    }

    fun buildVeteransExport(rawAccount: Map<String, Any?>?): List<LinkedHashMap<String, Any?>> {
        val data = JsonCodec.asMap(rawAccount?.get("data")) ?: rawAccount ?: emptyMap()
        val rawVets = JsonCodec.asList(data["trained_chara_array"] ?: data["trained_chara"]).orEmpty()
        val accountVid = JsonCodec.asLong(JsonCodec.asMap(data["user_info"])?.get("viewer_id"), 0L)
        val favByTid = HashMap<Long, Pair<Int, String>>()
        for (item in JsonCodec.asList(data["trained_chara_favorite_array"]).orEmpty()) {
            val fav = JsonCodec.asMap(item) ?: continue
            val ftid = JsonCodec.asLong(fav["trained_chara_id"], 0L)
            if (ftid <= 0L) continue
            val iconType = JsonCodec.asInt(fav["icon_type"] ?: fav["type"], 0)
            val memo = fav["memo"]?.toString() ?: ""
            favByTid[ftid] = iconType to memo
        }
        val out = ArrayList<LinkedHashMap<String, Any?>>()
        for (item in rawVets) {
            val vet = JsonCodec.asMap(item) ?: continue
            val tid = JsonCodec.asLong(vet["trained_chara_id"], 0L)
            if (tid <= 0L) continue
            if (JsonCodec.asLongOrNull(vet["is_saved"]) == 0L) continue
            val ownerVid = JsonCodec.asLong(vet["owner_viewer_id"], 0L)
            val vetVid = JsonCodec.asLong(vet["viewer_id"], 0L).takeIf { it > 0L } ?: accountVid
            if (ownerVid > 0L && vetVid > 0L && ownerVid != vetVid) continue
            @Suppress("UNCHECKED_CAST")
            val cleaned = scrubSecrets(vet) as? LinkedHashMap<String, Any?> ?: continue
            favByTid[tid]?.let { (iconType, memo) ->
                if (!cleaned.containsKey("icon_type")) cleaned["icon_type"] = iconType
                if (!cleaned.containsKey("memo")) cleaned["memo"] = memo
            }
            out.add(cleaned)
        }
        return out
    }

    fun exportFilename(
        chara: Map<String, Any?>?,
        name: String? = null,
        moment: LocalDateTime = LocalDateTime.now(),
        suffix: String = "",
    ): String {
        val label = name ?: chara?.get("name")?.toString()
        val cardId = JsonCodec.asLongOrNull(chara?.get("card_id"))
        val fallback = if (cardId != null) "card_$cardId" else "umadump"
        val cleaned = SPACE_RE.replace(UNSAFE_RE.replace(label ?: "", "").trim(), "_")
            .trim('.', '_')
            .take(80)
            .ifEmpty { fallback }
        val suf = if (suffix.isNotEmpty()) "_${SPACE_RE.replace(UNSAFE_RE.replace(suffix, "").trim(), "_").trim('.', '_')}" else ""
        return "${cleaned}${suf}_${moment.format(TS_FMT)}.json"
    }
}

internal fun selectedRental(src: Map<String, Any?>, viewer: Long, tid: Long): Map<String, Any?>? {
    if (viewer <= 0 || tid <= 0) return null
    for (field in listOf("succession_trained_chara_data", "event_succession_trained_chara_data")) {
        val section = JsonCodec.asMap(src[field])
        val pool = section?.get("succession_trained_chara_array") ?: section?.get("trained_chara_array")
            ?: section?.get("trained_chara") ?: src[field]
        for (item in JsonCodec.asList(pool).orEmpty()) {
            val row = JsonCodec.asMap(item) ?: continue
            val vet = JsonCodec.asMap(row["trained_chara"]) ?: row
            val owner = JsonCodec.asLong(vet["viewer_id"]).takeIf { it > 0 } ?: JsonCodec.asLong(row["viewer_id"])
            if (owner == viewer && JsonCodec.asLong(vet["trained_chara_id"]) == tid && vet["win_saddle_id_array"] is List<*>) {
                return mapOf("viewer_id" to viewer, "trained_chara_id" to tid, "win_saddle_id_array" to vet["win_saddle_id_array"])
            }
        }
    }
    return null
}

class Catalog(assets: AssetSource) {
    val charaNames: Map<String, String>
    val cmPresets: List<Map<String, Any?>>
    val cmCourses: List<Map<String, Any?>>
    val parentRaw: Map<String, Any?>
    private val parentCharaRoutes: Map<String, Map<String, Any?>>
    private val parentBannerRaceIds: List<Int>
    private val parentValidTurnPrograms: Map<Int, Set<Int>>
    val skillShop: SkillShop?
    val skillEvoTable: Map<String, Any?>?
    val dailyLegends: List<Map<String, Any?>>
    private val lineagePoints: Map<Int, Int>
    private val lineageGroups: Map<Int, Set<Int>>
    private val lineageG1Groups: Map<Int, Int>

    internal val hasLineageTables: Boolean
        get() = lineagePoints.isNotEmpty() && lineageGroups.isNotEmpty()

    init {
        val namesRaw = assets.readText("data/chara_names.json")?.let {
            runCatching { JsonCodec.decodeMap(it) }.getOrNull()
        } ?: emptyMap()
        charaNames = namesRaw.entries.associate { it.key to (it.value?.toString() ?: "") }

        val cmRaw = assets.readText("data/cm_courses.json")?.let {
            runCatching { JsonCodec.decodeMap(it) }.getOrNull()
        } ?: emptyMap()
        val presetsList = (JsonCodec.asList(cmRaw["presets"]) ?: emptyList())
            .mapNotNull { JsonCodec.asMap(it) }
        cmPresets = presetsList.ifEmpty { DEFAULT_PRESETS }
        val coursesList = (JsonCodec.asList(cmRaw["courses"]) ?: emptyList())
            .mapNotNull { JsonCodec.asMap(it) }
        cmCourses = coursesList.ifEmpty { cmPresets }

        parentRaw = assets.readText("data/parent_races.json")?.let {
            runCatching { JsonCodec.decodeMap(it) }.getOrNull()
        } ?: emptyMap()
        val routesObj = JsonCodec.asMap(parentRaw["chara_routes"])
        parentCharaRoutes = routesObj?.entries
            ?.mapNotNull { (k, v) -> JsonCodec.asMap(v)?.let { k to LinkedHashMap(it) } }
            ?.toMap()
            ?: emptyMap()
        parentBannerRaceIds = (JsonCodec.asList(parentRaw["banner_race_ids"]) ?: emptyList())
            .mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }
        val turnMap = linkedMapOf<Int, Set<Int>>()
        for (item in (JsonCodec.asList(parentRaw["turns"]) ?: emptyList())) {
            val tRow = JsonCodec.asMap(item) ?: continue
            val tVal = JsonCodec.asInt(tRow["turn"], 0)
            if (tVal <= 0) continue
            val pids = linkedSetOf<Int>()
            for (rItem in (JsonCodec.asList(tRow["races"]) ?: emptyList())) {
                val rRow = JsonCodec.asMap(rItem) ?: continue
                val pid = JsonCodec.asInt(rRow["program_id"], 0)
                if (pid > 0) pids.add(pid)
            }
            if (pids.isNotEmpty()) turnMap[tVal] = pids
        }
        parentValidTurnPrograms = turnMap

        skillEvoTable = assets.readText("skill_evo.json")?.let { txt ->
            runCatching { JsonCodec.decodeMap(txt) }.getOrNull()
        }
        skillShop = assets.readText("skill_catalog.json")?.let { txt ->
            runCatching { SkillShop(JsonCodec.decodeMap(txt), skillEvoTable) }.getOrNull()
        }
        dailyLegends = assets.readText("daily_legends.json")?.let { txt ->
            runCatching {
                JsonCodec.asList(JsonCodec.decodeAny(txt)).orEmpty().mapNotNull(JsonCodec::asMap)
            }.getOrNull()
        } ?: emptyList()
        val lineageRaw = assets.readText("data/lineage.json")?.let { txt ->
            runCatching { JsonCodec.decodeMap(txt) }.getOrNull()
        } ?: emptyMap()
        val pts = HashMap<Int, Int>()
        JsonCodec.asMap(lineageRaw["points"])?.forEach { (k, v) ->
            val ki = k.toIntOrNull() ?: 0
            if (ki > 0) pts[ki] = JsonCodec.asInt(v, 0)
        }
        lineagePoints = pts
        val grps = HashMap<Int, Set<Int>>()
        JsonCodec.asMap(lineageRaw["groups"])?.forEach { (k, v) ->
            val cid = k.toIntOrNull() ?: 0
            val list = JsonCodec.asList(v)
            if (cid > 0 && list != null) {
                grps[cid] = list.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { id -> id > 0 } }.toHashSet()
            }
        }
        lineageGroups = grps
        val g1Groups = HashMap<Int, Int>()
        JsonCodec.asMap(lineageRaw["g1_groups"])?.forEach { (k, v) ->
            val si = k.toIntOrNull() ?: 0
            val gi = JsonCodec.asInt(v, 0)
            if (si > 0 && gi > 0) g1Groups[si] = gi
        }
        val g1Raw = lineageRaw["g1"]
        when (g1Raw) {
            is Map<*, *> -> g1Raw.keys.forEach { k ->
                val si = k?.toString()?.toIntOrNull() ?: 0
                if (si > 0 && !g1Groups.containsKey(si)) g1Groups[si] = si
            }
            is List<*> -> g1Raw.forEach { item ->
                val si = JsonCodec.asInt(item, 0)
                if (si > 0 && !g1Groups.containsKey(si)) g1Groups[si] = si
            }
        }
        lineageG1Groups = g1Groups
    }

    fun calcSuccessionRankPoint(
        cardId: Int,
        parent1: Map<String, Any?>?,
        parent2: Map<String, Any?>?,
    ): Int {
        fun charaIdOf(raw: Any?): Int {
            val v = JsonCodec.asInt(raw, 0)
            return if (v >= 100000) v / 100 else v
        }

        fun winSaddles(row: Map<String, Any?>?): List<Int> {
            val raw = JsonCodec.asList(row?.get("win_saddle_id_array")) ?: return emptyList()
            return raw.mapNotNull { JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { id -> id > 0 } }
        }

        fun grandparents(row: Map<String, Any?>?): List<Map<String, Any?>> {
            val raw = JsonCodec.asList(row?.get("succession_chara_array"))?.takeIf { it.isNotEmpty() }
                ?: JsonCodec.asList(row?.get("parents"))
                ?: return emptyList()
            val byPos = LinkedHashMap<Int, Map<String, Any?>>()
            val fallback = mutableListOf<Map<String, Any?>>()
            for (item in raw) {
                val m = JsonCodec.asMap(item) ?: continue
                val pos = JsonCodec.asInt(m["position_id"], 0)
                if (pos == 10 || pos == 20) {
                    byPos[pos] = m
                } else if (JsonCodec.asInt(m["card_id"], 0) > 0) {
                    fallback.add(m)
                }
            }
            if (byPos.isNotEmpty()) {
                return listOfNotNull(byPos[10], byPos[20])
            }
            return fallback.take(2)
        }

        fun rel2(a: Int, b: Int): Int {
            if (a <= 0 || b <= 0 || a == b) return 0
            val ga = lineageGroups[a] ?: return 0
            val gb = lineageGroups[b] ?: return 0
            var sum = 0
            for (r in ga) {
                if (r in gb) sum += lineagePoints[r] ?: 0
            }
            return sum
        }

        fun rel3(a: Int, b: Int, c: Int): Int {
            if (a <= 0 || b <= 0 || c <= 0 || a == b || a == c || b == c) return 0
            val ga = lineageGroups[a] ?: return 0
            val gb = lineageGroups[b] ?: return 0
            val gc = lineageGroups[c] ?: return 0
            var sum = 0
            for (r in ga) {
                if (r in gb && r in gc) sum += lineagePoints[r] ?: 0
            }
            return sum
        }

        fun saddlePts(winsA: List<Int>, winsB: List<Int>): Int {
            if (winsA.isEmpty() || winsB.isEmpty() || lineageG1Groups.isEmpty()) return 0
            val aGroups = HashSet<Int>()
            for (w in winsA) {
                lineageG1Groups[w]?.let { aGroups.add(it) }
            }
            val bGroups = HashSet<Int>()
            for (w in winsB) {
                lineageG1Groups[w]?.let { bGroups.add(it) }
            }
            var sum = 0
            for (g in aGroups) {
                if (g in bGroups) sum += 3
            }
            return sum
        }

        val traineeCid = charaIdOf(cardId)
        var total = 0
        var p1Cid = 0
        var p1Wins: List<Int> = emptyList()
        if (parent1 != null) {
            p1Cid = charaIdOf(parent1["card_id"])
            p1Wins = winSaddles(parent1)
            total += rel2(traineeCid, p1Cid)
            for (gp in grandparents(parent1)) {
                total += rel3(traineeCid, p1Cid, charaIdOf(gp["card_id"]))
                total += saddlePts(p1Wins, winSaddles(gp))
            }
        }
        var p2Cid = 0
        var p2Wins: List<Int> = emptyList()
        if (parent2 != null) {
            p2Cid = charaIdOf(parent2["card_id"])
            p2Wins = winSaddles(parent2)
            total += rel2(traineeCid, p2Cid)
            for (gp in grandparents(parent2)) {
                total += rel3(traineeCid, p2Cid, charaIdOf(gp["card_id"]))
                total += saddlePts(p2Wins, winSaddles(gp))
            }
        }
        if (parent1 != null && parent2 != null) {
            total += rel2(p1Cid, p2Cid)
            total += saddlePts(p1Wins, p2Wins)
        }
        return total
    }

    fun resolveTerminalEvolutions(chara: Map<String, Any?>?): List<Int> =
        SkillShop.resolveTerminalEvolutions(chara, skillEvoTable)

    fun validParentTurnPrograms(): Map<Int, Set<Int>> =
        parentValidTurnPrograms.entries.associate { it.key to it.value.toSet() }

    fun parentMetadata(): LinkedHashMap<String, Any?> {
        val filterRows = (JsonCodec.asList(parentRaw["filter_rows"]) ?: emptyList()).toList()
        val schedulePresets = (JsonCodec.asList(parentRaw["schedule_presets"]) ?: emptyList()).toList()
        val turns = (JsonCodec.asList(parentRaw["turns"]) ?: emptyList()).toList()
        return linkedMapOf(
            "version" to JsonCodec.asInt(parentRaw["version"], 1),
            "scenario_id" to JsonCodec.asInt(parentRaw["scenario_id"], 5),
            "filter_rows" to filterRows,
            "schedule_presets" to schedulePresets,
            "turns" to turns,
            "chara_routes" to parentCharaRoutes.entries.associate { it.key to LinkedHashMap(it.value) },
            "banner_race_ids" to ArrayList(parentBannerRaceIds),
            "cm_presets" to cmPresets,
        )
    }

    fun charaName(cardId: Any?): String {
        val cid = cardId?.toString() ?: ""
        return charaNames[cid] ?: "Unknown ($cid)"
    }

    fun cmMetadata(): LinkedHashMap<String, Any?> {
        val tracks = cmCourses.mapNotNull { it["track"]?.toString()?.takeIf(String::isNotBlank) }.distinct().sorted()
        return linkedMapOf(
            "presets" to cmPresets,
            "courses" to cmCourses,
            "tracks" to tracks,
            "ground_conditions" to listOf(
                mapOf("id" to 1, "label" to "Firm"),
                mapOf("id" to 2, "label" to "Good"),
                mapOf("id" to 3, "label" to "Soft"),
                mapOf("id" to 4, "label" to "Heavy"),
            ),
            "weathers" to listOf(
                mapOf("id" to 1, "label" to "Sunny"),
                mapOf("id" to 2, "label" to "Cloudy"),
                mapOf("id" to 3, "label" to "Rainy"),
                mapOf("id" to 4, "label" to "Snowy"),
            ),
            "seasons" to listOf(
                mapOf("id" to 1, "label" to "Spring"),
                mapOf("id" to 2, "label" to "Summer"),
                mapOf("id" to 3, "label" to "Autumn"),
                mapOf("id" to 4, "label" to "Winter"),
            ),
            "styles" to listOf(
                mapOf("id" to 0, "label" to "Auto"),
                mapOf("id" to 1, "label" to "Front"),
                mapOf("id" to 2, "label" to "Pace"),
                mapOf("id" to 3, "label" to "Late"),
                mapOf("id" to 4, "label" to "End"),
                mapOf("id" to 5, "label" to "Runaway"),
            ),
            "modes" to listOf(
                mapOf("id" to 0, "slug" to "solo", "label" to "Solo", "mates_required" to 0, "mates_max" to 0),
                mapOf("id" to 1, "slug" to "ace", "label" to "Ace", "mates_required" to 0, "mates_max" to 2),
                mapOf("id" to 2, "slug" to "support", "label" to "Support (Debuffer)", "mates_required" to 2, "mates_max" to 2),
                mapOf("id" to 3, "slug" to "blocker", "label" to "Support (Blocker)", "mates_required" to 2, "mates_max" to 2),
            ),
            "ace_targets" to listOf(
                mapOf("id" to "carry", "label" to "Carry"),
                mapOf("id" to "debuffer", "label" to "Debuffer"),
            ),
            "support_subroles" to listOf(
                mapOf("id" to 2, "label" to "Debuffer"),
                mapOf("id" to 3, "label" to "Blocker"),
            ),
        )
    }

    private fun g1Wins(row: Map<String, Any?>): List<Int> {
        val races = JsonCodec.asMap(parentRaw["g1_saddle_races"]) ?: return emptyList()
        return JsonCodec.asList(row["win_saddle_id_array"]).orEmpty()
            .mapNotNull { JsonCodec.asLongOrNull(races[JsonCodec.asInt(it).toString()])?.toInt() }
            .distinct().sorted()
    }

    private fun parentG1Wins(
        chara: Map<String, Any?>, account: Map<String, Any?>, career: Map<String, Any?>,
    ): List<List<Int>?> {
        val ids = (1..2).map { JsonCodec.asLong(chara["succession_trained_chara_id_$it"]) }
        val rental = JsonCodec.asMap(chara["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(career["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(account["rental_succession_trained_chara"]).orEmpty()
        val tid = JsonCodec.asLong(rental["trained_chara_id"])
        val viewer = JsonCodec.asLong(rental["viewer_id"])
        val slot = when {
            tid <= 0 -> -1
            0L in ids -> ids.indexOf(0L)
            else -> ids.indexOf(tid)
        }
        val wins = mutableListOf<List<Int>?>(null, null)
        if (slot >= 0 && rental["win_saddle_id_array"] is List<*>) wins[slot] = g1Wins(rental)
        for (src in listOf(career, account)) {
            for (field in listOf("add_trained_chara_array", "trained_chara_array", "trained_chara")) {
                for (item in JsonCodec.asList(src[field]).orEmpty()) {
                    val vet = JsonCodec.asMap(item) ?: continue
                    if (vet["win_saddle_id_array"] !is List<*>) continue
                    val key = JsonCodec.asLong(vet["trained_chara_id"])
                    for ((i, target) in ids.withIndex()) {
                        if (wins[i] != null) continue
                        if (i == slot) {
                            val original = JsonCodec.asLong(vet["owner_viewer_id"]) == viewer &&
                                JsonCodec.asLong(vet["owner_trained_chara_id"]) == tid
                            if (viewer <= 0 || (!original && (key != tid || JsonCodec.asLong(vet["viewer_id"]) != viewer))) continue
                        } else if (target <= 0 || key != target || (i == 1 && target == ids[0] && slot < 0)) continue
                        wins[i] = g1Wins(vet)
                    }
                }
            }
            if (slot >= 0 && wins[slot] == null) {
                selectedRental(src, viewer, tid)?.let { wins[slot] = g1Wins(it) }
            }
        }
        return wins
    }

    fun formatAccountStatus(rawData: Map<String, Any?>, careerData: Map<String, Any?>? = null): LinkedHashMap<String, Any?> {
        val data = StateStripper.unwrapData(rawData)
        val userInfo = JsonCodec.asMap(data["user_info"]) ?: emptyMap()
        val tpInfo = JsonCodec.asMap(data["tp_info"]) ?: emptyMap()
        val items = listOf(data["item_list"], data["user_item_array"], data["user_item"])
            .firstOrNull { (it as? List<*>)?.isNotEmpty() == true }
            ?: data["item_list"] ?: data["user_item_array"] ?: data["user_item"]
        var careerSrc = JsonCodec.asMap(data["single_mode_chara_light"] ?: data["single_mode_chara"])
        val careerId = JsonCodec.asLong(careerSrc?.get("single_mode_chara_id"))
        var gmPreview: LinkedHashMap<String, Any?>? = null
        var hasRaceHistory = false
        val wireRaceHistory = mutableListOf<LinkedHashMap<String, Int>>()
        var inner: Map<String, Any?> = StateStripper.unwrapData(careerData)
        if (careerData != null) {
            if (JsonCodec.asMap(inner["chara_info"]) == null) {
                for (wrapKey in listOf("single_mode_load_common", "single_mode_start_common")) {
                    val wrapped = JsonCodec.asMap(inner[wrapKey])
                    if (wrapped != null && JsonCodec.asMap(wrapped["chara_info"]) != null) {
                        inner = inner + wrapped
                        break
                    }
                }
            }
            JsonCodec.asMap(inner["chara_info"])?.let { details ->
                val detailId = JsonCodec.asLong(details["single_mode_chara_id"])
                careerSrc = if (detailId == 0L || detailId == careerId) careerSrc.orEmpty() + details else details
            }
            hasRaceHistory = inner["race_history"] is List<*>
            for (item in JsonCodec.asList(inner["race_history"]) ?: emptyList()) {
                val row = JsonCodec.asMap(item) ?: continue
                val tR = JsonCodec.asInt(row["turn"], 0)
                if (tR > 0) {
                    wireRaceHistory.add(
                        linkedMapOf(
                            "turn" to tR,
                            "program_id" to JsonCodec.asInt(row["program_id"], 0),
                            "result_rank" to JsonCodec.asInt(row["result_rank"], 0),
                        )
                    )
                }
            }
            val venus = JsonCodec.asMap(inner["venus_data_set"])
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
                val pyramid = mutableListOf<LinkedHashMap<String, Int>>()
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
                pyramid.sortBy { it["num"] ?: 0 }
                val rhist = (JsonCodec.asList(venus["venus_race_history_array"]) ?: emptyList())
                    .mapNotNull { JsonCodec.asMap(it) }
                gmPreview = linkedMapOf(
                    "venus_levels" to listOf(vMap[9040] ?: 0, vMap[9041] ?: 0, vMap[9042] ?: 0),
                    "active_goddess" to actG,
                    "pyramid" to pyramid,
                    "gm_race_wins" to rhist.count { JsonCodec.asInt(it["result_rank"], 99) == 1 },
                    "gm_race_total" to rhist.size,
                )
            }
        }
        val careerOut: LinkedHashMap<String, Any?>? = if (
            careerSrc != null &&
            maxOf(
                JsonCodec.asLong(careerSrc["card_id"], 0L),
                JsonCodec.asLong(careerSrc["single_mode_chara_id"], 0L)
            ) > 0L
        ) {
            val cid = (careerSrc["card_id"] ?: "").toString()
            val cidInt = JsonCodec.asInt(careerSrc["card_id"], 0)
            val charaId = if (cidInt >= 100000) cidInt / 100 else cidInt
            val scenId = JsonCodec.asInt(careerSrc["scenario_id"], 0)
            linkedMapOf<String, Any?>(
                "active" to true,
                "single_mode_chara_id" to (JsonCodec.asLong(careerSrc["single_mode_chara_id"]).takeIf { it > 0 } ?: careerId),
                "card_id" to cid,
                "chara_id" to charaId,
                "name" to charaName(cid),
                "turn" to JsonCodec.asInt(careerSrc["turn"], 0),
                "fans" to JsonCodec.asInt(careerSrc["fans"], 0),
                "scenario_id" to scenId,
                "scenario_label" to if (scenId > 0) scenarioLabel(scenId) else "",
            ).apply {
                put("parent_g1_wins", parentG1Wins(careerSrc, data, inner))
                if (inner["win_saddle_id_array"] is List<*>) put("won_g1s", g1Wins(inner))
                val stats = linkedMapOf<String, Int>()
                for ((name, key) in listOf(
                    "hp" to "vital", "max_hp" to "max_vital", "mood" to "motivation",
                    "speed" to "speed", "stamina" to "stamina", "power" to "power",
                    "guts" to "guts", "wit" to "wiz", "sp" to "skill_point", "fans" to "fans",
                )) {
                    careerSrc[key]?.let { stats[name] = JsonCodec.asInt(it) }
                }
                if (stats.isNotEmpty()) put("stats", stats)
                if (careerSrc["proper_ground_turf"] != null || careerSrc["proper_distance_short"] != null) {
                    put(
                        "aptitudes",
                        linkedMapOf<String, Any?>(
                            "ground" to listOf(
                                JsonCodec.asInt(careerSrc["proper_ground_turf"], 1),
                                JsonCodec.asInt(careerSrc["proper_ground_dirt"], 1),
                            ),
                            "distance" to listOf(
                                JsonCodec.asInt(careerSrc["proper_distance_short"], 1),
                                JsonCodec.asInt(careerSrc["proper_distance_mile"], 1),
                                JsonCodec.asInt(careerSrc["proper_distance_middle"], 1),
                                JsonCodec.asInt(careerSrc["proper_distance_long"], 1),
                            ),
                            "style" to listOf(
                                JsonCodec.asInt(careerSrc["proper_running_style_nige"], 1),
                                JsonCodec.asInt(careerSrc["proper_running_style_senko"], 1),
                                JsonCodec.asInt(careerSrc["proper_running_style_sashi"], 1),
                                JsonCodec.asInt(careerSrc["proper_running_style_oikomi"], 1),
                            ),
                            "source" to "wire",
                        )
                    )
                }
                val mTurns = parentCharaRoutes[charaId.toString()]
                if (!mTurns.isNullOrEmpty()) {
                    put("mandatory_turns", LinkedHashMap(mTurns))
                }
                val rawSups = JsonCodec.asList(careerSrc["support_card_array"])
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
                        put("support_card_ids", supPairs.map { it.second })
                    }
                }
                if (hasRaceHistory) {
                    put("race_history", wireRaceHistory)
                }
                if (gmPreview != null) {
                    put("gm", gmPreview)
                }
            }
        } else {
            null
        }
        return linkedMapOf(
            "trainer_name" to (userInfo["name"]?.toString() ?: ""),
            "tp" to linkedMapOf(
                "current" to JsonCodec.asInt(tpInfo["current_tp"], 0),
                "max" to JsonCodec.asInt(tpInfo["max_tp"], 100),
            ),
            "clocks" to itemCount(items, 95),
            "career" to careerOut,
        )
    }

    fun formatAccountSummary(raw: Map<String, Any?>): Map<String, Any?> {
        val data = StateStripper.unwrapData(raw)
        fun section(key: String) = JsonCodec.asMap(data[key]).orEmpty()
        fun size(key: String) = JsonCodec.asList(data[key]).orEmpty().size
        val rawItems = listOf(data["item_list"], data["user_item_array"], data["user_item"])
            .firstOrNull { JsonCodec.asList(it)?.isNotEmpty() == true }
            ?: data["item_list"] ?: data["user_item_array"] ?: data["user_item"]
        val items = JsonCodec.asList(rawItems)
            .orEmpty().mapNotNull(JsonCodec::asMap).associate { JsonCodec.asInt(it["item_id"]) to JsonCodec.asInt(it["number"]) }
        fun count(id: Int) = items[id] ?: 0
        val free = JsonCodec.asInt(section("coin_info")["fcoin"], count(43))
        val paid = JsonCodec.asInt(section("coin_info")["coin"])
        fun gauge(key: String, max: Int) = mapOf(
            "current" to JsonCodec.asInt(section("${key}_info")["current_$key"]),
            "max" to JsonCodec.asInt(section("${key}_info")["max_$key"], max))
        val circleData = section("circle_data")
        val circleInfo = JsonCodec.asMap(circleData["circle_info"]).orEmpty()
        val circleUser = JsonCodec.asMap(circleData["circle_user"]).orEmpty()
        val circleId = listOf(circleInfo["circle_id"], circleUser["circle_id"], circleData["circle_id"])
            .map { JsonCodec.asInt(it, 0) }
            .firstOrNull { it > 0 } ?: 0
        val vetCount = JsonCodec.asList(data["trained_chara_array"])?.takeIf { it.isNotEmpty() }?.size
            ?: JsonCodec.asList(data["trained_chara"])?.size
            ?: JsonCodec.asList(data["trained_chara_array"])?.size
            ?: 0
        val userInfo = section("user_info")
        val vetMax = listOf(
            userInfo["max_trained_chara_num"],
            section("common_define")["trained_chara_max_num"],
            data["trained_chara_max_num"],
        ).map { JsonCodec.asInt(it, 0) }.firstOrNull { it > 0 } ?: 0
        return mapOf(
            "trainer_name" to JsonCodec.asString(userInfo["name"], ""),
            "viewer_id" to JsonCodec.asLong(userInfo["viewer_id"], 0L),
            "carats_total" to free + paid, "carats_free" to free, "carats_paid" to paid,
            "tp" to gauge("tp", 100), "rp" to gauge("rp", 5),
            "monies" to count(59), "support_points" to count(110), "club_points" to count(134),
            "friend_points" to count(98), "goddess_statues" to count(115), "clocks" to count(95),
            "toughness_30" to count(32), "carrot_jelly" to count(35), "carrot_jelly_mini" to count(34),
            "daily_race_tickets" to count(96), "daily_legend_tickets" to count(168), "legend_race_tickets" to count(97),
            "trainee_tickets" to count(41), "support_tickets" to count(111), "parfaits" to count(116),
            "shoes" to mapOf("sprint" to count(1), "mile" to count(4), "medium" to count(7), "long" to count(10), "dirt" to count(13)),
            "counts" to mapOf("veterans" to vetCount,
                "veterans_max" to vetMax,
                "trainees" to size("card_list"),
                "supports" to size("support_card_list"), "team_class" to JsonCodec.asInt(section("team_stadium_user")["team_class"], 0),
                "team_best_point" to JsonCodec.asInt(section("team_stadium_user")["best_point"], 0),
                "club_id" to circleId,
                "club_name" to (circleInfo["name"]?.toString() ?: "")),
            "unread_presents" to (section("menu_badge_info")["present_num"]
                ?: section("menu_badge_info")["no_receive_present_num"])?.let { JsonCodec.asInt(it, 0) }
        )
    }

    fun formatVeterans(rawData: Map<String, Any?>?): List<LinkedHashMap<String, Any?>> {
        if (rawData == null) return emptyList()
        val data = StateStripper.unwrapData(rawData)
        val rawVets = JsonCodec.asList(data["trained_chara_array"] ?: data["trained_chara"]) ?: return emptyList()
        val out = mutableListOf<LinkedHashMap<String, Any?>>()
        for (item in rawVets) {
            val tc = JsonCodec.asMap(item) ?: continue
            val tid = JsonCodec.asLong(tc["trained_chara_id"], 0L)
            if (tid <= 0L) continue
            val cid = JsonCodec.asInt(tc["card_id"], 0)
            out.add(
                linkedMapOf(
                    "trained_chara_id" to tid,
                    "card_id" to cid,
                    "name" to charaName(cid),
                    "rank_score" to JsonCodec.asInt(tc["rank_score"], 0),
                    "stats" to listOf(
                        JsonCodec.asInt(tc["speed"], 0),
                        JsonCodec.asInt(tc["stamina"], 0),
                        JsonCodec.asInt(tc["power"], 0),
                        JsonCodec.asInt(tc["guts"], 0),
                        JsonCodec.asInt(tc["wiz"], 0),
                    ),
                    "running_style" to JsonCodec.asInt(tc["running_style"], 2),
                    "proper_distance" to listOf(
                        JsonCodec.asInt(tc["proper_distance_short"], 1),
                        JsonCodec.asInt(tc["proper_distance_mile"], 1),
                        JsonCodec.asInt(tc["proper_distance_middle"], 1),
                        JsonCodec.asInt(tc["proper_distance_long"], 1),
                    ),
                    "proper_ground" to listOf(
                        JsonCodec.asInt(tc["proper_ground_turf"], 1),
                        JsonCodec.asInt(tc["proper_ground_dirt"], 1),
                    ),
                    "skill_count" to (JsonCodec.asList(tc["skill_array"])?.size ?: 0),
                )
            )
        }
        out.sortWith(
            compareByDescending<LinkedHashMap<String, Any?>> { JsonCodec.asInt(it["rank_score"]) }
                .thenByDescending { JsonCodec.asLong(it["trained_chara_id"]) }
        )
        return out
    }

    companion object {
        fun itemCount(items: Any?, itemId: Int): Int {
            val list = JsonCodec.asList(items) ?: return 0
            for (item in list) {
                val row = JsonCodec.asMap(item) ?: continue
                if (JsonCodec.asInt(row["item_id"], -1) == itemId) {
                    return JsonCodec.asInt(row["number"], 0)
                }
            }
            return 0
        }

        private val DEFAULT_PRESETS: List<Map<String, Any?>> = listOf(
            mapOf("slug" to "sagittarius", "name" to "Sagittarius (Nakayama 2500m Turf)", "course_id" to 10506, "track" to "Nakayama", "distance" to 2500, "ground" to 1, "distance_type" to 4, "turn" to 1, "inout" to 1, "ground_condition" to 1, "weather" to 1, "season" to 4),
        )
    }
}

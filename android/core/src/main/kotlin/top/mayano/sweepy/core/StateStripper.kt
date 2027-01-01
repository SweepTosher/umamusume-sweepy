package top.mayano.sweepy.core

object StateStripper {
    val ALLOWED_TOP_KEYS: Set<String> = setOf(
        "chara_info",
        "home_info",
        "live_data_set",
        "race_start_info",
        "race_condition_array",
        "race_history",
        "unchecked_event_array",
        "single_mode_finish_common",
        "race_reward_info",
        "command_result",
    )

    val GM_EXTRA_TOP_KEYS: Set<String> = setOf(
        "venus_data_set",
        "succession_trained_chara_data",
        "single_mode_factor_select_common",
    )

    fun allowedTopKeysForScenario(scenarioId: Int = 5): Set<String> =
        if (scenarioId == 5) {
            (ALLOWED_TOP_KEYS - "live_data_set") + GM_EXTRA_TOP_KEYS
        } else {
            ALLOWED_TOP_KEYS
        }

    private val PRIVATE_KEY_MARKERS = listOf(
        "viewerid", "steamid", "authkey", "sessionticket", "deviceid", "udid"
    )
    private val PRIVATE_EXACT_KEYS = setOf(
        "friendcode", "trainername", "ownername", "ownertrainername"
    )
    private val LIFT_START_KEYS = listOf(
        "chara_info",
        "home_info",
        "unchecked_event_array",
        "race_condition_array",
        "race_start_info",
        "race_history",
        "single_mode_finish_common",
        "single_mode_factor_select_common",
        "venus_data_set",
        "succession_trained_chara_data",
    )
    private val IGNORED_LIVE_DATA_KEYS = setOf(
        "evaluation_info_array", "not_up_parameter_info", "not_down_parameter_info"
    )

    private fun normKey(value: Any?): String = buildString {
        for (ch in (value?.toString() ?: "").lowercase()) {
            if (ch.isLetterOrDigit()) append(ch)
        }
    }

    fun scrubPrivate(value: Any?): Any? = when (value) {
        is Map<*, *> -> {
            val cleaned = LinkedHashMap<String, Any?>()
            for ((k, item) in value) {
                if (k == null) continue
                val keyStr = k.toString()
                val norm = normKey(keyStr)
                if (norm in PRIVATE_EXACT_KEYS) continue
                if (PRIVATE_KEY_MARKERS.any { it in norm }) continue
                cleaned[keyStr] = scrubPrivate(item)
            }
            cleaned
        }
        is List<*> -> value.map { scrubPrivate(it) }
        else -> value
    }

    fun unwrapData(raw: Any?): MutableMap<String, Any?> {
        val m = JsonCodec.asMutableMap(raw) ?: return linkedMapOf()
        val inner = JsonCodec.asMutableMap(m["data"])
        return inner ?: m
    }

    fun stripCareerState(rawData: Map<String, Any?>, scenarioId: Int? = null): LinkedHashMap<String, Any?> {
        val innerData = JsonCodec.asMutableMap(rawData["data"])
        val source: MutableMap<String, Any?> = if (
            innerData != null &&
            "chara_info" !in rawData &&
            "single_mode_start_common" !in rawData &&
            "live_data_set" !in rawData &&
            "venus_data_set" !in rawData
        ) {
            LinkedHashMap(innerData)
        } else {
            LinkedHashMap(rawData)
        }

        for (wrapperKey in listOf("single_mode_start_common", "single_mode_load_common")) {
            val common = JsonCodec.asMap(source[wrapperKey]) ?: continue
            for (k in LIFT_START_KEYS) {
                if (source[k] == null && common.containsKey(k)) {
                    source[k] = common[k]
                }
            }
        }

        val effScenario = scenarioId ?: run {
            val chara = JsonCodec.asMap(source["chara_info"])
            val detected = JsonCodec.asInt(chara?.get("scenario_id"), 0)
            if (detected > 0) detected else 5
        }
        val allowedKeys = allowedTopKeysForScenario(effScenario)

        val out = LinkedHashMap<String, Any?>()
        for ((key, value) in source) {
            if (key !in allowedKeys) continue
            when (key) {
                "live_data_set" -> {
                    val lds = JsonCodec.asMap(value)
                    if (lds != null) {
                        val copy = LinkedHashMap<String, Any?>()
                        for ((lk, lv) in lds) {
                            if (lk !in IGNORED_LIVE_DATA_KEYS) {
                                copy[lk] = lv
                            }
                        }
                        out["live_data_set"] = copy
                    } else {
                        out["live_data_set"] = value
                    }
                }
                "race_start_info" -> {
                    val rsi = JsonCodec.asMap(value)
                    out["race_start_info"] = if (rsi != null) {
                        val pid = rsi["program_id"]
                        if (pid != null) linkedMapOf("program_id" to pid) else linkedMapOf<String, Any?>()
                    } else {
                        null
                    }
                }
                "race_condition_array" -> {
                    val list = JsonCodec.asList(value)
                    val compacted = mutableListOf<LinkedHashMap<String, Any?>>()
                    if (list != null) {
                        for (item in list) {
                            val row = JsonCodec.asMap(item) ?: continue
                            val pid = JsonCodec.asLongOrNull(row["program_id"]) ?: continue
                            compacted.add(linkedMapOf("program_id" to pid.toInt()))
                        }
                    }
                    out["race_condition_array"] = compacted
                }
                else -> out[key] = value
            }
        }
        @Suppress("UNCHECKED_CAST")
        return scrubPrivate(out) as LinkedHashMap<String, Any?>
    }

    private val CM_MATE_INT_FIELDS = listOf(
        "card_id",
        "speed",
        "stamina",
        "power",
        "guts",
        "wiz",
        "running_style",
        "proper_distance_short",
        "proper_distance_mile",
        "proper_distance_middle",
        "proper_distance_long",
        "proper_ground_turf",
        "proper_ground_dirt",
        "proper_running_style_nige",
        "proper_running_style_senko",
        "proper_running_style_sashi",
        "proper_running_style_oikomi",
    )

    fun trainedCharaIndex(rawAccountData: Map<String, Any?>?): Map<Long, Map<String, Any?>> {
        val data = unwrapData(rawAccountData)
        val byTid = LinkedHashMap<Long, Map<String, Any?>>()
        for (item in JsonCodec.asList(data["trained_chara_array"]) ?: emptyList()) {
            val tc = JsonCodec.asMap(item) ?: continue
            val tid = JsonCodec.asLongOrNull(tc["trained_chara_id"]) ?: continue
            byTid[tid] = tc
        }
        return byTid
    }

    private fun extractLineageFactors(row: Map<String, Any?>): List<LinkedHashMap<String, Int>> {
        val out = mutableListOf<LinkedHashMap<String, Int>>()
        val rawInfo = JsonCodec.asList(row["factor_info_array"])
        if (rawInfo != null) {
            for (item in rawInfo) {
                val fid = when (item) {
                    is Map<*, *> -> JsonCodec.asInt(item["factor_id"], 0)
                    else -> JsonCodec.asInt(item, 0)
                }
                if (fid > 0) out.add(linkedMapOf("factor_id" to fid))
            }
            if (out.isNotEmpty()) return out
        }
        val rawIds = JsonCodec.asList(row["factor_id_array"])
        if (rawIds != null) {
            for (item in rawIds) {
                val fid = JsonCodec.asInt(item, 0)
                if (fid > 0) out.add(linkedMapOf("factor_id" to fid))
            }
        }
        return out
    }

    private fun packLineageAncestor(row: Map<String, Any?>?, positionId: Int): LinkedHashMap<String, Any?>? {
        if (row == null) return null
        val cardId = JsonCodec.asInt(row["card_id"], 0)
        var charaId = JsonCodec.asInt(row["chara_id"], 0)
        if (charaId <= 0 && cardId >= 100000) {
            charaId = cardId / 100
        }
        val factors = extractLineageFactors(row)
        val rawSaddles = JsonCodec.asList(row["win_saddle_id_array"])
        val saddles: List<Int>? = rawSaddles?.mapNotNull {
            JsonCodec.asLongOrNull(it)?.toInt()?.takeIf { v -> v > 0 }
        }?.distinct()?.sorted()
        if (cardId <= 0 && charaId <= 0 && factors.isEmpty()) return null
        val entry = linkedMapOf<String, Any?>("position_id" to positionId)
        if (cardId > 0) entry["card_id"] = cardId
        if (charaId > 0) entry["chara_id"] = charaId
        entry["factor_info_array"] = factors
        if (saddles != null) entry["win_saddle_id_array"] = saddles
        return entry
    }

    private fun extractLineageGrandparents(parentRow: Map<String, Any?>): Pair<Map<String, Any?>?, Map<String, Any?>?> {
        val raw = JsonCodec.asList(parentRow["succession_chara_array"])?.takeIf { it.isNotEmpty() }
            ?: JsonCodec.asList(parentRow["parents"])
            ?: return null to null
        var gpL: Map<String, Any?>? = null
        var gpR: Map<String, Any?>? = null
        val fallback = mutableListOf<Map<String, Any?>>()
        for (item in raw) {
            val m = JsonCodec.asMap(item) ?: continue
            val pos = JsonCodec.asInt(m["position_id"], 0)
            when {
                pos in setOf(10, 11, 21) && gpL == null -> gpL = m
                pos in setOf(20, 12, 22) && gpR == null -> gpR = m
                else -> fallback.add(m)
            }
        }
        for (item in fallback) {
            when {
                gpL == null -> gpL = item
                gpR == null -> gpR = item
                else -> break
            }
        }
        return gpL to gpR
    }

    fun buildSuccessionLineage(
        state: Map<String, Any?>?,
        accountData: Map<String, Any?>? = null,
        preData: Map<String, Any?>? = null,
        rentalViewerId: Long = 0L,
        rentalTrainedCharaId: Long = 0L,
    ): List<LinkedHashMap<String, Any?>>? {
        if (state == null) return null
        val chara = JsonCodec.asMap(state["chara_info"]) ?: return null
        val acct: Map<String, Any?> = if (accountData != null) unwrapData(accountData) else emptyMap()
        val myVid = JsonCodec.asLong(JsonCodec.asMap(acct["user_info"])?.get("viewer_id"), 0L)
        val light = JsonCodec.asMap(acct["single_mode_chara_light"])
            ?: JsonCodec.asMap(acct["single_mode_chara"])
            ?: emptyMap()

        var p1Id = JsonCodec.asLong(chara["succession_trained_chara_id_1"], 0L)
        var p2Id = JsonCodec.asLong(chara["succession_trained_chara_id_2"], 0L)
        if (p1Id <= 0L && !chara.containsKey("succession_trained_chara_id_1")) {
            p1Id = JsonCodec.asLong(light["succession_trained_chara_id_1"], 0L)
        }
        if (p2Id <= 0L && !chara.containsKey("succession_trained_chara_id_2")) {
            p2Id = JsonCodec.asLong(light["succession_trained_chara_id_2"], 0L)
        }

        val rental = JsonCodec.asMap(chara["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(state["rental_succession_trained_chara"])
            ?: JsonCodec.asMap(light["rental_succession_trained_chara"])
            ?: emptyMap()
        val rVid = if (rentalViewerId > 0L) rentalViewerId else JsonCodec.asLong(rental["viewer_id"], 0L)
        val rTid = if (rentalTrainedCharaId > 0L) rentalTrainedCharaId else JsonCodec.asLong(rental["trained_chara_id"], 0L)

        if (p1Id <= 0L && p2Id <= 0L && rTid <= 0L) return null

        val addRows = mutableListOf<Map<String, Any?>>()
        val ownByTid = LinkedHashMap<Long, Map<String, Any?>>()
        for (src in listOf(state, acct)) {
            for (item in JsonCodec.asList(src["add_trained_chara_array"]).orEmpty()) {
                JsonCodec.asMap(item)?.let { addRows.add(it) }
            }
            for (lk in listOf("trained_chara_array", "trained_chara")) {
                for (item in JsonCodec.asList(src[lk]).orEmpty()) {
                    val m = JsonCodec.asMap(item) ?: continue
                    val tid = JsonCodec.asLong(m["trained_chara_id"], 0L)
                    if (tid > 0L && tid !in ownByTid) ownByTid[tid] = m
                }
            }
        }

        val rentalByKey = HashMap<Pair<Long, Long>, Map<String, Any?>>()
        val rentalByTid = HashMap<Long, Map<String, Any?>>()
        for (src in listOfNotNull(preData, state, acct)) {
            for (secKey in listOf("succession_trained_chara_data", "event_succession_trained_chara_data")) {
                val sec = JsonCodec.asMap(src[secKey]) ?: continue
                for (lk in listOf("succession_trained_chara_array", "trained_chara_array", "trained_chara")) {
                    for (item in JsonCodec.asList(sec[lk]).orEmpty()) {
                        val row = JsonCodec.asMap(item) ?: continue
                        val vet = JsonCodec.asMap(row["trained_chara"]) ?: row
                        val tid = JsonCodec.asLong(vet["trained_chara_id"], 0L)
                        val vid = JsonCodec.asLong(vet["viewer_id"] ?: row["viewer_id"], 0L)
                        if (tid <= 0L) continue
                        if (vid > 0L) rentalByKey.putIfAbsent(vid to tid, vet)
                        rentalByTid.putIfAbsent(tid, vet)
                    }
                }
            }
        }

        fun isForeign(row: Map<String, Any?>): Boolean {
            val oVid = JsonCodec.asLong(row["owner_viewer_id"], 0L)
            val vId = JsonCodec.asLong(row["viewer_id"], 0L)
            val isSaved = if (row.containsKey("is_saved")) JsonCodec.asInt(row["is_saved"], 1) else 1
            return (oVid > 0L && (myVid <= 0L || oVid != myVid)) ||
                (vId > 0L && myVid > 0L && vId != myVid) ||
                isSaved == 0
        }

        fun findInAdd(pid: Long, wantRental: Boolean): Map<String, Any?>? {
            if (wantRental && rVid > 0L && rTid > 0L) {
                for (row in addRows) {
                    if (JsonCodec.asLong(row["owner_viewer_id"], 0L) == rVid &&
                        JsonCodec.asLong(row["owner_trained_chara_id"], 0L) == rTid
                    ) return row
                    if (JsonCodec.asLong(row["viewer_id"], 0L) == rVid &&
                        JsonCodec.asLong(row["trained_chara_id"], 0L) == rTid
                    ) return row
                }
            }
            if (pid > 0L) {
                for (row in addRows) {
                    if (JsonCodec.asLong(row["trained_chara_id"], 0L) == pid && (wantRental || isForeign(row))) {
                        return row
                    }
                }
                for (row in addRows) {
                    if (JsonCodec.asLong(row["trained_chara_id"], 0L) == pid) return row
                }
            }
            return null
        }

        var rentalSlot = 0
        if (rTid > 0L) {
            rentalSlot = when {
                p1Id <= 0L && p2Id > 0L -> 1
                p2Id <= 0L && p1Id > 0L -> 2
                p1Id == rTid && p2Id != rTid -> 1
                p2Id == rTid && p1Id != rTid -> 2
                else -> {
                    var found = 0
                    for ((sIdx, pid) in listOf(1 to p1Id, 2 to p2Id)) {
                        if (pid <= 0L) continue
                        if (addRows.any { JsonCodec.asLong(it["trained_chara_id"], 0L) == pid && isForeign(it) }) {
                            found = sIdx
                            break
                        }
                    }
                    if (found == 0 && p1Id <= 0L && p2Id <= 0L) 1 else found
                }
            }
        }

        fun resolveSlot(slotIdx: Int, pid: Long): Map<String, Any?>? {
            if (slotIdx == rentalSlot) {
                findInAdd(pid, wantRental = true)?.let { return it }
                if (rVid > 0L && rTid > 0L) rentalByKey[rVid to rTid]?.let { return it }
                if (rVid > 0L && pid > 0L) rentalByKey[rVid to pid]?.let { return it }
                if (rTid > 0L) rentalByTid[rTid]?.let { return it }
                if (pid > 0L) rentalByTid[pid]?.let { return it }
                if (pid > 0L) ownByTid[pid]?.let { return it }
                if (JsonCodec.asInt(rental["card_id"], 0) > 0 || extractLineageFactors(rental).isNotEmpty()) {
                    return rental
                }
                return null
            }
            if (pid > 0L) {
                addRows.firstOrNull { JsonCodec.asLong(it["trained_chara_id"], 0L) == pid && isForeign(it) }?.let { return it }
                ownByTid[pid]?.let { return it }
                findInAdd(pid, wantRental = false)?.let { return it }
                if (rVid > 0L) rentalByKey[rVid to pid]?.let { return it }
                rentalByTid[pid]?.let { return it }
            }
            return null
        }

        var p1Row = resolveSlot(1, p1Id)
        var p2Row = resolveSlot(2, p2Id)
        if (p1Row == null && rTid > 0L && rentalSlot == 0) {
            p1Row = resolveSlot(1, rTid)
        } else if (p2Row == null && rTid > 0L && rentalSlot == 0) {
            p2Row = resolveSlot(2, rTid)
        }

        val out = mutableListOf<LinkedHashMap<String, Any?>>()
        val specs = listOf(
            Triple(10, 11 to 12, p1Row),
            Triple(20, 21 to 22, p2Row),
        )
        for ((basePos, gpPos, parentRow) in specs) {
            if (parentRow == null) continue
            packLineageAncestor(parentRow, basePos)?.let { out.add(it) }
            val (gpL, gpR) = extractLineageGrandparents(parentRow)
            packLineageAncestor(gpL, gpPos.first)?.let { out.add(it) }
            packLineageAncestor(gpR, gpPos.second)?.let { out.add(it) }
        }
        return out.takeIf { it.isNotEmpty() }
    }

    fun stripCmMate(
        rawMate: Map<String, Any?>,
        roleOverride: String? = null,
        styleOverride: Int? = null,
    ): LinkedHashMap<String, Any?> {
        val cleaned = LinkedHashMap<String, Any?>()
        for (field in CM_MATE_INT_FIELDS) {
            val v = JsonCodec.asLongOrNull(rawMate[field])
            if (v != null) cleaned[field] = v.toInt()
        }
        if ("power" !in cleaned && rawMate["pow"] != null) {
            cleaned["power"] = JsonCodec.asInt(rawMate["pow"])
        }
        if ("wiz" !in cleaned && rawMate["wisdom"] != null) {
            cleaned["wiz"] = JsonCodec.asInt(rawMate["wisdom"])
        }
        val stats = JsonCodec.asList(rawMate["stats"])
        if (stats != null && stats.size >= 5) {
            cleaned["stats"] = stats.take(5).map { JsonCodec.asInt(it) }
        }
        if (styleOverride != null && styleOverride in 1..5) {
            cleaned["running_style"] = styleOverride
        } else if ("running_style" !in cleaned) {
            val alt = JsonCodec.asLongOrNull(rawMate["racingStyle"] ?: rawMate["style"])?.toInt()
            if (alt != null) {
                cleaned["running_style"] = if (alt in 1..5) alt else 2
            }
        }
        val apts = JsonCodec.asList(rawMate["aptitudes"])
        if (apts != null) {
            cleaned["aptitudes"] = apts.take(3).map { it?.toString() ?: "" }
        }
        val rawSkills = JsonCodec.asList(rawMate["skills"] ?: rawMate["skill_array"]) ?: emptyList()
        val skillArray = mutableListOf<Map<String, Int>>()
        for (item in rawSkills.take(64)) {
            when (item) {
                is Map<*, *> -> JsonCodec.asLongOrNull(item["skill_id"])?.let {
                    skillArray.add(mapOf("skill_id" to it.toInt()))
                }
                is List<*> -> if (item.isNotEmpty()) {
                    JsonCodec.asLongOrNull(item[0])?.let { skillArray.add(mapOf("skill_id" to it.toInt())) }
                }
                else -> JsonCodec.asLongOrNull(item)?.let { skillArray.add(mapOf("skill_id" to it.toInt())) }
            }
        }
        cleaned["skill_array"] = skillArray

        val roleStr = (roleOverride ?: rawMate["role"]?.toString() ?: "").trim().lowercase()
        if (roleStr.isNotEmpty() && roleStr != "auto") {
            cleaned["role"] = roleStr
            if ("deb" in roleStr) cleaned["is_debuffer"] = true
            else if ("block" in roleStr) cleaned["is_blocker"] = true
        } else {
            if (JsonCodec.asBool(rawMate["is_debuffer"], false) ||
                (JsonCodec.asInt(rawMate["style"], -1) == 6 && "racingStyle" in rawMate)
            ) {
                cleaned["is_debuffer"] = true
            }
            if (JsonCodec.asBool(rawMate["is_blocker"], false)) {
                cleaned["is_blocker"] = true
            }
        }
        @Suppress("UNCHECKED_CAST")
        return scrubPrivate(cleaned) as LinkedHashMap<String, Any?>
    }

    fun resolveCmOptionsForAccount(
        cmCfg: Map<String, Any?>?,
        rawAccountData: Map<String, Any?>? = null,
    ): LinkedHashMap<String, Any?>? {
        if (cmCfg == null || !JsonCodec.asBool(cmCfg["cm_mode"], false)) return null
        val byTid = trainedCharaIndex(rawAccountData)
        val resolvedMates = mutableListOf<Map<String, Any?>>()
        val mateRoles = JsonCodec.asList(cmCfg["mate_roles"]) ?: emptyList()
        val rawExplicit = JsonCodec.asList(cmCfg["cm_mates"])
        if (rawExplicit != null) {
            if (rawExplicit.size > 2) {
                throw IllegalArgumentException("Expected at most 2 teammates, got ${rawExplicit.size}")
            }
            rawExplicit.forEachIndexed { idx, item ->
                val m = JsonCodec.asMap(item) ?: return@forEachIndexed
                val rOv = mateRoles.getOrNull(idx)?.toString()?.takeIf { it.isNotEmpty() }
                resolvedMates.add(stripCmMate(m, roleOverride = rOv))
            }
        } else {
            val mateIds = JsonCodec.asList(cmCfg["mate_ids"]) ?: emptyList()
            val mateSnaps = JsonCodec.asList(cmCfg["mate_snapshots"]) ?: emptyList()
            val count = minOf(2, maxOf(mateIds.size, mateSnaps.size))
            for (idx in 0 until count) {
                val tid = JsonCodec.asLongOrNull(mateIds.getOrNull(idx)) ?: continue
                val rOv = mateRoles.getOrNull(idx)?.toString()?.takeIf { it.isNotEmpty() }
                val snap = JsonCodec.asMap(mateSnaps.getOrNull(idx))
                val found = byTid[tid]
                if (found != null) {
                    resolvedMates.add(stripCmMate(found, roleOverride = rOv))
                } else if (snap != null && JsonCodec.asLongOrNull(snap["_snap_tid"]) == tid) {
                    resolvedMates.add(stripCmMate(snap, roleOverride = rOv))
                } else {
                    throw IllegalArgumentException("Selected teammate veteran $tid not found in account veterans")
                }
            }
        }

        val cmRole = normalizeCmRole(cmCfg["cm_role"] ?: 0, cmCfg["cm_target"])
        val cmStyle = normalizeCmStyle(cmCfg["cm_style"] ?: 0)
        val envKeys = listOf("track", "distance", "ground", "surface", "ground_condition", "weather", "season", "course_id", "inout")
        val rawCourse = cmCfg["cm_course"]
        val hasEnvFields = rawCourse is Map<*, *> || envKeys.any { cmCfg[it] != null }
        val cmCourseOut: Any = if (hasEnvFields) {
            val cp: LinkedHashMap<String, Any?> = when (rawCourse) {
                is Map<*, *> -> JsonCodec.asMutableMap(rawCourse) as? LinkedHashMap<String, Any?> ?: linkedMapOf()
                is String -> if (rawCourse.isNotBlank()) linkedMapOf("slug" to rawCourse.trim()) else linkedMapOf()
                else -> linkedMapOf()
            }
            if ("surface" in cp && "ground" !in cp) {
                cp["ground"] = cp.remove("surface")
            }
            cmCfg["course_id"]?.let { cp["course_id"] = JsonCodec.asInt(it) }
            for (k in listOf("track", "inout", "ground_condition", "weather", "season")) {
                cmCfg[k]?.let { cp[k] = it }
            }
            cmCfg["distance"]?.let { cp["distance"] = JsonCodec.asInt(it) }
            when {
                cmCfg["ground"] != null -> cp["ground"] = cmCfg["ground"]
                cmCfg["surface"] != null -> cp["ground"] = cmCfg["surface"]
            }
            scrubPrivate(cp)!!
        } else {
            rawCourse ?: "sagittarius"
        }
        return linkedMapOf(
            "cm_mode" to true,
            "cm_course" to cmCourseOut,
            "cm_role" to cmRole,
            "cm_style" to cmStyle,
            "cm_mates" to resolvedMates,
        )
    }
}

package top.mayano.sweepy.core

class SkillShop(payload: Map<String, Any?>, private val evoTable: Map<String, Any?>? = null) {
    private data class Branch(val distance: Int, val style: Int)

    private data class SkillEntry(
        val skillId: Int,
        val rarity: Int,
        val groupId: Int,
        val groupRate: Int,
        val gradeValue: Int,
        val baseCost: Int,
        val branches: List<Branch>,
        val filterClauses: List<IntArray>,
    )

    private data class ShopContext(
        val budget: Int,
        val apts: IntArray,
        val ownedByGroup: HashMap<Int, SkillEntry>,
        val hintGroup: Map<Pair<Int, Int>, Int>,
        val hintSkill: Map<Int, Int>,
        val fastLearner: Boolean,
        val innate: Set<Int>,
    )

    private data class GroupOpt(val cost: Int, val net: Int, val chain: List<Int>)

    val skills: MutableMap<Int, Map<String, Any?>> = LinkedHashMap()
    private val typedSkills = HashMap<Int, SkillEntry>()
    private val evoMeta = HashMap<Int, SkillEntry>()
    private val groups = LinkedHashMap<Int, MutableList<SkillEntry>>()
    val innate: MutableMap<Int, MutableSet<Int>> = HashMap()
    val awakening: MutableMap<Int, MutableList<Pair<Int, Int>>> = HashMap()
    val names: MutableMap<Int, String> = HashMap()

    init {
        val rawInnate = JsonCodec.asMap(payload["innate"]) ?: emptyMap()
        for ((k, v) in rawInnate) {
            val cid = k.toIntOrNull() ?: continue
            val sids = (JsonCodec.asList(v) ?: emptyList()).mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }.toMutableSet()
            innate[cid] = sids
        }
        val rawAwakening = JsonCodec.asMap(payload["awakening"]) ?: emptyMap()
        for ((k, v) in rawAwakening) {
            val cid = k.toIntOrNull() ?: continue
            val pairs = mutableListOf<Pair<Int, Int>>()
            for (item in JsonCodec.asList(v) ?: emptyList()) {
                val p = JsonCodec.asList(item) ?: continue
                if (p.size >= 2) {
                    pairs.add(JsonCodec.asInt(p[0]) to JsonCodec.asInt(p[1]))
                }
            }
            awakening[cid] = pairs
        }
        val rawNames = JsonCodec.asMap(payload["names"]) ?: emptyMap()
        for ((k, v) in rawNames) {
            val sid = k.toIntOrNull() ?: continue
            val text = v?.toString()?.takeIf { it.isNotEmpty() } ?: continue
            names[sid] = text
        }
        val rows = JsonCodec.asList(payload["skills"]) ?: emptyList()
        for (item in rows) {
            val row = JsonCodec.asList(item) ?: continue
            if (row.size < 6) continue
            val skillId = JsonCodec.asInt(row[0])
            val rarity = JsonCodec.asInt(row[1])
            val groupId = JsonCodec.asInt(row[2])
            val groupRate = JsonCodec.asInt(row[3])
            val gradeValue = JsonCodec.asInt(row[4])
            val baseCost = JsonCodec.asInt(row[5])
            val cond1 = if (row.size > 6) row[6] else ""
            val cond2 = if (row.size > 7) row[7] else ""
            val branches = parseBranches(cond1, cond2)
            val filterClauses = compileFilterClauses(cond1, cond2)
            val entry = SkillEntry(skillId, rarity, groupId, groupRate, gradeValue, baseCost, branches, filterClauses)
            typedSkills[skillId] = entry
            skills[skillId] = mapOf(
                "skill_id" to skillId,
                "rarity" to rarity,
                "group_id" to groupId,
                "group_rate" to groupRate,
                "grade_value" to gradeValue,
                "base_cost" to baseCost,
            )
            if (gradeValue > 0 && groupRate >= 1) {
                groups.getOrPut(groupId) { mutableListOf() }.add(entry)
            }
        }
        for (entries in groups.values) {
            entries.sortBy { it.groupRate }
        }
        val rawEvoMeta = JsonCodec.asMap(evoTable?.get("evo_meta")) ?: emptyMap()
        for ((k, v) in rawEvoMeta) {
            val evoSid = k.toIntOrNull() ?: continue
            val row = JsonCodec.asList(v) ?: continue
            if (row.isEmpty()) continue
            val gv = JsonCodec.asInt(row[0])
            val c1 = if (row.size > 1) row[1] else ""
            val c2 = if (row.size > 2) row[2] else ""
            evoMeta[evoSid] = SkillEntry(evoSid, 6, 0, 0, gv, 0, parseBranches(c1, c2), compileFilterClauses(c1, c2))
        }
    }

    private fun parseBranches(cond1: Any?, cond2: Any?): List<Branch> {
        val branches = mutableListOf<Branch>()
        for (rawCond in listOf(cond1?.toString() ?: "", cond2?.toString() ?: "")) {
            val cond = rawCond.trim()
            if (cond.isEmpty() || cond == "0") continue
            var unconditional = false
            for (chunk in cond.split('@')) {
                var distance = 0
                var style = 0
                var hasPredicate = false
                for (token in chunk.split('&')) {
                    val m = BRANCH_TOKEN.matchEntire(token.trim()) ?: continue
                    hasPredicate = true
                    val kind = m.groupValues[1]
                    val v = m.groupValues[2].toInt()
                    if (kind == "distance_type" && distance == 0) distance = v
                    else if (kind == "running_style" && style == 0) style = v
                }
                if (!hasPredicate) {
                    unconditional = true
                    break
                }
                branches.add(Branch(distance, style))
            }
            if (unconditional) return emptyList()
        }
        return branches
    }

    private fun aptNd(rank: Int): Pair<Int, Int> {
        val value = rank.coerceIn(1, 8)
        return when {
            value == 1 -> 7 to 10
            value <= 4 -> 8 to 10
            value <= 6 -> 9 to 10
            else -> 11 to 10
        }
    }

    private fun aptitudes(chara: Map<String, Any?>): IntArray = IntArray(APTITUDE_DEFAULTS.size) { i ->
        val (key, def) = APTITUDE_DEFAULTS[i]
        JsonCodec.asLongOrNull(chara[key])?.toInt() ?: def
    }

    private fun score(entry: SkillEntry, apts: IntArray): Int {
        val grade = entry.gradeValue
        if (entry.branches.isEmpty()) return grade
        var bestN = 0
        var bestD = 1
        for (b in entry.branches) {
            var n = 1
            var d = 1
            if (b.distance in 1..4) {
                val (fn, fd) = aptNd(apts[1 + b.distance])
                n *= fn
                d *= fd
            }
            if (b.style in 1..4) {
                val (fn, fd) = aptNd(apts[5 + b.style])
                n *= fn
                d *= fd
            }
            if (bestN == 0 || n * bestD > bestN * d) {
                bestN = n
                bestD = d
            }
        }
        return if (grade >= 0) {
            (2 * grade * bestN + bestD) / (2 * bestD)
        } else {
            -((2 * (-grade) * bestN + bestD) / (2 * bestD))
        }
    }

    private fun hints(chara: Map<String, Any?>): Pair<Map<Pair<Int, Int>, Int>, Map<Int, Int>> {
        val byGroup = HashMap<Pair<Int, Int>, Int>()
        val bySkill = HashMap<Int, Int>()
        for (item in JsonCodec.asList(chara["skill_tips_array"]) ?: emptyList()) {
            val tip = JsonCodec.asMap(item) ?: continue
            val level = JsonCodec.asInt(tip["level"] ?: tip["skill_level"] ?: tip["tips_level"], 0)
            if (tip.containsKey("group_id") && tip.containsKey("rarity")) {
                val key = JsonCodec.asInt(tip["group_id"]) to JsonCodec.asInt(tip["rarity"])
                byGroup[key] = maxOf(byGroup[key] ?: 0, level)
            } else if (tip.containsKey("group_id")) {
                val key = JsonCodec.asInt(tip["group_id"]) to 1
                byGroup[key] = maxOf(byGroup[key] ?: 0, level)
            }
            if (tip.containsKey("skill_id")) {
                val sid = JsonCodec.asInt(tip["skill_id"])
                bySkill[sid] = maxOf(bySkill[sid] ?: 0, level)
            }
        }
        return byGroup to bySkill
    }

    private fun unlockedCardSkills(chara: Map<String, Any?>): Set<Int> {
        val cardId = JsonCodec.asInt(chara["card_id"], 0)
        val talentLevel = JsonCodec.asInt(chara["talent_level"], 1)
        val unlocked = HashSet<Int>(innate[cardId] ?: emptySet())
        for ((needRank, sid) in awakening[cardId] ?: emptyList()) {
            if (talentLevel >= needRank && sid > 0) unlocked.add(sid)
        }
        return unlocked
    }

    private fun shopContext(chara: Map<String, Any?>): ShopContext {
        val budget = JsonCodec.asInt(chara["skill_point"], 0)
        val apts = aptitudes(chara)
        val ownedByGroup = HashMap<Int, SkillEntry>()
        for (item in JsonCodec.asList(chara["skill_array"]) ?: emptyList()) {
            val row = JsonCodec.asMap(item) ?: continue
            val entry = typedSkills[JsonCodec.asInt(row["skill_id"], 0)] ?: continue
            val prev = ownedByGroup[entry.groupId]
            if (prev == null || entry.groupRate > prev.groupRate) {
                ownedByGroup[entry.groupId] = entry
            }
        }
        val (hintGroup, hintSkill) = hints(chara)
        val effects = (JsonCodec.asList(chara["chara_effect_id_array"]) ?: emptyList())
            .mapNotNull { JsonCodec.asLongOrNull(it)?.toInt() }
            .toSet()
        val fastLearner = (7 in effects) || JsonCodec.asBool(chara["fast_learner"], false)
        val unlocked = unlockedCardSkills(chara)
        return ShopContext(budget, apts, ownedByGroup, hintGroup, hintSkill, fastLearner, unlocked)
    }

    private fun solveMckp(budget: Int, options: List<List<GroupOpt>>): Pair<List<Int>, Int> {
        if (budget <= 0 || options.isEmpty()) return emptyList<Int>() to 0
        var best = IntArray(budget + 1) { -1 }
        best[0] = 0
        val parents = mutableListOf<HashMap<Int, Pair<Int, List<Int>>>>()
        for (groupOpts in options) {
            val nxt = best.copyOf()
            val choices = HashMap<Int, Pair<Int, List<Int>>>()
            for (spent in 0..budget) {
                val base = best[spent]
                if (base < 0) continue
                for (opt in groupOpts) {
                    val total = spent + opt.cost
                    if (total <= budget && base + opt.net > nxt[total]) {
                        nxt[total] = base + opt.net
                        choices[total] = spent to opt.chain
                    }
                }
            }
            best = nxt
            parents.add(choices)
        }
        var bestSpent = 0
        var bestValue = 0
        for (spent in 0..budget) {
            if (best[spent] > bestValue) {
                bestValue = best[spent]
                bestSpent = spent
            }
        }
        if (bestValue <= 0) return emptyList<Int>() to 0
        val chosen = mutableListOf<Int>()
        var cur = bestSpent
        for (idx in options.indices.reversed()) {
            val choice = parents[idx][cur] ?: continue
            chosen.addAll(choice.second.asReversed())
            cur = choice.first
        }
        chosen.reverse()
        return chosen to bestSpent
    }

    fun matchesFilter(skillId: Int, filterMasks: List<Int>?): Boolean {
        val masks = normalizeFilterMasks(filterMasks)
        val entry = typedSkills[skillId] ?: return false
        return entryMatchesFilterMasks(entry, masks)
    }

    private fun unlockedEvoByBase(chara: Map<String, Any?>): Map<Int, List<SkillEntry>> {
        val table = evoTable ?: return emptyMap()
        if (evoMeta.isEmpty()) return emptyMap()
        val upgradeArr = JsonCodec.asList(chara["skill_upgrade_info_array"]) ?: return emptyMap()
        if (upgradeArr.isEmpty()) return emptyMap()
        val descMap = JsonCodec.asMap(table["desc"]) ?: emptyMap()
        val condToDesc = JsonCodec.asMap(table["cond_to_desc"]) ?: emptyMap()
        val groupsMap = JsonCodec.asMap(table["groups"]) ?: emptyMap()
        val baseMap = JsonCodec.asMap(table["base_skill"]) ?: emptyMap()
        val cardId = JsonCodec.asInt(chara["card_id"], 0)
        val talentLevel = JsonCodec.asInt(chara["talent_level"], 0)
        val ownedSkills = HashSet<Int>()
        for (item in JsonCodec.asList(chara["skill_array"]) ?: emptyList()) {
            val row = JsonCodec.asMap(item) ?: continue
            val sid = JsonCodec.asLongOrNull(row["skill_id"])?.toInt() ?: continue
            ownedSkills.add(sid)
        }
        val prog = HashMap<Int, Pair<Int, Int>>()
        val byDesc = HashMap<Int, MutableList<Pair<Int, Int>>>()
        val seenDids = ArrayList<Int>()
        for (item in upgradeArr) {
            val entry = JsonCodec.asMap(item) ?: continue
            val cidU = JsonCodec.asLongOrNull(entry["condition_id"])?.toInt() ?: continue
            val pair = JsonCodec.asInt(entry["current_count"], 0) to JsonCodec.asInt(entry["total_count"], 1)
            prog[cidU] = pair
            val did = JsonCodec.asLongOrNull(condToDesc[cidU.toString()])?.toInt() ?: continue
            if (did !in byDesc) seenDids.add(did)
            byDesc.getOrPut(did) { mutableListOf() }.add(pair)
        }
        val out = HashMap<Int, MutableList<SkillEntry>>()
        for (did in seenDids) {
            val rawDesc = JsonCodec.asList(descMap[did.toString()]) ?: continue
            if (rawDesc.size < 3) continue
            val descCardId = JsonCodec.asInt(rawDesc[0], 0)
            val descRank = JsonCodec.asInt(rawDesc[1], 0)
            val evoSid = JsonCodec.asInt(rawDesc[2], 0)
            if (cardId > 0 && descCardId > 0 && descCardId != cardId) continue
            if (evoSid <= 0) continue
            if (talentLevel > 0 && talentLevel < descRank) continue
            if (evoSid in ownedSkills) continue
            val evoEntry = evoMeta[evoSid] ?: continue
            val baseSid = JsonCodec.asLongOrNull(baseMap["$cardId:$descRank"])?.toInt() ?: continue
            if (baseSid <= 0) continue
            val unlocked = if (did.toString() in groupsMap) {
                val groupsObj = JsonCodec.asMap(groupsMap[did.toString()])
                if (!groupsObj.isNullOrEmpty()) {
                    groupsObj.values.all { rawCids ->
                        val cids = JsonCodec.asList(rawCids) ?: return@all false
                        cids.isNotEmpty() && cids.any { rawCid ->
                            val cidU = JsonCodec.asLongOrNull(rawCid)?.toInt() ?: return@any false
                            val p = prog[cidU] ?: return@any false
                            p.second > 0 && p.first >= p.second
                        }
                    }
                } else {
                    false
                }
            } else {
                val rows = byDesc[did]
                !rows.isNullOrEmpty() && rows.all { (cur, total) -> total > 0 && cur >= total }
            }
            if (unlocked) out.getOrPut(baseSid) { mutableListOf() }.add(evoEntry)
        }
        return out
    }

    fun optimal(
        chara: Map<String, Any?>,
        filterMasks: List<Int>? = null,
        rejectedSkills: Collection<Int>? = null,
    ): List<Int> {
        val ctx = shopContext(chara)
        val budget = ctx.budget
        if (budget <= 0) return emptyList()
        val masks = normalizeFilterMasks(filterMasks)
        val rejected = rejectedSkills?.toHashSet() ?: emptySet()
        val evoByBase = unlockedEvoByBase(chara)

        fun hintLevel(entry: SkillEntry): Int {
            val own = ctx.hintSkill[entry.skillId] ?: 0
            val grouped = ctx.hintGroup[entry.groupId to entry.rarity] ?: 0
            return maxOf(own, grouped).coerceIn(0, 5)
        }

        fun tierCost(entry: SkillEntry): Int {
            val discount = minOf(100, HINT_DISCOUNT[hintLevel(entry)] + if (ctx.fastLearner) 10 else 0)
            return maxOf(10, (entry.baseCost * (100 - discount)) / 100)
        }

        val options = mutableListOf<List<GroupOpt>>()
        for (entries in groups.values) {
            val owned = ctx.ownedByGroup[entries[0].groupId]
            val ownedRate = owned?.groupRate ?: 0
            if (ownedRate < 0) continue
            val anyHint = entries.any { hintLevel(it) > 0 }
            val anyInnate = entries.any { it.skillId in ctx.innate }
            if (!anyHint && !anyInnate) continue
            val oldScore = if (owned != null) score(owned, ctx.apts) else 0
            val groupOptions = mutableListOf<GroupOpt>()
            var cumulative = 0
            val chain = mutableListOf<Int>()
            var blockedChain = false
            for (entry in entries) {
                if (entry.groupRate <= ownedRate) continue
                if (entry.skillId in rejected) blockedChain = true
                if (blockedChain) break
                cumulative += tierCost(entry)
                chain.add(entry.skillId)
                val legal = if (entry.rarity == 1) {
                    anyHint || anyInnate
                } else {
                    hintLevel(entry) > 0 || entry.skillId in ctx.innate
                }
                if (!legal) continue
                val evos = evoByBase[entry.skillId]
                val entryOk = entryMatchesFilterMasks(entry, masks)
                val evoOk = evos?.filter { entryMatchesFilterMasks(it, masks) } ?: emptyList()
                if (!entryOk && evoOk.isEmpty()) continue
                var candScore = if (entryOk) score(entry, ctx.apts) else 0
                for (ev in evoOk) {
                    candScore = maxOf(candScore, score(ev, ctx.apts))
                }
                val net = candScore - oldScore
                if (net > 0 && cumulative <= budget) {
                    groupOptions.add(GroupOpt(cumulative, net, chain.toList()))
                }
            }
            if (groupOptions.isNotEmpty()) {
                options.add(groupOptions)
            }
        }
        return solveMckp(budget, options).first
    }

    fun buyWhitelistFirst(
        chara: Map<String, Any?>,
        skillWhitelist: List<Int>,
        skillPriorities: Map<*, *>? = null,
        rejectedSkills: Collection<Int>? = null,
    ): Pair<List<Int>, Int> {
        val ctx = shopContext(chara)
        if (ctx.budget <= 0 || skillWhitelist.isEmpty()) return emptyList<Int>() to 0
        val orderedRaw = ArrayList<Int>()
        val seenRaw = HashSet<Int>()
        for (sid in skillWhitelist) {
            if (sid > 0 && seenRaw.add(sid)) orderedRaw.add(sid)
        }
        if (orderedRaw.isEmpty()) return emptyList<Int>() to 0
        val prioMap = HashMap<Int, Int>()
        if (skillPriorities != null) {
            for ((rawK, rawV) in skillPriorities) {
                if (rawK == null || rawK is Boolean || rawV == null || rawV is Boolean) continue
                val kInt = when (rawK) {
                    is Number -> rawK.toInt()
                    else -> rawK.toString().trim().toIntOrNull()
                } ?: continue
                val vInt = JsonCodec.asLongOrNull(rawV)?.toInt() ?: continue
                if (vInt in SKILL_PRIORITY_LEVELS) prioMap[kInt] = vInt
            }
        }
        val ranked = orderedRaw.mapIndexed { idx, sid ->
            Triple(prioMap[sid] ?: DEFAULT_SKILL_PRIORITY, idx, sid)
        }.sortedWith(compareBy({ it.first }, { it.second }))
        val rejected = rejectedSkills?.toHashSet() ?: emptySet()

        fun hintLevel(entry: SkillEntry): Int {
            val own = ctx.hintSkill[entry.skillId] ?: 0
            val grouped = ctx.hintGroup[entry.groupId to entry.rarity] ?: 0
            return maxOf(own, grouped).coerceIn(0, 5)
        }

        fun tierCost(entry: SkillEntry): Int {
            val discount = minOf(100, HINT_DISCOUNT[hintLevel(entry)] + if (ctx.fastLearner) 10 else 0)
            return maxOf(10, (entry.baseCost * (100 - discount)) / 100)
        }

        var remBudget = ctx.budget
        var totalSpent = 0
        val chosen = ArrayList<Int>()
        val chosenSet = HashSet<Int>()
        for ((_, _, sid) in ranked) {
            val target = typedSkills[sid] ?: continue
            val gid = target.groupId
            val entries = groups[gid] ?: continue
            val owned = ctx.ownedByGroup[gid]
            val ownedRate = owned?.groupRate ?: 0
            val targetRate = target.groupRate
            if (ownedRate < 0 || targetRate <= ownedRate) continue
            val anyHint = entries.any { hintLevel(it) > 0 }
            val anyInnate = entries.any { it.skillId in ctx.innate }
            if (!anyHint && !anyInnate) continue
            val legal = if (target.rarity == 1) {
                anyHint || anyInnate
            } else {
                hintLevel(target) > 0 || sid in ctx.innate
            }
            if (!legal) continue
            val chain = ArrayList<Int>()
            var chainCost = 0
            var blocked = false
            for (entry in entries) {
                if (entry.groupRate <= ownedRate) continue
                if (entry.groupRate > targetRate) break
                if (entry.skillId in rejected) {
                    blocked = true
                    break
                }
                chainCost += tierCost(entry)
                chain.add(entry.skillId)
            }
            if (blocked || chain.isEmpty() || chain.last() != sid || chainCost > remBudget) continue
            for (cSid in chain) {
                if (chosenSet.add(cSid)) chosen.add(cSid)
            }
            remBudget -= chainCost
            totalSpent += chainCost
            ctx.ownedByGroup[gid] = target
            if (remBudget <= 0) break
        }
        return chosen to totalSpent
    }

    fun planTerminalSkills(
        chara: Map<String, Any?>,
        purchaseMode: String = "auto",
        filterMasks: List<Int>? = null,
        skillWhitelist: List<Int>? = null,
        skillPriorities: Map<*, *>? = null,
        skillBlacklist: Collection<Int>? = null,
        fallbackScoremax: Boolean = true,
        rejectedSkills: Collection<Int>? = null,
    ): List<Int> {
        val mode = purchaseMode.trim().lowercase().ifEmpty { "auto" }
        if (mode == "manual") return emptyList()
        val baseRejected = HashSet<Int>(rejectedSkills.orEmpty())
        val autoRejected = HashSet<Int>(baseRejected)
        for (sid in skillBlacklist.orEmpty()) {
            if (sid > 0) autoRejected.add(sid)
        }
        if (mode == "auto") {
            if (!fallbackScoremax) return emptyList()
            return optimal(chara, filterMasks = filterMasks, rejectedSkills = autoRejected)
        }
        if (mode == "whitelist") {
            val (wlChosen, spent) = buyWhitelistFirst(
                chara,
                skillWhitelist.orEmpty(),
                skillPriorities = skillPriorities,
                rejectedSkills = baseRejected,
            )
            if (!fallbackScoremax) return wlChosen
            val remBudget = maxOf(0, JsonCodec.asInt(chara["skill_point"], 0) - spent)
            if (remBudget <= 0) return wlChosen
            if (wlChosen.isEmpty()) {
                return optimal(chara, filterMasks = filterMasks, rejectedSkills = autoRejected)
            }
            val remChara = LinkedHashMap(chara)
            remChara["skill_point"] = remBudget
            val existing = ArrayList<Any?>(JsonCodec.asList(chara["skill_array"]).orEmpty())
            for (sid in wlChosen) {
                existing.add(mapOf("skill_id" to sid, "level" to 1))
            }
            remChara["skill_array"] = existing
            val extra = optimal(remChara, filterMasks = filterMasks, rejectedSkills = autoRejected)
            val seen = HashSet<Int>(wlChosen)
            val combined = ArrayList<Int>(wlChosen)
            for (sid in extra) {
                if (seen.add(sid)) combined.add(sid)
            }
            return combined
        }
        return emptyList()
    }

    fun skillMetaMap(): LinkedHashMap<String, List<Int>> {
        val out = LinkedHashMap<String, List<Int>>(typedSkills.size)
        for ((sid, entry) in typedSkills) {
            out[sid.toString()] = listOf(entry.baseCost, entry.gradeValue)
        }
        return out
    }

    fun skillName(skillId: Int): String = names[skillId] ?: skillId.toString()

    fun bundle(
        chara: Map<String, Any?>?,
        purchaseMode: String = "auto",
        filterMasks: List<Int>? = null,
        skillWhitelist: List<Int>? = null,
        skillPriorities: Map<*, *>? = null,
        skillBlacklist: Collection<Int>? = null,
        fallbackScoremax: Boolean = true,
        rejectedSkills: Collection<Int>? = null,
    ): List<Map<String, Int>> {
        if (chara == null) return emptyList()
        return runCatching {
            planTerminalSkills(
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
            .getOrElse { emptyList() }
            .map { mapOf("skill_id" to it, "level" to 1) }
    }

    companion object {
        private val HINT_DISCOUNT = intArrayOf(0, 10, 20, 30, 35, 40)
        private val BRANCH_TOKEN = Regex("(distance_type|running_style)==([1-4])")
        private val PRED_TOKEN = Regex("([a-zA-Z0-9_]+)(==|!=|>=|<=|>|<)(-?\\d+)")
        private val FILTER_ROW_WIDTHS = intArrayOf(14, 4, 2, 4, 2, 4, 4, 4, 2)
        private val FILTER_FULL_MASKS = IntArray(FILTER_ROW_WIDTHS.size) { (1 shl FILTER_ROW_WIDTHS[it]) - 1 }
        private val TRACK_IDS = intArrayOf(
            10001, 10002, 10003, 10004, 10005, 10006, 10007, 10008, 10009, 10010,
            10101, 10103, 10104, 10105,
        )
        private val FILTER_ROW_SPECS: List<Triple<String, Int, Map<Int, Int>>> = listOf(
            Triple("track_id", 0, TRACK_IDS.indices.associateWith { TRACK_IDS[it] }),
            Triple("distance_type", 1, mapOf(0 to 1, 1 to 2, 2 to 3, 3 to 4)),
            Triple("is_basis_distance", 2, mapOf(0 to 1, 1 to 0)),
            Triple("running_style", 3, mapOf(0 to 1, 1 to 2, 2 to 3, 3 to 4)),
            Triple("ground_type", 4, mapOf(0 to 1, 1 to 2)),
            Triple("weather", 6, mapOf(0 to 1, 1 to 2, 2 to 3, 3 to 4)),
            Triple("ground_condition", 7, mapOf(0 to 1, 1 to 2, 2 to 3, 3 to 4)),
            Triple("rotation", 8, mapOf(0 to 1, 1 to 2)),
        )
        private val SEASON_BIT_VALS: Map<Int, IntArray> = mapOf(
            0 to intArrayOf(1, 5),
            1 to intArrayOf(2),
            2 to intArrayOf(3),
            3 to intArrayOf(4),
        )
        private val APTITUDE_DEFAULTS = listOf(
            "proper_ground_turf" to 7,
            "proper_ground_dirt" to 1,
            "proper_distance_short" to 4,
            "proper_distance_mile" to 6,
            "proper_distance_middle" to 7,
            "proper_distance_long" to 6,
            "proper_running_style_nige" to 6,
            "proper_running_style_senko" to 7,
            "proper_running_style_sashi" to 7,
            "proper_running_style_oikomi" to 4,
        )

        private fun opMatch(value: Int, op: String, rhs: Int): Boolean = when (op) {
            "==" -> value == rhs
            "!=" -> value != rhs
            ">=" -> value >= rhs
            "<=" -> value <= rhs
            ">" -> value > rhs
            "<" -> value < rhs
            else -> false
        }

        private fun clauseReqMasks(clause: String): Pair<Boolean, IntArray> {
            val byKey = HashMap<String, MutableList<Pair<String, Int>>>()
            for (m in PRED_TOKEN.findAll(clause)) {
                val key = m.groupValues[1]
                val op = m.groupValues[2]
                val rhs = m.groupValues[3].toIntOrNull() ?: continue
                byKey.getOrPut(key) { mutableListOf() }.add(op to rhs)
            }
            val req = IntArray(9)
            for ((key, rIdx, bitToVal) in FILTER_ROW_SPECS) {
                val preds = byKey[key] ?: continue
                var mask = 0
                for ((bit, actualVal) in bitToVal) {
                    if (preds.all { (op, rhs) -> opMatch(actualVal, op, rhs) }) {
                        mask = mask or (1 shl bit)
                    }
                }
                if (mask == 0) {
                    if (
                        key == "track_id" &&
                        preds.any { (op, rhs) ->
                            op == "==" &&
                                rhs > 0 &&
                                rhs !in bitToVal.values &&
                                preds.all { (op2, rhs2) -> opMatch(rhs, op2, rhs2) }
                        }
                    ) {
                        req[0] = -1
                        continue
                    }
                    return false to IntArray(9)
                }
                req[rIdx] = mask
            }
            val seasonPreds = byKey["season"]
            if (seasonPreds != null) {
                var mask = 0
                for ((bit, vals) in SEASON_BIT_VALS) {
                    if (vals.any { v -> seasonPreds.all { (op, rhs) -> opMatch(v, op, rhs) } }) {
                        mask = mask or (1 shl bit)
                    }
                }
                if (mask == 0) return false to IntArray(9)
                req[5] = mask
            }
            return true to req
        }

        private fun compileFilterClauses(cond1: Any?, cond2: Any?): List<IntArray> {
            val clauses = mutableListOf<IntArray>()
            val seen = HashSet<List<Int>>()
            var anyCond = false
            for (rawCond in listOf(cond1?.toString() ?: "", cond2?.toString() ?: "")) {
                val text = rawCond.trim()
                if (text.isEmpty() || text == "0") continue
                anyCond = true
                for (chunk in text.split('@')) {
                    val (ok, req) = clauseReqMasks(chunk)
                    if (ok && seen.add(req.toList())) {
                        clauses.add(req)
                    }
                }
            }
            if (!anyCond) return listOf(IntArray(9))
            return clauses
        }

        fun normalizeFilterMasks(rawMasks: List<Int>?): IntArray {
            val out = FILTER_FULL_MASKS.copyOf()
            if (rawMasks == null) return out
            for (rIdx in FILTER_ROW_WIDTHS.indices) {
                if (rIdx >= rawMasks.size) break
                val full = FILTER_FULL_MASKS[rIdx]
                val masked = rawMasks[rIdx] and full
                out[rIdx] = if (masked > 0) masked else full
            }
            return out
        }

        private fun entryMatchesFilterMasks(entry: SkillEntry, masks: IntArray): Boolean {
            if (masks.contentEquals(FILTER_FULL_MASKS)) return true
            val clauses = entry.filterClauses
            if (clauses.isEmpty()) return false
            for (req in clauses) {
                var ok = true
                for (rIdx in 0 until 9) {
                    val need = req[rIdx]
                    if (need < 0) {
                        if (masks[rIdx] != FILTER_FULL_MASKS[rIdx]) {
                            ok = false
                            break
                        }
                    } else if (need != 0 && (need and masks[rIdx]) == 0) {
                        ok = false
                        break
                    }
                }
                if (ok) return true
            }
            return false
        }

        fun resolveTerminalEvolutions(
            chara: Map<String, Any?>?,
            evoTable: Map<String, Any?>?,
        ): List<Int> {
            if (chara == null || evoTable == null) return emptyList()
            val upgradeArr = JsonCodec.asList(chara["skill_upgrade_info_array"]) ?: return emptyList()
            if (upgradeArr.isEmpty()) return emptyList()
            val descMap = JsonCodec.asMap(evoTable["desc"]) ?: emptyMap()
            val condToDesc = JsonCodec.asMap(evoTable["cond_to_desc"]) ?: emptyMap()
            val groupsMap = JsonCodec.asMap(evoTable["groups"]) ?: emptyMap()
            val baseMap = JsonCodec.asMap(evoTable["base_skill"]) ?: emptyMap()

            val ownedSkills = HashSet<Int>()
            for (item in JsonCodec.asList(chara["skill_array"]) ?: emptyList()) {
                val row = JsonCodec.asMap(item) ?: continue
                val sid = JsonCodec.asLongOrNull(row["skill_id"])?.toInt() ?: continue
                ownedSkills.add(sid)
            }
            val cardId = JsonCodec.asInt(chara["card_id"], 0)
            val talentLevel = JsonCodec.asInt(chara["talent_level"], 0)

            val prog = HashMap<Int, Pair<Int, Int>>()
            val byDesc = HashMap<Int, MutableList<Pair<Int, Int>>>()
            val seenDids = ArrayList<Int>()
            for (item in upgradeArr) {
                val entry = JsonCodec.asMap(item) ?: continue
                val cidU = JsonCodec.asLongOrNull(entry["condition_id"])?.toInt() ?: continue
                val pair = JsonCodec.asInt(entry["current_count"], 0) to JsonCodec.asInt(entry["total_count"], 1)
                prog[cidU] = pair
                val did = JsonCodec.asLongOrNull(condToDesc[cidU.toString()])?.toInt() ?: continue
                if (did !in byDesc) seenDids.add(did)
                byDesc.getOrPut(did) { mutableListOf() }.add(pair)
            }

            val evoCands = ArrayList<Int>()
            val usedBaseSkills = HashSet<Int>()
            for (did in seenDids) {
                val rawDesc = JsonCodec.asList(descMap[did.toString()]) ?: continue
                if (rawDesc.size < 3) continue
                val descCardId = JsonCodec.asInt(rawDesc[0], 0)
                val descRank = JsonCodec.asInt(rawDesc[1], 0)
                val evoSid = JsonCodec.asInt(rawDesc[2], 0)
                if (cardId > 0 && descCardId > 0 && descCardId != cardId) continue
                if (evoSid <= 0) continue
                if (talentLevel > 0 && talentLevel < descRank) continue
                if (evoSid in ownedSkills || evoSid in evoCands) continue
                val baseSid = JsonCodec.asLongOrNull(baseMap["$cardId:$descRank"])?.toInt() ?: continue
                if (baseSid <= 0 || baseSid !in ownedSkills || baseSid in usedBaseSkills) continue
                val unlocked = if (did.toString() in groupsMap) {
                    val groupsObj = JsonCodec.asMap(groupsMap[did.toString()])
                    if (!groupsObj.isNullOrEmpty()) {
                        groupsObj.values.all { rawCids ->
                            val cids = JsonCodec.asList(rawCids) ?: return@all false
                            cids.isNotEmpty() && cids.any { rawCid ->
                                val cidU = JsonCodec.asLongOrNull(rawCid)?.toInt() ?: return@any false
                                val p = prog[cidU] ?: return@any false
                                p.second > 0 && p.first >= p.second
                            }
                        }
                    } else {
                        false
                    }
                } else {
                    val rows = byDesc[did]
                    !rows.isNullOrEmpty() && rows.all { (cur, total) -> total > 0 && cur >= total }
                }
                if (unlocked) {
                    usedBaseSkills.add(baseSid)
                    evoCands.add(evoSid)
                }
            }
            return evoCands
        }
    }
}

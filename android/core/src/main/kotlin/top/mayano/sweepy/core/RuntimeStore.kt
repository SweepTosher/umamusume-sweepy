package top.mayano.sweepy.core

import java.io.File
import java.net.URI
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.PosixFilePermissions
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

object AppConstants {
    const val CM_ENABLED = false
    const val UQL_ENABLED = true
    const val DEFAULT_UQL_URL = "https://mayano.top/bourbongpt"
    const val DEFAULT_SCENARIO_ID = 5
    const val DEFAULT_MODEL_MODE = "scoremaxxer"
}

fun resolveUqlUrl(rawUrl: String? = null): String {
    val candidate = (rawUrl ?: System.getenv("SWEEPY_UQL_URL") ?: AppConstants.DEFAULT_UQL_URL).trim().trimEnd('/')
    return validateBrainUrl(candidate.ifEmpty { AppConstants.DEFAULT_UQL_URL })
}

const val DEFAULT_SCENARIO_ID = AppConstants.DEFAULT_SCENARIO_ID
const val DEFAULT_MODEL_MODE = AppConstants.DEFAULT_MODEL_MODE

val MODEL_MODES: List<String> = listOf("scoremaxxer", "parent_farmer", "ace_factory")

data class ModelMeta(
    val label: String,
)

val MODEL_METADATA: Map<String, ModelMeta> = linkedMapOf(
    "scoremaxxer" to ModelMeta("Scoremaxxer"),
    "parent_farmer" to ModelMeta("Parent Farmer"),
    "ace_factory" to ModelMeta("Ace Factory"),
)

data class ScenarioSpec(
    val id: Int,
    val slug: String,
    val label: String,
    val models: Map<String, Boolean>,
)

val SCENARIO_REGISTRY: Map<Int, ScenarioSpec> = linkedMapOf(
    5 to ScenarioSpec(
        id = 5,
        slug = "grand_masters",
        label = "Grand Masters",
        models = linkedMapOf(
            "scoremaxxer" to true,
            "parent_farmer" to true,
            "ace_factory" to false,
        ),
    ),
)

private val SCENARIO_ALIASES: Map<String, Int> = mapOf(
    "5" to 5,
    "gm" to 5,
    "venus" to 5,
    "grand_masters" to 5,
    "grand-masters" to 5,
    "grandmasters" to 5,
)

private val MODEL_ALIASES: Map<String, String> = mapOf(
    "scoremaxxer" to "scoremaxxer",
    "score" to "scoremaxxer",
    "scoremax" to "scoremaxxer",
    "parent_farmer" to "parent_farmer",
    "parent-farmer" to "parent_farmer",
    "parent" to "parent_farmer",
    "parents" to "parent_farmer",
    "ace_factory" to "ace_factory",
    "ace-factory" to "ace_factory",
    "ace" to "ace_factory",
    "cm" to "ace_factory",
)

class ModeSealedException(message: String) : RuntimeException(message)

fun supportedScenarioIds(): List<Int> = SCENARIO_REGISTRY.keys.toList()

fun isScenarioSupported(scenarioId: Any?): Boolean {
    if (scenarioId == null || scenarioId is Boolean) return false
    val iv = when (scenarioId) {
        is Number -> scenarioId.toInt()
        is String -> scenarioId.trim().toIntOrNull() ?: return false
        else -> return false
    }
    return iv in SCENARIO_REGISTRY
}

fun normalizeScenarioId(raw: Any?, default: Int = DEFAULT_SCENARIO_ID): Int {
    if (raw == null || raw is Boolean) return default
    val iv = when (raw) {
        is String -> {
            val key = raw.trim().lowercase()
            if (key.isEmpty()) return default
            SCENARIO_ALIASES[key] ?: key.toIntOrNull() ?: return default
        }
        is Number -> raw.toInt()
        else -> return default
    }
    return if (iv in SCENARIO_REGISTRY) iv else default
}

fun normalizeModelMode(raw: Any?, default: String = DEFAULT_MODEL_MODE): String {
    if (raw == null || raw is Boolean) return default
    val key = raw.toString().trim().lowercase()
    if (key.isEmpty()) return default
    return MODEL_ALIASES[key] ?: default
}

fun scenarioLabel(scenarioId: Any?): String {
    if (isScenarioSupported(scenarioId)) {
        val iv = when (scenarioId) {
            is Number -> scenarioId.toInt()
            is String -> scenarioId.trim().toInt()
            else -> -1
        }
        SCENARIO_REGISTRY[iv]?.let { return it.label }
    }
    return "Scenario $scenarioId"
}

fun modelLabel(mode: Any?): String {
    val norm = normalizeModelMode(mode)
    return MODEL_METADATA[norm]?.label ?: norm
}

fun isModelUnlocked(scenarioId: Int, mode: String): Boolean {
    if (!isScenarioSupported(scenarioId)) return false
    val entry = SCENARIO_REGISTRY[scenarioId] ?: return false
    val norm = normalizeModelMode(mode, default = "")
    if (norm !in MODEL_MODES) return false
    if (norm == "ace_factory") {
        return (entry.models["ace_factory"] == true) || AppConstants.CM_ENABLED
    }
    return entry.models[norm] == true
}

fun anyAceFactoryUnlocked(): Boolean = SCENARIO_REGISTRY.keys.any { isModelUnlocked(it, "ace_factory") }

fun anyParentFarmerUnlocked(): Boolean = SCENARIO_REGISTRY.keys.any { isModelUnlocked(it, "parent_farmer") }

fun scenarioCapabilities(): List<LinkedHashMap<String, Any?>> {
    val out = mutableListOf<LinkedHashMap<String, Any?>>()
    for (sid in SCENARIO_REGISTRY.keys.sorted()) {
        val entry = SCENARIO_REGISTRY[sid] ?: continue
        val modelsOut = MODEL_MODES.map { modeId ->
            val meta = MODEL_METADATA[modeId]!!
            linkedMapOf<String, Any?>(
                "id" to modeId,
                "label" to meta.label,
                "unlocked" to isModelUnlocked(sid, modeId),
            )
        }
        out.add(
            linkedMapOf(
                "id" to entry.id,
                "scenario_id" to entry.id,
                "slug" to entry.slug,
                "label" to entry.label,
                "models" to modelsOut,
            )
        )
    }
    return out
}

val CM_ROLE_ALIASES: Map<String, Int> = mapOf(
    "solo" to 0, "ace1" to 0, "raw" to 0, "ace1_raw" to 0,
    "ace" to 1, "ace2" to 1,
    "support" to 2, "debuffer" to 2, "deb" to 2,
    "blocker" to 3, "blk" to 3,
)

val CM_STYLE_ALIASES: Map<String, Int> = mapOf(
    "auto" to 0,
    "front" to 1, "nige" to 1,
    "pace" to 2, "senko" to 2,
    "late" to 3, "sashi" to 3,
    "end" to 4, "oikomi" to 4,
    "runaway" to 5, "oonige" to 5,
)

private val LOOPBACK_HOSTS = setOf("127.0.0.1", "localhost", "::1")

data class TurnDelayConfig(
    val min: Double = 1.6,
    val max: Double = 3.7,
    val restoreMin: Double = 1.6,
    val restoreMax: Double = 3.7,
    val disabled: Boolean = false,
) {
    fun toMap(): LinkedHashMap<String, Any?> = linkedMapOf(
        "min" to min,
        "max" to max,
        "restore_min" to restoreMin,
        "restore_max" to restoreMax,
        "disabled" to disabled,
    )
}

fun defaultCmConfigMap(): LinkedHashMap<String, Any?> = linkedMapOf(
    "cm_mode" to false,
    "cm_preset" to "sagittarius",
    "cm_course" to "sagittarius",
    "track" to "Nakayama",
    "distance" to 2500,
    "ground" to 1,
    "ground_condition" to 1,
    "weather" to 1,
    "season" to 4,
    "course_id" to 10506,
    "inout" to 1,
    "cm_role" to 0,
    "cm_target" to "carry",
    "cm_style" to 0,
    "mate_ids" to mutableListOf<Any?>(null, null),
    "mate_roles" to mutableListOf("auto", "auto"),
    "mate_snapshots" to mutableListOf<Any?>(null, null),
)

fun parseCmIntOrAlias(raw: Any?, aliases: Map<String, Int>, lo: Int, hi: Int, default: Int): Int {
    if (raw == null || raw is Boolean) return default
    val iv = when (raw) {
        is String -> {
            val key = raw.trim().lowercase()
            if (key.isEmpty()) return default
            aliases[key] ?: key.toIntOrNull() ?: return default
        }
        else -> JsonCodec.asLongOrNull(raw)?.toInt() ?: return default
    }
    return max(lo, min(hi, iv))
}

fun normalizeCmRole(rawRole: Any?, target: Any? = null): Int {
    val role = parseCmIntOrAlias(rawRole, CM_ROLE_ALIASES, 0, 3, 0)
    if (role == 1 && (target?.toString()?.trim()?.lowercase() ?: "carry") == "debuffer") {
        return 2
    }
    return role
}

fun normalizeCmStyle(rawStyle: Any?): Int = parseCmIntOrAlias(rawStyle, CM_STYLE_ALIASES, 0, 5, 0)

fun normalizeCmConfig(raw: Any?): LinkedHashMap<String, Any?> {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val defaults = defaultCmConfigMap()
    val cmMode = JsonCodec.asBool(src["cm_mode"], false)
    val rawCourse = src["cm_course"]
    val courseDict = JsonCodec.asMap(rawCourse) ?: emptyMap()
    val cmCourse: Any = when (rawCourse) {
        is String -> rawCourse.trim().ifEmpty { "sagittarius" }
        is Map<*, *> -> JsonCodec.asMutableMap(rawCourse) ?: "sagittarius"
        else -> "sagittarius"
    }
    val rawPreset = src["cm_preset"] ?: (cmCourse as? String) ?: courseDict["slug"] ?: "custom"
    val cmPreset = rawPreset.toString().trim().ifEmpty { "custom" }

    val track = (src["track"] ?: courseDict["track"] ?: defaults["track"]).toString().trim()
        .ifEmpty { defaults["track"] as String }
    val distance = parseCmIntOrAlias(src["distance"] ?: courseDict["distance"], emptyMap(), 1000, 3600, 2500)
    val ground = parseCmIntOrAlias(
        src["ground"] ?: src["surface"] ?: courseDict["ground"] ?: courseDict["surface"],
        mapOf("turf" to 1, "grass" to 1, "shiba" to 1, "dirt" to 2, "sand" to 2),
        1, 2, 1,
    )
    val groundCondition = parseCmIntOrAlias(
        src["ground_condition"] ?: courseDict["ground_condition"],
        mapOf("firm" to 1, "good" to 2, "soft" to 3, "yielding" to 3, "heavy" to 4, "bad" to 4),
        1, 4, 1,
    )
    val weather = parseCmIntOrAlias(
        src["weather"] ?: courseDict["weather"],
        mapOf("sunny" to 1, "clear" to 1, "cloudy" to 2, "rainy" to 3, "rain" to 3, "snowy" to 4, "snow" to 4),
        1, 4, 1,
    )
    val season = parseCmIntOrAlias(
        src["season"] ?: courseDict["season"],
        mapOf("spring" to 1, "summer" to 2, "autumn" to 3, "fall" to 3, "winter" to 4),
        1, 4, 4,
    )
    val rawCid = src["course_id"] ?: courseDict["course_id"]
    val courseId = JsonCodec.asLongOrNull(rawCid)?.toInt()?.takeIf { it > 0 }
    val inout = parseCmIntOrAlias(
        src["inout"] ?: courseDict["inout"],
        mapOf("inner" to 1, "in" to 1, "outer" to 2, "out" to 2),
        1, 2, 1,
    )
    val cmRole = parseCmIntOrAlias(src["cm_role"] ?: 0, CM_ROLE_ALIASES, 0, 3, 0)
    val rawTarget = (src["cm_target"] ?: "carry").toString().trim().lowercase()
    val cmTarget = if (rawTarget in setOf("carry", "debuffer")) rawTarget else "carry"
    val cmStyle = normalizeCmStyle(src["cm_style"] ?: 0)

    val mateIds = mutableListOf<Any?>(null, null)
    val rawIds = JsonCodec.asList(src["mate_ids"])
    if (rawIds != null) {
        for (i in 0 until min(2, rawIds.size)) {
            mateIds[i] = JsonCodec.asLongOrNull(rawIds[i])
        }
    }
    val mateRoles = mutableListOf("auto", "auto")
    val rawRoles = JsonCodec.asList(src["mate_roles"])
    if (rawRoles != null) {
        for (i in 0 until min(2, rawRoles.size)) {
            val rv = (rawRoles[i] ?: "auto").toString().trim().lowercase()
            mateRoles[i] = if (rv in setOf("auto", "ace", "debuffer", "blocker")) rv else "auto"
        }
    }
    val mateSnapshots = mutableListOf<Any?>(null, null)
    val rawSnaps = JsonCodec.asList(src["mate_snapshots"])
    if (rawSnaps != null) {
        for (i in 0 until min(2, rawSnaps.size)) {
            val m = JsonCodec.asMutableMap(rawSnaps[i])
            if (m != null) mateSnapshots[i] = m
        }
    }

    return linkedMapOf(
        "cm_mode" to cmMode,
        "cm_preset" to cmPreset,
        "cm_course" to cmCourse,
        "track" to track,
        "distance" to distance,
        "ground" to ground,
        "ground_condition" to groundCondition,
        "weather" to weather,
        "season" to season,
        "course_id" to courseId,
        "inout" to inout,
        "cm_role" to cmRole,
        "cm_target" to cmTarget,
        "cm_style" to cmStyle,
        "mate_ids" to mateIds,
        "mate_roles" to mateRoles,
        "mate_snapshots" to mateSnapshots,
    )
}

fun normalizeTurnDelay(raw: Any?): TurnDelayConfig {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val disabled = JsonCodec.asBool(src["disabled"], false)
    var restoreMin = max(0.0, JsonCodec.asDouble(src["restore_min"] ?: src["min"], 1.6))
    var restoreMax = max(restoreMin, JsonCodec.asDouble(src["restore_max"] ?: src["max"], 3.7))
    val curMin: Double
    val curMax: Double
    if (disabled) {
        curMin = 0.0
        curMax = 0.0
    } else {
        curMin = max(0.0, JsonCodec.asDouble(src["min"], restoreMin))
        curMax = max(curMin, JsonCodec.asDouble(src["max"], restoreMax))
        restoreMin = curMin
        restoreMax = curMax
    }
    fun r3(v: Double) = round(v * 1000.0) / 1000.0
    return TurnDelayConfig(
        min = r3(curMin),
        max = r3(curMax),
        restoreMin = r3(restoreMin),
        restoreMax = r3(restoreMax),
        disabled = disabled,
    )
}

fun validateBrainUrl(apiUrl: String?): String {
    val cleaned = (apiUrl ?: "").trim().trimEnd('/')
    if (cleaned.isEmpty()) throw IllegalArgumentException("api_url is empty")
    if (cleaned.any { it.isWhitespace() || it.code < 0x20 || it.code == 0x7F }) {
        throw IllegalArgumentException("api_url has whitespace or control characters")
    }
    val uri = try {
        URI(cleaned)
    } catch (exc: Exception) {
        throw IllegalArgumentException("invalid api_url: ${exc.message}")
    }
    val scheme = (uri.scheme ?: "").lowercase()
    if (scheme !in setOf("https", "http")) {
        throw IllegalArgumentException("api_url must start with https:// or http://")
    }
    val host = uri.host?.lowercase()?.trim('[', ']') ?: throw IllegalArgumentException("api_url must include a host")
    if (uri.port != -1 && uri.port !in 1..65535) {
        throw IllegalArgumentException("api_url port is not 1-65535")
    }
    if (!uri.userInfo.isNullOrEmpty()) {
        throw IllegalArgumentException("api_url has embedded credentials")
    }
    if (!uri.rawQuery.isNullOrEmpty() || !uri.rawFragment.isNullOrEmpty()) {
        throw IllegalArgumentException("api_url has a query or fragment")
    }
    if (scheme == "http" && host !in LOOPBACK_HOSTS) {
        throw IllegalArgumentException("Use https for non-local api_url")
    }
    return cleaned
}

object PrivateFiles {
    private val rng = SecureRandom()

    fun ensurePrivateDir(dir: Path): Path {
        Files.createDirectories(dir)
        runCatching {
            Files.setPosixFilePermissions(dir, PosixFilePermissions.fromString("rwx------"))
        }
        return dir.toAbsolutePath().normalize()
    }

    fun atomicWriteBytes(path: Path, bytes: ByteArray) {
        val parent = path.toAbsolutePath().normalize().parent ?: error("Missing parent path")
        ensurePrivateDir(parent)
        val tmp = Files.createTempFile(parent, ".tmp_", ".part")
        try {
            runCatching {
                Files.setPosixFilePermissions(tmp, PosixFilePermissions.fromString("rw-------"))
            }
            FileChannel.open(tmp, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING).use { ch ->
                val buf = ByteBuffer.wrap(bytes)
                while (buf.hasRemaining()) {
                    ch.write(buf)
                }
                ch.force(true)
            }
            try {
                Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
            } catch (_: Exception) {
                Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING)
            }
            runCatching {
                Files.setPosixFilePermissions(path, PosixFilePermissions.fromString("rw-------"))
            }
        } catch (t: Throwable) {
            Files.deleteIfExists(tmp)
            throw t
        }
    }

    fun atomicWriteUtf8(path: Path, text: String) {
        atomicWriteBytes(path, text.toByteArray(Charsets.UTF_8))
    }

    fun randomHex(byteCount: Int): String {
        val buf = ByteArray(byteCount)
        rng.nextBytes(buf)
        return buf.joinToString("") { "%02x".format(it) }
    }
}

internal const val DEFAULT_LEGEND = 10026

fun normalizeDailyConfig(raw: Any?): LinkedHashMap<String, Any?> {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val dailyRaceId = JsonCodec.asInt(src["daily_race_id"], 4).coerceIn(1, 8)
    val legendId = JsonCodec.asInt(src["daily_legend_race_id"]).takeIf { it > 0 } ?: DEFAULT_LEGEND
    val humanize = JsonCodec.asBool(src["humanize_timings"], true)
    val shoeId = JsonCodec.asInt(src["club_shoe_id"]).takeIf { it in setOf(1, 4, 7, 10, 13) } ?: 1
    val ttStrength = JsonCodec.asInt(src["tt_opponent_strength"], 2).coerceIn(1, 3)
    val runningStyle = JsonCodec.asInt(src["running_style"], 0).coerceIn(0, 4)
    return linkedMapOf(
        "daily_race_id" to dailyRaceId,
        "daily_legend_race_id" to legendId,
        "humanize_timings" to humanize,
        "club_shoe_id" to shoeId,
        "tt_opponent_strength" to ttStrength,
        "running_style" to runningStyle,
    )
}

data class RuntimeSettings(
    val apiUrl: String,
    val apiKey: String,
    val turnDelay: TurnDelayConfig,
    val burnClocks: Boolean,
    val selectedScenario: Int = DEFAULT_SCENARIO_ID,
    val selectedMode: String = DEFAULT_MODEL_MODE,
    val cmConfig: LinkedHashMap<String, Any?>,
    val parentConfig: LinkedHashMap<String, Any?> = defaultParentConfigMap(),
    val scoreConfig: LinkedHashMap<String, Any?> = defaultScoreConfigMap(),
    val loopConfig: LinkedHashMap<String, Any?> = defaultLoopConfigMap(),
    val dailyConfig: Map<String, Any?> = normalizeDailyConfig(null),
)

val PARENT_FILTER_ROW_WIDTHS: List<Int> = listOf(14, 4, 2, 4, 2, 4, 4, 4, 2)
val PARENT_FILTER_FULL_MASKS: List<Int> = PARENT_FILTER_ROW_WIDTHS.map { (1 shl it) - 1 }
const val PARENT_SCHEDULE_TURN_MIN = 13
const val PARENT_SCHEDULE_TURN_MAX = 72
const val PARENT_MAX_TARGET_SKILLS = 64
const val PARENT_MAX_EVENT_LOCKS = 256
const val DEFAULT_SKILL_PRIORITY = 2
val SKILL_PRIORITY_LEVELS: Set<Int> = setOf(1, 2, 3)
val LOOP_TP_POLICIES: Set<String> = setOf("stop", "wait", "bottles", "bottles_carats", "carats")

fun defaultParentConfigMap(): LinkedHashMap<String, Any?> = linkedMapOf(
    "filter_masks" to ArrayList(PARENT_FILTER_FULL_MASKS),
    "race_schedule" to LinkedHashMap<String, Int>(),
    "schedule_preset" to "none",
    "filter_preset" to "all",
    "purchase_mode" to "auto",
    "skill_whitelist" to ArrayList<Int>(),
    "skill_priorities" to LinkedHashMap<String, Int>(),
    "skill_blacklist" to ArrayList<Int>(),
    "extra_skills" to 0,
    "running_style" to 0,
    "target_skills" to ArrayList<Int>(),
    "event_locks" to LinkedHashMap<String, Int>(),
    "fallback_scoremax" to true,
)

fun defaultScoreConfigMap(): LinkedHashMap<String, Any?> = linkedMapOf(
    "filter_masks" to ArrayList(PARENT_FILTER_FULL_MASKS),
    "filter_preset" to "all",
    "purchase_mode" to "auto",
    "skill_whitelist" to ArrayList<Int>(),
    "skill_priorities" to LinkedHashMap<String, Int>(),
    "skill_blacklist" to ArrayList<Int>(),
    "fallback_scoremax" to true,
)

fun defaultLoopConfigMap(): LinkedHashMap<String, Any?> = linkedMapOf(
    "enabled" to false,
    "rest_min_minutes" to 1.0,
    "rest_max_minutes" to 3.0,
    "tp_refill" to "stop",
)

private fun strictIntOrNull(value: Any?): Int? {
    if (value == null || value is Boolean) return null
    return when (value) {
        is Int -> value
        is Long -> if (value in Int.MIN_VALUE..Int.MAX_VALUE) value.toInt() else null
        is Number -> value.toString().toIntOrNull()
        else -> null
    }
}

fun normalizeSkillPriorities(raw: Any?, whitelist: List<Int>): LinkedHashMap<String, Int> {
    val src = JsonCodec.asMap(raw) ?: return linkedMapOf()
    if (whitelist.isEmpty()) return linkedMapOf()
    val allowedSet = whitelist.toHashSet()
    val parsed = HashMap<Int, Int>()
    for ((rawK, rawV) in src) {
        if (rawV == null || rawV is Boolean) continue
        val sid = rawK.trim().toIntOrNull() ?: continue
        val tier = JsonCodec.asLongOrNull(rawV)?.toInt() ?: continue
        if (sid in allowedSet && tier in SKILL_PRIORITY_LEVELS) {
            parsed[sid] = tier
        }
    }
    val out = LinkedHashMap<String, Int>()
    for (sid in whitelist) {
        parsed[sid]?.let { out[sid.toString()] = it }
    }
    return out
}

fun normalizeSkillBlacklist(raw: Any?, whitelist: List<Int>): ArrayList<Int> {
    val rawList = JsonCodec.asList(raw) ?: return ArrayList()
    val wlSet = whitelist.toHashSet()
    val out = ArrayList<Int>()
    val seen = HashSet<Int>()
    for (item in rawList) {
        val sid = strictIntOrNull(item) ?: continue
        if (sid <= 0 || sid in wlSet || !seen.add(sid)) continue
        out.add(sid)
        if (out.size >= 1024) break
    }
    return out
}

fun orderSkillsByPriority(
    whitelist: List<Int>,
    priorities: Map<String, Int>? = null,
): ArrayList<Int> {
    if (whitelist.isEmpty() || priorities.isNullOrEmpty()) return ArrayList(whitelist)
    return ArrayList(
        whitelist.mapIndexed { idx, sid ->
            Triple(priorities[sid.toString()] ?: DEFAULT_SKILL_PRIORITY, idx, sid)
        }.sortedWith(compareBy({ it.first }, { it.second })).map { it.third }
    )
}

private fun normalizeEventLockKey(rawKey: Any?): String {
    val text = (rawKey ?: "").toString().trim()
    if (text.isEmpty()) return ""
    val colon = text.indexOf(':')
    if (colon >= 0) {
        val left = text.substring(0, colon)
        val right = text.substring(colon + 1)
        val sid = left.toIntOrNull()
        val oid = right.toIntOrNull()
        if (sid != null && oid != null && sid > 0 && oid > 0 && left.all(Char::isDigit) && right.all(Char::isDigit)) {
            return "$sid:$oid"
        }
        return ""
    }
    val sid = text.toIntOrNull()
    if (sid != null && sid > 0 && text.all(Char::isDigit)) {
        return sid.toString()
    }
    return ""
}

fun normalizeParentConfig(
    raw: Any?,
    validTurnPrograms: Map<Int, Set<Int>>? = null,
): LinkedHashMap<String, Any?> {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val rawMasks = JsonCodec.asList(src["filter_masks"])
    val filterMasks = PARENT_FILTER_FULL_MASKS.toMutableList()
    if (rawMasks != null) {
        for (rIdx in PARENT_FILTER_ROW_WIDTHS.indices) {
            if (rIdx >= rawMasks.size) break
            val full = (1 shl PARENT_FILTER_ROW_WIDTHS[rIdx]) - 1
            val v = rawMasks[rIdx]
            if (v == null || v is Boolean) continue
            val iv = JsonCodec.asLongOrNull(v)?.toInt() ?: continue
            val masked = iv and full
            filterMasks[rIdx] = if (masked > 0) masked else full
        }
    }

    val rawSchedObj = src["race_schedule"]
    val rawSchedMap = JsonCodec.asMap(rawSchedObj)
    val rawSchedList = JsonCodec.asList(rawSchedObj)
    val parsedSched = linkedMapOf<Int, Int>()
    if (rawSchedMap != null) {
        for ((k, v) in rawSchedMap) {
            if (v == null || v is Boolean) continue
            val turn = k.toIntOrNull() ?: continue
            val pid = JsonCodec.asLongOrNull(v)?.toInt() ?: continue
            if (turn !in PARENT_SCHEDULE_TURN_MIN..PARENT_SCHEDULE_TURN_MAX || pid <= 0) continue
            if (validTurnPrograms != null) {
                val allowed = validTurnPrograms[turn]
                if (allowed == null || pid !in allowed) continue
            }
            parsedSched[turn] = pid
        }
    } else if (rawSchedList != null && rawSchedList.size >= PARENT_SCHEDULE_TURN_MAX + 1) {
        for (turn in PARENT_SCHEDULE_TURN_MIN..PARENT_SCHEDULE_TURN_MAX) {
            val v = rawSchedList[turn]
            if (v == null || v is Boolean) continue
            val pid = JsonCodec.asLongOrNull(v)?.toInt() ?: continue
            if (pid <= 0) continue
            if (validTurnPrograms != null) {
                val allowed = validTurnPrograms[turn]
                if (allowed == null || pid !in allowed) continue
            }
            parsedSched[turn] = pid
        }
    }

    val orderedSched = linkedMapOf<String, Int>()
    for (t in parsedSched.keys.sorted()) {
        orderedSched[t.toString()] = parsedSched.getValue(t)
    }

    var rawSp = (src["schedule_preset"] ?: (if (orderedSched.isEmpty()) "none" else "custom")).toString().trim()
    if (rawSp.isEmpty()) rawSp = "custom"
    if (orderedSched.isEmpty() && rawSp == "custom") rawSp = "none"

    val allFull = PARENT_FILTER_FULL_MASKS.indices.all { filterMasks[it] == PARENT_FILTER_FULL_MASKS[it] }
    var rawFp = (src["filter_preset"] ?: (if (allFull) "all" else "custom")).toString().trim()
    if (rawFp.isEmpty()) rawFp = "custom"
    if (allFull && rawFp == "custom") rawFp = "all"

    val rawTs = JsonCodec.asList(src["target_skills"])
    val targetSkills = ArrayList<Int>()
    val seenTs = linkedSetOf<Int>()
    if (rawTs != null) {
        for (item in rawTs) {
            if (item == null || item is Boolean) continue
            val sid = JsonCodec.asLongOrNull(item)?.toInt() ?: continue
            if (sid <= 0 || sid in seenTs) continue
            seenTs.add(sid)
            targetSkills.add(sid)
            if (targetSkills.size >= PARENT_MAX_TARGET_SKILLS) break
        }
    }

    val purchaseMode = when (src.getOrDefault("purchase_mode", "auto")) {
        "auto" -> "auto"
        "whitelist" -> "whitelist"
        else -> "manual"
    }
    val whitelist = JsonCodec.asList(src["skill_whitelist"]).orEmpty()
        .mapNotNull { strictIntOrNull(it)?.takeIf { id -> id > 0 } }.distinct().take(1024)
    val skillPriorities = normalizeSkillPriorities(src["skill_priorities"], whitelist)
    val skillBlacklist = normalizeSkillBlacklist(src["skill_blacklist"], whitelist)
    val rawEl = JsonCodec.asMap(src["event_locks"])
    val parsedLocks = linkedMapOf<String, Int>()
    if (rawEl != null) {
        for ((k, v) in rawEl) {
            val key = normalizeEventLockKey(k)
            if (key.isEmpty() || v == null || v is Boolean) continue
            val ci = JsonCodec.asLongOrNull(v)?.toInt() ?: continue
            if (ci !in 0..4) continue
            parsedLocks[key] = ci
        }
    }
    val orderedLocks = linkedMapOf<String, Int>()
    for (k in parsedLocks.keys.sorted().take(PARENT_MAX_EVENT_LOCKS)) {
        orderedLocks[k] = parsedLocks.getValue(k)
    }

    return linkedMapOf(
        "filter_masks" to filterMasks,
        "race_schedule" to orderedSched,
        "schedule_preset" to rawSp,
        "filter_preset" to rawFp,
        "purchase_mode" to purchaseMode,
        "skill_whitelist" to whitelist,
        "skill_priorities" to skillPriorities,
        "skill_blacklist" to skillBlacklist,
        "extra_skills" to (strictIntOrNull(src["extra_skills"])?.takeIf { it in 0..99 } ?: 0),
        "running_style" to (strictIntOrNull(src["running_style"])?.takeIf { it in 0..4 } ?: 0),
        "target_skills" to targetSkills,
        "event_locks" to orderedLocks,
        "fallback_scoremax" to JsonCodec.asBool(src["fallback_scoremax"], true),
    )
}

fun normalizeScoreConfig(raw: Any?): LinkedHashMap<String, Any?> {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val rawMasks = JsonCodec.asList(src["filter_masks"])
    val filterMasks = PARENT_FILTER_FULL_MASKS.toMutableList()
    if (rawMasks != null) {
        for (rIdx in PARENT_FILTER_ROW_WIDTHS.indices) {
            if (rIdx >= rawMasks.size) break
            val full = (1 shl PARENT_FILTER_ROW_WIDTHS[rIdx]) - 1
            val v = rawMasks[rIdx]
            if (v == null || v is Boolean) continue
            val iv = JsonCodec.asLongOrNull(v)?.toInt() ?: continue
            val masked = iv and full
            filterMasks[rIdx] = if (masked > 0) masked else full
        }
    }
    val allFull = PARENT_FILTER_FULL_MASKS.indices.all { filterMasks[it] == PARENT_FILTER_FULL_MASKS[it] }
    var rawFp = (src["filter_preset"] ?: (if (allFull) "all" else "custom")).toString().trim()
    if (rawFp.isEmpty()) rawFp = "custom"
    if (allFull && rawFp == "custom") rawFp = "all"
    val purchaseMode = when (src.getOrDefault("purchase_mode", "auto")) {
        "auto" -> "auto"
        "whitelist" -> "whitelist"
        "manual" -> "manual"
        else -> "auto"
    }
    val whitelist = JsonCodec.asList(src["skill_whitelist"]).orEmpty()
        .mapNotNull { strictIntOrNull(it)?.takeIf { id -> id > 0 } }.distinct().take(1024)
    val skillPriorities = normalizeSkillPriorities(src["skill_priorities"], whitelist)
    val skillBlacklist = normalizeSkillBlacklist(src["skill_blacklist"], whitelist)
    return linkedMapOf(
        "filter_masks" to filterMasks,
        "filter_preset" to rawFp,
        "purchase_mode" to purchaseMode,
        "skill_whitelist" to whitelist,
        "skill_priorities" to skillPriorities,
        "skill_blacklist" to skillBlacklist,
        "fallback_scoremax" to JsonCodec.asBool(src["fallback_scoremax"], true),
    )
}

fun normalizeLoopConfig(raw: Any?): LinkedHashMap<String, Any?> {
    val src = JsonCodec.asMap(raw) ?: emptyMap()
    val enabled = JsonCodec.asBool(src["enabled"], false)
    val lo = max(0.0, min(120.0, JsonCodec.asDouble(src["rest_min_minutes"], 1.0)))
    val hi = max(lo, min(120.0, JsonCodec.asDouble(src["rest_max_minutes"], 3.0)))
    val rawTp = (src["tp_refill"] ?: "stop").toString().trim().lowercase()
    val tpRefill = if (rawTp in LOOP_TP_POLICIES) rawTp else "stop"
    fun r2(v: Double) = round(v * 100.0) / 100.0
    return linkedMapOf(
        "enabled" to enabled,
        "rest_min_minutes" to r2(lo),
        "rest_max_minutes" to r2(hi),
        "tp_refill" to tpRefill,
    )
}

fun buildTerminalSkillOptions(raw: Any?): LinkedHashMap<String, Any?> {
    val cfg = normalizeScoreConfig(raw)
    @Suppress("UNCHECKED_CAST")
    val filterMasks = (cfg["filter_masks"] as? List<Int>) ?: PARENT_FILTER_FULL_MASKS
    @Suppress("UNCHECKED_CAST")
    val whitelist = (cfg["skill_whitelist"] as? List<Int>) ?: emptyList()
    @Suppress("UNCHECKED_CAST")
    val priorities = (cfg["skill_priorities"] as? Map<String, Int>) ?: emptyMap()
    @Suppress("UNCHECKED_CAST")
    val blacklist = (cfg["skill_blacklist"] as? List<Int>) ?: emptyList()
    return linkedMapOf(
        "purchase_mode" to cfg["purchase_mode"],
        "filter_masks" to ArrayList(filterMasks),
        "skill_whitelist" to ArrayList(whitelist),
        "skill_priorities" to LinkedHashMap(priorities),
        "skill_blacklist" to ArrayList(blacklist),
        "fallback_scoremax" to JsonCodec.asBool(cfg["fallback_scoremax"], true),
    )
}

fun buildParentBrainOptions(
    raw: Any?,
    validTurnPrograms: Map<Int, Set<Int>>? = null,
): LinkedHashMap<String, Any?> {
    val cfg = normalizeParentConfig(
        raw,
        validTurnPrograms = validTurnPrograms,
    )
    @Suppress("UNCHECKED_CAST")
    val filterMasks = (cfg["filter_masks"] as? List<Int>) ?: PARENT_FILTER_FULL_MASKS
    @Suppress("UNCHECKED_CAST")
    val raceSched = (cfg["race_schedule"] as? Map<String, Int>) ?: emptyMap()
    @Suppress("UNCHECKED_CAST")
    val targetSkills = (cfg["target_skills"] as? List<Int>) ?: emptyList()
    @Suppress("UNCHECKED_CAST")
    val eventLocks = (cfg["event_locks"] as? Map<String, Int>) ?: emptyMap()
    @Suppress("UNCHECKED_CAST")
    val whitelist = (cfg["skill_whitelist"] as? List<Int>) ?: emptyList()
    @Suppress("UNCHECKED_CAST")
    val priorities = (cfg["skill_priorities"] as? Map<String, Int>) ?: emptyMap()
    val orderedWl = orderSkillsByPriority(whitelist, priorities)
    val schedPids79 = MutableList(79) { 0 }
    for ((turnStr, pid) in raceSched) {
        val turn = turnStr.toIntOrNull() ?: continue
        if (turn in PARENT_SCHEDULE_TURN_MIN..PARENT_SCHEDULE_TURN_MAX) {
            schedPids79[turn] = pid
        }
    }
    return linkedMapOf(
        "parent_mode" to true,
        "parent_filter_masks" to ArrayList(filterMasks),
        "parent_race_schedule" to LinkedHashMap(raceSched),
        "parent_sched_pids79" to schedPids79,
        "parent_purchase_mode" to cfg["purchase_mode"],
        "parent_skill_whitelist" to if (cfg["purchase_mode"] == "whitelist") orderedWl else emptyList<Int>(),
        "parent_extra_skills" to if (cfg["purchase_mode"] == "whitelist") cfg["extra_skills"] else 0,
        "parent_running_style" to cfg["running_style"],
        "parent_target_skills" to ArrayList(targetSkills),
        "parent_event_locks" to LinkedHashMap(eventLocks),
    )
}

class RuntimeStore(runtimeDir: Path) {
    val runtimeDir: Path = PrivateFiles.ensurePrivateDir(runtimeDir)
    val settingsFile: Path = this.runtimeDir.resolve("settings.json")
    val refreshFile: Path = this.runtimeDir.resolve("steam_refresh.token")
    val deviceFile: Path = this.runtimeDir.resolve("headless_device.json")
    val saltFile: Path = this.runtimeDir.resolve("account_salt")
    val timingSeedFile: Path = this.runtimeDir.resolve(".timing_dna")
    val apiKeyFile: Path = this.runtimeDir.resolve("brain_api.key")
    val generatedDeviceIdFile: Path = this.runtimeDir.resolve(".device_id")

    private val lock = Any()
    private var memoryApiKey: String = ""
    private var apiKeySeedPending: Boolean = false
    private var apiKeyRotated: Boolean = false

    init {
        synchronized(lock) {
            ensureDefaults()
            adoptLegacyOrDiskApiKey()
        }
    }

    private fun defaultApiUrl(): String {
        val envUrl = (System.getenv("SWEEPY_API_URL") ?: "https://mayano.top/sweepy").trim().trimEnd('/')
        return envUrl.ifEmpty { "https://mayano.top/sweepy" }
    }

    private fun defaultSettings(): RuntimeSettings = RuntimeSettings(
        apiUrl = defaultApiUrl(),
        apiKey = memoryApiKey,
        turnDelay = TurnDelayConfig(),
        burnClocks = false,
        selectedScenario = DEFAULT_SCENARIO_ID,
        selectedMode = DEFAULT_MODEL_MODE,
        cmConfig = defaultCmConfigMap(),
        parentConfig = defaultParentConfigMap(),
        scoreConfig = defaultScoreConfigMap(),
        loopConfig = defaultLoopConfigMap(),
    )

    private fun diskPayload(settings: RuntimeSettings): LinkedHashMap<String, Any?> = linkedMapOf(
        "api_url" to settings.apiUrl,
        "turn_delay" to settings.turnDelay.toMap(),
        "burn_clocks" to settings.burnClocks,
        "selected_scenario" to normalizeScenarioId(settings.selectedScenario),
        "selected_mode" to normalizeModelMode(settings.selectedMode),
        "cm_config" to normalizeCmConfig(settings.cmConfig),
        "parent_config" to normalizeParentConfig(settings.parentConfig),
        "score_config" to normalizeScoreConfig(settings.scoreConfig),
        "loop_config" to normalizeLoopConfig(settings.loopConfig),
        "dailies_config" to normalizeDailyConfig(settings.dailyConfig),
    )

    private fun ensureDefaults() {
        if (!Files.isRegularFile(settingsFile)) {
            PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(diskPayload(defaultSettings())))
        }
    }

    private fun adoptLegacyOrDiskApiKey() {
        val envKey = (System.getenv("SWEEPY_API_KEY") ?: "").trim()
        if (envKey.isNotEmpty()) {
            memoryApiKey = envKey
            apiKeySeedPending = true
            return
        }
        if (Files.isRegularFile(apiKeyFile)) {
            runCatching {
                val disk = Files.readAllBytes(apiKeyFile).toString(Charsets.UTF_8).trim()
                if (disk.isNotEmpty()) {
                    memoryApiKey = disk
                    apiKeySeedPending = true
                }
            }
        }
        runCatching {
            val raw = JsonCodec.decodeMap(Files.readAllBytes(settingsFile).toString(Charsets.UTF_8))
            if ("api_key" in raw) {
                val legacy = (raw.remove("api_key") ?: "").toString().trim()
                PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(raw))
                if (legacy.isNotEmpty() && memoryApiKey.isEmpty()) {
                    memoryApiKey = legacy
                    apiKeySeedPending = true
                    PrivateFiles.atomicWriteUtf8(apiKeyFile, "$legacy\n")
                }
            }
        }
    }

    private fun backupCorruptSettings(): RuntimeSettings {
        val corrupt = settingsFile.resolveSibling("${settingsFile.fileName}.corrupt")
        runCatching { Files.move(settingsFile, corrupt, StandardCopyOption.REPLACE_EXISTING) }
        return defaultSettings()
    }

    fun loadSettings(): RuntimeSettings = synchronized(lock) {
        val defaults = defaultSettings()
        if (!Files.isRegularFile(settingsFile)) {
            PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(diskPayload(defaults)))
            return defaults
        }
        val raw = try {
            JsonCodec.decodeMap(Files.readAllBytes(settingsFile).toString(Charsets.UTF_8))
        } catch (_: Exception) {
            return backupCorruptSettings()
        }
        val rawApiUrl = (raw["api_url"] ?: "").toString().trim().trimEnd('/').ifEmpty { defaults.apiUrl }
        val apiUrl = runCatching { validateBrainUrl(rawApiUrl) }.getOrElse { defaults.apiUrl }
        val selScen = normalizeScenarioId(raw["selected_scenario"], DEFAULT_SCENARIO_ID)
        var selMode = normalizeModelMode(raw["selected_mode"], DEFAULT_MODEL_MODE)
        if (!isModelUnlocked(selScen, selMode)) {
            selMode = DEFAULT_MODEL_MODE
        }
        RuntimeSettings(
            apiUrl = apiUrl,
            apiKey = memoryApiKey,
            turnDelay = normalizeTurnDelay(raw["turn_delay"]),
            burnClocks = JsonCodec.asBool(raw["burn_clocks"], false),
            selectedScenario = selScen,
            selectedMode = selMode,
            cmConfig = normalizeCmConfig(raw["cm_config"]),
            parentConfig = normalizeParentConfig(raw["parent_config"]),
            scoreConfig = normalizeScoreConfig(raw["score_config"]),
            loopConfig = normalizeLoopConfig(raw["loop_config"]),
            dailyConfig = normalizeDailyConfig(raw["dailies_config"]),
        )
    }

    fun saveSettings(settings: RuntimeSettings, persistApiKey: Boolean = true): RuntimeSettings = synchronized(lock) {
        val validUrl = validateBrainUrl(settings.apiUrl.ifBlank { defaultApiUrl() })
        val cleanKey = settings.apiKey.trim()
        val selScen = normalizeScenarioId(settings.selectedScenario, DEFAULT_SCENARIO_ID)
        var selMode = normalizeModelMode(settings.selectedMode, DEFAULT_MODEL_MODE)
        if (!isModelUnlocked(selScen, selMode)) {
            selMode = DEFAULT_MODEL_MODE
        }
        val normalized = RuntimeSettings(
            apiUrl = validUrl,
            apiKey = cleanKey,
            turnDelay = normalizeTurnDelay(settings.turnDelay.toMap()),
            burnClocks = settings.burnClocks,
            selectedScenario = selScen,
            selectedMode = selMode,
            cmConfig = normalizeCmConfig(settings.cmConfig),
            parentConfig = normalizeParentConfig(settings.parentConfig),
            scoreConfig = normalizeScoreConfig(settings.scoreConfig),
            loopConfig = normalizeLoopConfig(settings.loopConfig),
            dailyConfig = normalizeDailyConfig(settings.dailyConfig),
        )
        memoryApiKey = cleanKey
        if (persistApiKey) {
            apiKeySeedPending = false
            apiKeyRotated = false
            if (cleanKey.isNotEmpty()) {
                PrivateFiles.atomicWriteUtf8(apiKeyFile, "$cleanKey\n")
            } else {
                Files.deleteIfExists(apiKeyFile)
            }
        }
        PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(diskPayload(normalized)))
        normalized
    }

    fun setBrainConfig(apiUrl: String, apiKey: String? = null): RuntimeSettings = synchronized(lock) {
        val cur = loadSettings()
        saveSettings(
            cur.copy(
                apiUrl = validateBrainUrl(apiUrl),
                apiKey = apiKey?.trim() ?: cur.apiKey,
            )
        )
    }

    fun setApiKey(apiKey: String) = synchronized(lock) {
        val clean = apiKey.trim()
        memoryApiKey = clean
        apiKeySeedPending = false
        apiKeyRotated = false
        if (clean.isNotEmpty()) {
            PrivateFiles.atomicWriteUtf8(apiKeyFile, "$clean\n")
        } else {
            Files.deleteIfExists(apiKeyFile)
        }
    }

    fun setRotatedApiKey(apiKey: String) {
        synchronized(lock) {
            val clean = apiKey.trim()
            if (clean.isEmpty()) return
            memoryApiKey = clean
            apiKeySeedPending = true
            apiKeyRotated = true
            PrivateFiles.atomicWriteUtf8(apiKeyFile, "$clean\n")
        }
    }

    fun consumeApiKeySeedInfo(): Pair<String, Boolean> = synchronized(lock) {
        if (!apiKeySeedPending || memoryApiKey.isEmpty()) return "" to false
        val seed = memoryApiKey
        val rotated = apiKeyRotated
        apiKeySeedPending = false
        apiKeyRotated = false
        seed to rotated
    }

    fun setTurnDelay(minVal: Double, maxVal: Double, disabled: Boolean): TurnDelayConfig = synchronized(lock) {
        val cur = loadSettings()
        val prev = cur.turnDelay
        val nextDelay = if (disabled) {
            normalizeTurnDelay(
                mapOf(
                    "min" to 0.0,
                    "max" to 0.0,
                    "restore_min" to prev.restoreMin,
                    "restore_max" to prev.restoreMax,
                    "disabled" to true,
                )
            )
        } else {
            val lo = max(0.0, minVal.takeIf { it.isFinite() } ?: 1.6)
            val hi = max(lo, maxVal.takeIf { it.isFinite() } ?: 3.7)
            normalizeTurnDelay(
                mapOf(
                    "min" to lo,
                    "max" to hi,
                    "restore_min" to lo,
                    "restore_max" to hi,
                    "disabled" to false,
                )
            )
        }
        saveSettings(cur.copy(turnDelay = nextDelay)).turnDelay
    }

    fun setBurnClocks(burn: Boolean): RuntimeSettings = synchronized(lock) {
        val cur = loadSettings()
        saveSettings(cur.copy(burnClocks = burn))
    }

    fun setCmConfig(patch: Map<String, Any?>): LinkedHashMap<String, Any?> = synchronized(lock) {
        val cur = loadSettings()
        val merged = LinkedHashMap<String, Any?>(cur.cmConfig).apply { putAll(patch) }
        saveSettings(cur.copy(cmConfig = normalizeCmConfig(merged))).cmConfig
    }

    fun setDailyConfig(body: Map<String, Any?>): Map<String, Any?> = synchronized(lock) {
        val cur = loadSettings()
        val patch = JsonCodec.asMap(body["config"]) ?: body
        val config = LinkedHashMap<String, Any?>(cur.dailyConfig).apply { putAll(patch) }
        val next = normalizeDailyConfig(config)
        saveSettings(cur.copy(dailyConfig = next), persistApiKey = false).dailyConfig
    }

    fun setParentConfig(
        patch: Map<String, Any?>,
        validTurnPrograms: Map<Int, Set<Int>>? = null,
    ): LinkedHashMap<String, Any?> = synchronized(lock) {
        val cur = loadSettings()
        val merged = LinkedHashMap<String, Any?>(cur.parentConfig).apply { putAll(patch) }
        val normalized = normalizeParentConfig(
            merged,
            validTurnPrograms = validTurnPrograms,
        )
        val payload = diskPayload(cur.copy(parentConfig = normalized))
        PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(payload))
        normalized
    }

    fun setScoreConfig(patch: Map<String, Any?>): LinkedHashMap<String, Any?> = synchronized(lock) {
        val cur = loadSettings()
        val merged = LinkedHashMap<String, Any?>(cur.scoreConfig).apply { putAll(patch) }
        val normalized = normalizeScoreConfig(merged)
        val payload = diskPayload(cur.copy(scoreConfig = normalized))
        PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(payload))
        normalized
    }

    fun setLoopConfig(patch: Map<String, Any?>): LinkedHashMap<String, Any?> = synchronized(lock) {
        val cur = loadSettings()
        val merged = LinkedHashMap<String, Any?>(cur.loopConfig).apply { putAll(patch) }
        val normalized = normalizeLoopConfig(merged)
        val payload = diskPayload(cur.copy(loopConfig = normalized))
        PrivateFiles.atomicWriteUtf8(settingsFile, JsonCodec.encodePretty(payload))
        normalized
    }

    fun setSelection(scenarioId: Any?, mode: Any? = DEFAULT_MODEL_MODE): LinkedHashMap<String, Any?> = synchronized(lock) {
        val normScen = normalizeScenarioId(scenarioId, -1)
        if (!isScenarioSupported(normScen)) {
            throw IllegalArgumentException("Unsupported scenario: $scenarioId")
        }
        val rawMode = mode ?: DEFAULT_MODEL_MODE
        val normMode = normalizeModelMode(rawMode, default = "")
        if (normMode !in MODEL_MODES) {
            throw IllegalArgumentException("Unsupported model mode: $mode")
        }
        if (!isModelUnlocked(normScen, normMode)) {
            throw ModeSealedException("${modelLabel(normMode)} is not available for ${scenarioLabel(normScen)}")
        }
        val cur = loadSettings()
        val saved = saveSettings(cur.copy(selectedScenario = normScen, selectedMode = normMode))
        linkedMapOf(
            "scenario_id" to saved.selectedScenario,
            "mode" to saved.selectedMode,
        )
    }

    fun accountSalt(): String = synchronized(lock) {
        val envSalt = (System.getenv("SWEEPY_ACCOUNT_SALT") ?: "").trim()
        if (envSalt.length >= 32) return envSalt
        if (Files.isRegularFile(saltFile)) {
            val existing = runCatching { Files.readAllBytes(saltFile).toString(Charsets.UTF_8).trim() }.getOrDefault("")
            if (existing.length >= 32) return existing
        }
        val salt = PrivateFiles.randomHex(32)
        PrivateFiles.atomicWriteUtf8(saltFile, "$salt\n")
        salt
    }

    fun loadOrCreatePersistentDeviceId(): String = synchronized(lock) {
        if (Files.isRegularFile(generatedDeviceIdFile)) {
            val existing = runCatching { Files.readAllBytes(generatedDeviceIdFile).toString(Charsets.UTF_8).trim().lowercase() }
                .getOrDefault("")
            if (DeviceIdentity.isValidDeviceId(existing)) return existing
        }
        val fresh = PrivateFiles.randomHex(20)
        PrivateFiles.atomicWriteUtf8(generatedDeviceIdFile, "$fresh\n")
        fresh
    }

    fun saveRefreshToken(token: String) = synchronized(lock) {
        PrivateFiles.atomicWriteUtf8(refreshFile, "${token.trim()}\n")
    }

    fun readRefreshToken(): String? = synchronized(lock) {
        if (!Files.isRegularFile(refreshFile)) return null
        val text = Files.readAllBytes(refreshFile).toString(Charsets.UTF_8).trim()
        text.ifEmpty { null }
    }

    fun clearCredentials(forgetApiKey: Boolean = false) = synchronized(lock) {
        Files.deleteIfExists(refreshFile)
        Files.deleteIfExists(deviceFile)
        if (forgetApiKey) {
            memoryApiKey = ""
            apiKeySeedPending = false
            apiKeyRotated = false
            Files.deleteIfExists(apiKeyFile)
        }
    }
}

fun defaultDesktopRuntimeDir(): File {
    val xdg = System.getenv("XDG_DATA_HOME")
    val base = if (!xdg.isNullOrBlank()) File(xdg) else File(System.getProperty("user.home"), ".local/share")
    return File(base, "sweepy/uma_runtime")
}

package top.mayano.sweepy.core

import java.net.URI
import java.security.MessageDigest

class UpdateBusyException(
    val code: String = "update_in_progress",
    message: String = "Wait for the update to finish before starting this action.",
) : IllegalStateException(message)

data class ReleaseVersion(
    val major: Int,
    val minor: Int,
    val patch: Int,
) : Comparable<ReleaseVersion> {
    override fun compareTo(other: ReleaseVersion): Int {
        if (major != other.major) return major.compareTo(other.major)
        if (minor != other.minor) return minor.compareTo(other.minor)
        return patch.compareTo(other.patch)
    }

    fun toVersionCode(): Int {
        require(minor in 0..99 && patch in 0..99) { "minor/patch must be 0..99" }
        return major * 10000 + minor * 100 + patch
    }

    companion object {
        private val VERSION_RE = Regex("^[vV]?(\\d{1,4})(?:\\.(\\d{1,4}))?(?:\\.(\\d{1,4}))?$")

        fun parse(raw: String?): ReleaseVersion? {
            if (raw.isNullOrBlank()) return null
            val m = VERSION_RE.matchEntire(raw.trim()) ?: return null
            val maj = m.groupValues[1].toIntOrNull() ?: return null
            val min = m.groupValues[2].ifEmpty { "0" }.toIntOrNull() ?: return null
            val pat = m.groupValues[3].ifEmpty { "0" }.toIntOrNull() ?: return null
            return ReleaseVersion(maj, min, pat)
        }

        fun isNewer(remote: String?, local: String?): Boolean {
            val r = parse(remote) ?: return false
            val l = parse(local) ?: return false
            return r > l
        }

        fun stripPrefix(raw: String?): String {
            val trimmed = raw?.trim().orEmpty()
            return if (trimmed.startsWith("v") || trimmed.startsWith("V")) {
                trimmed.substring(1)
            } else {
                trimmed
            }
        }

        fun normalizeLabel(raw: String?): String {
            val stripped = stripPrefix(raw)
            return if (stripped.isEmpty()) "" else "v$stripped"
        }
    }
}

data class AppBuildInfo(
    val versionName: String = "7.2",
    val versionCode: Long = 70200L,
    val isDebuggable: Boolean = false,
    val platform: String = "android",
) {
    val normalizedVersion: String
        get() = ReleaseVersion.stripPrefix(versionName).ifEmpty { "7.2" }

    val displayLabel: String
        get() = "v$normalizedVersion"
}

data class UpdateBlockStatus(
    val reason: String?,
    val detail: String = "",
)

data class UpdateActionResponse(
    val status: Int,
    val payload: LinkedHashMap<String, Any?>,
)

data class ApkAssetCandidate(
    val name: String,
    val downloadUrl: String,
    val size: Long,
    val sha256Hex: String?,
)

object UpdateConstants {
    const val GITHUB_OWNER = "SweepTosher"
    const val GITHUB_REPO = "umamusume-sweepy"
    const val RELEASES_LATEST_URL = "https://github.com/SweepTosher/umamusume-sweepy/releases/latest"
    const val RELEASES_LIST_URL = "https://github.com/SweepTosher/umamusume-sweepy/releases"
    const val RELEASES_TAG_URL_PREFIX = "https://github.com/SweepTosher/umamusume-sweepy/releases/tag/"
    const val RELEASES_DOWNLOAD_URL_PREFIX = "https://github.com/SweepTosher/umamusume-sweepy/releases/download/"
    const val API_RELEASE_TAG_URL_PREFIX = "https://api.github.com/repos/SweepTosher/umamusume-sweepy/releases/tags/"
    const val API_RELEASE_ASSET_URL_PREFIX = "https://api.github.com/repos/SweepTosher/umamusume-sweepy/releases/assets/"
    const val API_RELEASE_PATH_PREFIX = "/repos/SweepTosher/umamusume-sweepy/releases/"
    const val USER_AGENT = "Sweepy-Updater/2.0"
    const val MAX_REDIRECT_HOPS = 5
    const val MAX_API_REDIRECT_HOPS = 3
    const val MAX_METADATA_BYTES = 256 * 1024
    const val MAX_SHA256SUMS_BYTES = 64 * 1024
    const val MIN_APK_BYTES = 1L * 1024L * 1024L
    const val MAX_APK_BYTES = 150L * 1024L * 1024L
    const val MIN_FREE_SPACE_BYTES = 128L * 1024L * 1024L
    const val FREE_SPACE_OVERHEAD_BYTES = 32L * 1024L * 1024L

    val ALLOWED_REDIRECT_HOSTS = setOf(
        "github.com",
        "api.github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    )
    val ALLOWED_API_HOSTS = setOf("api.github.com")
    val APPLY_ACTIVE_STATES = setOf("downloading", "verifying", "installing", "restarting")
    val INSTALL_CRITICAL_STATES = setOf("installing", "restarting")
    val SAFE_TAG_RE = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
    val SAFE_APK_NAME_RE = Regex("^[A-Za-z0-9._-]+\\.apk$", RegexOption.IGNORE_CASE)
    val SHA256_DIGEST_RE = Regex("^sha256:([0-9a-fA-F]{64})$")
    val SHA256SUM_LINE_RE = Regex("^([0-9a-fA-F]{64})\\s+\\*?(?:\\./)?([A-Za-z0-9._-]+)$")
}

fun constantTimeEquals(a: String, b: String): Boolean {
    if (a.isEmpty() || b.isEmpty()) return false
    return MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))
}

fun hexToBytes(hex: String): ByteArray? {
    val clean = hex.trim()
    if (clean.length != 64) return null
    val out = ByteArray(32)
    for (i in 0 until 32) {
        val hi = Character.digit(clean[i * 2], 16)
        val lo = Character.digit(clean[i * 2 + 1], 16)
        if (hi < 0 || lo < 0) return null
        out[i] = ((hi shl 4) or lo).toByte()
    }
    return out
}

fun bytesToHex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

fun validateRedirectUrl(
    currentUrl: String,
    location: String,
    allowedHosts: Set<String> = UpdateConstants.ALLOWED_REDIRECT_HOSTS,
): String? {
    if (location.isEmpty()) return null
    for (ch in location) {
        if (ch.code < 0x20 || ch.code == 0x7F || ch.isWhitespace()) return null
    }
    return runCatching {
        val resolved = URI(currentUrl).resolve(location)
        val scheme = resolved.scheme?.lowercase() ?: return null
        if (scheme != "https") return null
        if (resolved.port != -1 && resolved.port != 443) return null
        if (!resolved.rawUserInfo.isNullOrEmpty()) return null
        val host = resolved.host?.lowercase() ?: return null
        if (host.endsWith(".") || host !in allowedHosts) return null
        val out = resolved.toASCIIString()
        for (ch in out) {
            if (ch.code < 0x20 || ch.code == 0x7F || ch.isWhitespace()) return null
        }
        out
    }.getOrNull()
}

private fun hasUnsafePathTraversal(rawPath: String?): Boolean {
    if (rawPath.isNullOrEmpty()) return false
    val lower = rawPath.lowercase()
    return ".." in rawPath || "%2e" in lower || "\\" in rawPath || "%5c" in lower
}

fun validateGitHubAssetUrl(rawUrl: String): String? {
    val trimmed = rawUrl.trim()
    if (trimmed.isEmpty()) return null
    val rawParsed = runCatching { URI(trimmed) }.getOrNull() ?: return null
    if (hasUnsafePathTraversal(rawParsed.rawPath)) return null
    val normalized = validateRedirectUrl(trimmed, trimmed, UpdateConstants.ALLOWED_REDIRECT_HOSTS) ?: return null
    val parsed = runCatching { URI(normalized) }.getOrNull() ?: return null
    if (hasUnsafePathTraversal(parsed.rawPath)) return null
    val allowedPrefix = normalized.startsWith(UpdateConstants.RELEASES_DOWNLOAD_URL_PREFIX) ||
        normalized.startsWith(UpdateConstants.API_RELEASE_ASSET_URL_PREFIX)
    return if (allowedPrefix) normalized else null
}

sealed class LatestReleaseRedirectResult {
    data class Tag(val tag: String) : LatestReleaseRedirectResult()
    object NoReleases : LatestReleaseRedirectResult()
    object Blocked : LatestReleaseRedirectResult()
}

fun parseLatestReleaseRedirect(location: String?): LatestReleaseRedirectResult {
    val raw = location?.trim().orEmpty()
    if (raw.isEmpty()) return LatestReleaseRedirectResult.Blocked
    val rawParsed = runCatching { URI(raw) }.getOrNull()
    if (rawParsed != null && hasUnsafePathTraversal(rawParsed.rawPath)) {
        return LatestReleaseRedirectResult.Blocked
    }
    val normalized = validateRedirectUrl(
        UpdateConstants.RELEASES_LATEST_URL,
        raw,
        setOf("github.com"),
    ) ?: return LatestReleaseRedirectResult.Blocked
    val parsed = runCatching { URI(normalized) }.getOrNull() ?: return LatestReleaseRedirectResult.Blocked
    val rawPath = parsed.rawPath ?: return LatestReleaseRedirectResult.Blocked
    if (hasUnsafePathTraversal(rawPath)) return LatestReleaseRedirectResult.Blocked
    val strippedPath = rawPath.trimEnd('/')
    val canonicalBase = "https://github.com$strippedPath"
    if (canonicalBase == UpdateConstants.RELEASES_LIST_URL) {
        return LatestReleaseRedirectResult.NoReleases
    }
    if (!canonicalBase.startsWith(UpdateConstants.RELEASES_TAG_URL_PREFIX)) {
        return LatestReleaseRedirectResult.Blocked
    }
    val suffix = canonicalBase.substring(UpdateConstants.RELEASES_TAG_URL_PREFIX.length)
    if (suffix.isEmpty() || '/' in suffix || '?' in suffix || '#' in suffix) {
        return LatestReleaseRedirectResult.Blocked
    }
    return if (UpdateConstants.SAFE_TAG_RE.matches(suffix)) {
        LatestReleaseRedirectResult.Tag(suffix)
    } else {
        LatestReleaseRedirectResult.Blocked
    }
}

fun extractLatestTagFromLocation(location: String?): String? =
    (parseLatestReleaseRedirect(location) as? LatestReleaseRedirectResult.Tag)?.tag

fun buildSafeReleaseUrl(tag: String?): String {
    val clean = tag?.trim().orEmpty()
    return if (clean.isNotEmpty() && UpdateConstants.SAFE_TAG_RE.matches(clean)) {
        "${UpdateConstants.RELEASES_TAG_URL_PREFIX}$clean"
    } else {
        UpdateConstants.RELEASES_LATEST_URL
    }
}

fun sanitizeReleaseNotes(raw: String?, maxChars: Int = 1000): String {
    if (raw.isNullOrBlank()) return ""
    val normalized = raw.replace("\r\n", "\n").replace('\r', '\n')
    val sb = StringBuilder(minOf(normalized.length, maxChars))
    for (ch in normalized) {
        val code = ch.code
        if (ch == '\n' || (code >= 0x20 && code != 0x7F)) {
            sb.append(ch)
            if (sb.length >= maxChars) break
        }
    }
    return sb.toString().trim()
}

private val KNOWN_ABI_TOKENS = listOf("arm64-v8a", "armeabi-v7a", "x86_64", "x86")

private fun detectAbiInFilename(lowerName: String): String? {
    for (abi in KNOWN_ABI_TOKENS) {
        if (abi in lowerName) return abi
    }
    return null
}

fun selectBestApkAsset(
    assets: List<Map<String, Any?>>,
    supportedAbis: List<String> = emptyList(),
    tag: String = "",
): ApkAssetCandidate? {
    val lowerTag = tag.trim().lowercase()
    val normAbis = supportedAbis.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    var best: ApkAssetCandidate? = null
    var bestScore = Int.MIN_VALUE

    for (asset in assets) {
        val name = (asset["name"] as? String)?.trim().orEmpty()
        if (!UpdateConstants.SAFE_APK_NAME_RE.matches(name)) continue
        val lower = name.lowercase()
        if ("debug" in lower || "unsigned" in lower) continue

        val rawUrl = (asset["browser_download_url"] as? String)?.trim().orEmpty()
        val url = validateGitHubAssetUrl(rawUrl) ?: continue

        val rawDigest = (asset["digest"] as? String)?.trim().orEmpty()
        val sha256Hex = if (rawDigest.isEmpty()) {
            null
        } else {
            val dm = UpdateConstants.SHA256_DIGEST_RE.matchEntire(rawDigest) ?: continue
            dm.groupValues[1].lowercase()
        }

        val detectedAbi = detectAbiInFilename(lower)
        var abiScore = 0
        if (detectedAbi != null) {
            if (normAbis.isNotEmpty()) {
                val idx = normAbis.indexOf(detectedAbi)
                if (idx < 0) continue
                abiScore = 100 - idx * 10
            } else {
                abiScore = 20
            }
        } else if ("universal" in lower) {
            abiScore = 60
        } else {
            abiScore = 50
        }

        var nameScore = 0
        if (lower.startsWith("sweepy-")) nameScore += 30
        if (lowerTag.isNotEmpty() && lowerTag in lower) nameScore += 20
        if (lower == "app-release.apk") nameScore += 25
        if ("release" in lower) nameScore += 10
        if (sha256Hex != null) nameScore += 15

        val size = JsonCodec.asLong(asset["size"], 0L).coerceAtLeast(0L)
        val totalScore = abiScore + nameScore
        if (totalScore > bestScore) {
            bestScore = totalScore
            best = ApkAssetCandidate(
                name = name,
                downloadUrl = url,
                size = size,
                sha256Hex = sha256Hex,
            )
        }
    }
    return best
}

fun findSha256SumsAsset(assets: List<Map<String, Any?>>): Pair<String, Long>? {
    for (asset in assets) {
        val name = (asset["name"] as? String)?.trim().orEmpty()
        if (!name.equals("SHA256SUMS", ignoreCase = true) && !name.equals("SHA256SUMS.txt", ignoreCase = true)) {
            continue
        }
        val rawUrl = (asset["browser_download_url"] as? String)?.trim().orEmpty()
        val url = validateGitHubAssetUrl(rawUrl) ?: continue
        val size = JsonCodec.asLong(asset["size"], 0L).coerceAtLeast(0L)
        if (size > UpdateConstants.MAX_SHA256SUMS_BYTES) continue
        return url to size
    }
    return null
}

fun parseSha256Sums(content: String, targetFilename: String): String? {
    for (rawLine in content.lineSequence()) {
        val line = rawLine.trim()
        if (line.isEmpty()) continue
        val m = UpdateConstants.SHA256SUM_LINE_RE.matchEntire(line) ?: continue
        if (m.groupValues[2] == targetFilename) {
            return m.groupValues[1].lowercase()
        }
    }
    return null
}

fun buildCanonicalUpdateSnapshot(
    bootId: String,
    buildInfo: AppBuildInfo,
    state: String = "idle",
    stage: String = "",
    stageLabel: String = "",
    seq: Int = 0,
    userInitiated: Boolean = false,
    updateAvailable: Boolean = false,
    dismissed: Boolean = false,
    canAutoUpdate: Boolean = false,
    canCancel: Boolean = false,
    action: String = "none",
    actionLabel: String = "",
    blockedReason: String? = null,
    blockedDetail: String = "",
    latest: LinkedHashMap<String, Any?>? = null,
    percent: Int? = null,
    bytesDownloaded: Long = 0L,
    bytesTotal: Long = 0L,
    errorCode: String? = null,
    errorDetail: String = "",
    retryable: Boolean = false,
    retryAfterSec: Int = 0,
    notice: String = "",
    checkedAt: Long? = null,
    nextCheckAt: Long? = null,
    manualCooldownSeconds: Int = 0,
): LinkedHashMap<String, Any?> = linkedMapOf(
    "boot_id" to bootId,
    "platform" to buildInfo.platform,
    "mode" to "android_apk",
    "state" to state,
    "stage" to stage,
    "stage_label" to stageLabel,
    "seq" to seq,
    "user_initiated" to userInitiated,
    "update_available" to updateAvailable,
    "dismissed" to dismissed,
    "can_auto_update" to canAutoUpdate,
    "can_cancel" to canCancel,
    "action" to action,
    "action_label" to actionLabel,
    "blocked_reason" to blockedReason,
    "blocked_detail" to blockedDetail,
    "dirty_files" to emptyList<String>(),
    "current" to linkedMapOf<String, Any?>(
        "version" to buildInfo.normalizedVersion,
        "version_code" to buildInfo.versionCode,
        "sha" to null,
        "short_sha" to null,
        "branch" to null,
        "label" to buildInfo.displayLabel,
    ),
    "latest" to latest,
    "progress" to linkedMapOf<String, Any?>(
        "percent" to percent,
        "bytes_downloaded" to bytesDownloaded,
        "bytes_total" to bytesTotal,
        "deps_changed" to false,
        "deps_pending_on_restart" to false,
    ),
    "error_code" to errorCode,
    "error_detail" to errorDetail,
    "retryable" to retryable,
    "retry_after_sec" to retryAfterSec,
    "notice" to notice,
    "checked_at" to checkedAt,
    "next_check_at" to nextCheckAt,
    "manual_cooldown_seconds" to manualCooldownSeconds,
    "last_result" to null,
)

interface UpdateService {
    val buildInfo: AppBuildInfo
    fun isApplyActive(): Boolean
    fun isInstallCritical(): Boolean
    fun isRestarting(): Boolean = false
    fun snapshot(
        bootId: String,
        liveBlocker: UpdateBlockStatus? = null,
        triggerBackgroundCheck: Boolean = false,
    ): LinkedHashMap<String, Any?>
    fun check(
        bootId: String,
        force: Boolean,
        userInitiated: Boolean,
        liveBlocker: UpdateBlockStatus? = null,
    ): UpdateActionResponse
    fun apply(
        bootId: String,
        expectedTarget: String? = null,
        acquireApplyGate: () -> UpdateBlockStatus?,
        recheckApplyGate: () -> UpdateBlockStatus?,
    ): UpdateActionResponse
    fun dismiss(
        bootId: String,
        targetId: String,
        liveBlocker: UpdateBlockStatus? = null,
    ): UpdateActionResponse
    fun cancel(
        bootId: String,
        liveBlocker: UpdateBlockStatus? = null,
    ): UpdateActionResponse
    fun verifiedLatestReleaseTag(): String? = null
    fun close() {}
}

object NoOpUpdateService : UpdateService {
    override val buildInfo: AppBuildInfo = AppBuildInfo()

    override fun isApplyActive(): Boolean = false

    override fun isInstallCritical(): Boolean = false

    override fun isRestarting(): Boolean = false

    override fun snapshot(
        bootId: String,
        liveBlocker: UpdateBlockStatus?,
        triggerBackgroundCheck: Boolean,
    ): LinkedHashMap<String, Any?> = buildCanonicalUpdateSnapshot(
        bootId = bootId,
        buildInfo = buildInfo,
        blockedReason = liveBlocker?.reason,
        blockedDetail = liveBlocker?.detail.orEmpty(),
    )

    override fun check(
        bootId: String,
        force: Boolean,
        userInitiated: Boolean,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse = UpdateActionResponse(
        200,
        linkedMapOf("ok" to true, "update" to snapshot(bootId, liveBlocker, false)),
    )

    override fun apply(
        bootId: String,
        expectedTarget: String?,
        acquireApplyGate: () -> UpdateBlockStatus?,
        recheckApplyGate: () -> UpdateBlockStatus?,
    ): UpdateActionResponse {
        val blocker = acquireApplyGate()
        if (blocker != null && blocker.reason != null) {
            return UpdateActionResponse(
                409,
                linkedMapOf(
                    "ok" to false,
                    "error" to blocker.reason,
                    "detail" to blocker.detail,
                    "update" to snapshot(bootId, blocker, false),
                ),
            )
        }
        return UpdateActionResponse(
            409,
            linkedMapOf(
                "ok" to false,
                "error" to "no_update_available",
                "detail" to "No update is ready to install.",
                "update" to snapshot(bootId, null, false),
            ),
        )
    }

    override fun dismiss(
        bootId: String,
        targetId: String,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse = UpdateActionResponse(
        200,
        linkedMapOf("ok" to true, "update" to snapshot(bootId, liveBlocker, false)),
    )

    override fun cancel(
        bootId: String,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse = UpdateActionResponse(
        200,
        linkedMapOf(
            "ok" to true,
            "canceled" to false,
            "update" to snapshot(bootId, liveBlocker, false),
        ),
    )
}

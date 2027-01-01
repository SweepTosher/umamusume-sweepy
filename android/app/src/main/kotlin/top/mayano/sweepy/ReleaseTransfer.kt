package top.mayano.sweepy

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.StatFs
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import top.mayano.sweepy.core.AppBuildInfo
import top.mayano.sweepy.core.JsonCodec
import top.mayano.sweepy.core.LatestReleaseRedirectResult
import top.mayano.sweepy.core.UpdateConstants
import top.mayano.sweepy.core.buildSafeReleaseUrl
import top.mayano.sweepy.core.bytesToHex
import top.mayano.sweepy.core.findSha256SumsAsset
import top.mayano.sweepy.core.hexToBytes
import top.mayano.sweepy.core.parseLatestReleaseRedirect
import top.mayano.sweepy.core.parseSha256Sums
import top.mayano.sweepy.core.sanitizeReleaseNotes
import top.mayano.sweepy.core.selectBestApkAsset
import top.mayano.sweepy.core.validateGitHubAssetUrl
import top.mayano.sweepy.core.validateRedirectUrl
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.net.URI
import java.nio.file.Files
import java.nio.file.attribute.PosixFilePermissions
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal data class VerifiedApkResult(
    val sha256: ByteArray,
    val versionCode: Long,
)

internal data class CachedReleaseMeta(
    val tag: String,
    val releaseUrl: String,
    val releaseNotes: String,
    val publishedAt: String,
    val apkName: String,
    val apkUrl: String,
    val apkSize: Long,
    val apkSha256: String?,
    val sha256SumsUrl: String?,
    val sha256SumsSize: Long,
    val rateLimitedMeta: Boolean,
)

internal class UpdateStageException(
    val code: String,
    val userDetail: String,
    val canRetry: Boolean = true,
    val releasesFallback: Boolean = false,
) : RuntimeException(userDetail)

internal class DownloadCanceledException : RuntimeException("canceled")

internal class ReleaseTransfer(
    private val appContext: Context,
    private val buildInfo: AppBuildInfo,
    baseHttp: OkHttpClient,
    private val partFile: File,
    private val updateDownloadProgress: (Long, Long) -> Unit,
) {
    @Volatile var cancelled = false
        private set
    private var activeCall: Call? = null

    @Synchronized fun begin() {
        cancelled = false
    }

    @Synchronized fun cancel(): Call? {
        cancelled = true
        return activeCall
    }

    private val downloadHttp: OkHttpClient = baseHttp.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(0, TimeUnit.SECONDS)
        .build()

    private val metadataHttp: OkHttpClient = baseHttp.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()

    sealed class Metadata {
        data class Ready(val meta: CachedReleaseMeta) : Metadata()
        object NoApkYet : Metadata()
        data class RateLimited(val resetAtSec: Long) : Metadata()
    }

    private fun resolveStage1RedirectLocation(location: String?): String? =
        when (val parsed = parseLatestReleaseRedirect(location)) {
            is LatestReleaseRedirectResult.Tag -> parsed.tag
            LatestReleaseRedirectResult.NoReleases -> null
            LatestReleaseRedirectResult.Blocked -> throw UpdateStageException(
                "redirect_blocked",
                "Unexpected update redirect destination.",
            )
        }

    fun latestTag(): String? {
        val headReq = Request.Builder()
            .url(UpdateConstants.RELEASES_LATEST_URL)
            .head()
            .header("User-Agent", UpdateConstants.USER_AGENT)
            .build()
        val resp = metadataHttp.newCall(headReq).execute()
        val statusCode: Int
        val location: String?
        resp.use { r ->
            statusCode = r.code
            location = r.header("Location")
        }
        if (statusCode == 405) {
            val getReq = Request.Builder()
                .url(UpdateConstants.RELEASES_LATEST_URL)
                .get()
                .header("User-Agent", UpdateConstants.USER_AGENT)
                .build()
            metadataHttp.newCall(getReq).execute().use { r ->
                if (r.code in 301..308) {
                    return resolveStage1RedirectLocation(r.header("Location"))
                }
                if (r.code == 404) return null
                throw UpdateStageException("network_error", "Could not check GitHub Releases.")
            }
        }
        if (statusCode in 301..308) {
            return resolveStage1RedirectLocation(location)
        }
        if (statusCode == 404) return null
        throw UpdateStageException("network_error", "Could not check GitHub Releases.")
    }

    fun metadata(tag: String, nowSec: Long): Metadata {
        val initialUrl = "${UpdateConstants.API_RELEASE_TAG_URL_PREFIX}$tag"
        val response = executePinnedRequest(
            client = metadataHttp,
            initialUrl = initialUrl,
            allowedHosts = UpdateConstants.ALLOWED_API_HOSTS,
            maxHops = UpdateConstants.MAX_API_REDIRECT_HOPS,
            requiredPathPrefix = UpdateConstants.API_RELEASE_PATH_PREFIX,
            headers = mapOf(
                "User-Agent" to UpdateConstants.USER_AGENT,
                "Accept" to "application/vnd.github+json",
                "X-GitHub-Api-Version" to "2022-11-28",
            ),
        )
        response.use { resp ->
            val code = resp.code
            if (code == 429 || (code == 403 && resp.header("X-RateLimit-Remaining") == "0")) {
                val resetSec = computeRateLimitResetSec(resp, nowSec)
                return Metadata.RateLimited(resetSec)
            }
            if (code == 403) {
                return Metadata.RateLimited(nowSec + 300L)
            }
            if (code == 404) {
                return Metadata.NoApkYet
            }
            if (!resp.isSuccessful) {
                throw UpdateStageException("network_error", "Could not load release metadata from GitHub.")
            }
            val rawBytes = readBodyCapped(resp, UpdateConstants.MAX_METADATA_BYTES)
            val parsed = runCatching { JsonCodec.decodeMap(rawBytes.toString(Charsets.UTF_8)) }.getOrNull()
                ?: throw UpdateStageException("invalid_release", "Release metadata was malformed.")
            if (parsed["draft"] == true || parsed["prerelease"] == true) {
                return Metadata.NoApkYet
            }
            val assetsRaw = JsonCodec.asList(parsed["assets"]).orEmpty().mapNotNull(JsonCodec::asMap)
            val bestApk = selectBestApkAsset(
                assets = assetsRaw,
                supportedAbis = Build.SUPPORTED_ABIS?.toList().orEmpty(),
                tag = tag,
            ) ?: return Metadata.NoApkYet

            val shaSums = findSha256SumsAsset(assetsRaw)
            val notes = sanitizeReleaseNotes(parsed["body"] as? String, 1000)
            val publishedAt = (parsed["published_at"] as? String)?.trim().orEmpty().take(64)
            return Metadata.Ready(
                CachedReleaseMeta(
                    tag = tag,
                    releaseUrl = buildSafeReleaseUrl(tag),
                    releaseNotes = notes,
                    publishedAt = publishedAt,
                    apkName = bestApk.name,
                    apkUrl = bestApk.downloadUrl,
                    apkSize = bestApk.size,
                    apkSha256 = bestApk.sha256Hex,
                    sha256SumsUrl = shaSums?.first,
                    sha256SumsSize = shaSums?.second ?: 0L,
                    rateLimitedMeta = false,
                )
            )
        }
    }

    private fun computeRateLimitResetSec(resp: Response, nowSec: Long): Long {
        val retryAfter = resp.header("Retry-After")?.trim()?.toLongOrNull()
        val delta = if (retryAfter != null && retryAfter > 0L) {
            retryAfter
        } else {
            val resetEpoch = resp.header("X-RateLimit-Reset")?.trim()?.toLongOrNull()
            if (resetEpoch != null && resetEpoch > nowSec) resetEpoch - nowSec else 600L
        }
        return nowSec + delta.coerceIn(60L, 3600L)
    }

    private fun executePinnedRequest(
        client: OkHttpClient,
        initialUrl: String,
        allowedHosts: Set<String>,
        maxHops: Int,
        requiredPathPrefix: String? = null,
        headers: Map<String, String> = emptyMap(),
        trackActiveCall: Boolean = false,
    ): Response {
        var currentUrl = validateRedirectUrl(initialUrl, initialUrl, allowedHosts)
            ?: throw UpdateStageException("redirect_blocked", "Update URL failed host security validation.", canRetry = false)
        if (requiredPathPrefix != null) {
            val p = runCatching { URI(currentUrl).rawPath }.getOrNull().orEmpty()
            if (!p.startsWith(requiredPathPrefix)) {
                throw UpdateStageException("redirect_blocked", "Update URL path failed validation.", canRetry = false)
            }
        }
        for (hop in 0..maxHops) {
            val reqBuilder = Request.Builder().url(currentUrl).get()
            for ((k, v) in headers) {
                reqBuilder.header(k, v)
            }
            val call = client.newCall(reqBuilder.build())
            if (trackActiveCall) {
                synchronized(this) {
                    if (cancelled) throw DownloadCanceledException()
                    activeCall = call
                }
            }
            val resp = try {
                call.execute()
            } catch (t: Throwable) {
                if (trackActiveCall) {
                    synchronized(this) {
                        if (activeCall === call) activeCall = null
                    }
                }
                throw t
            }
            if (resp.code in setOf(301, 302, 303, 307, 308)) {
                val loc = resp.header("Location").orEmpty()
                resp.close()
                if (trackActiveCall) {
                    synchronized(this) {
                        if (activeCall === call) activeCall = null
                    }
                }
                if (hop >= maxHops) {
                    throw UpdateStageException("redirect_blocked", "Too many redirects while contacting GitHub.")
                }
                val nextUrl = validateRedirectUrl(currentUrl, loc, allowedHosts)
                    ?: throw UpdateStageException("redirect_blocked", "Blocked untrusted redirect during update.", canRetry = false)
                if (requiredPathPrefix != null) {
                    val p = runCatching { URI(nextUrl).rawPath }.getOrNull().orEmpty()
                    if (!p.startsWith(requiredPathPrefix)) {
                        throw UpdateStageException("redirect_blocked", "Blocked unexpected API redirect path.", canRetry = false)
                    }
                }
                currentUrl = nextUrl
                continue
            }
            return resp
        }
        throw UpdateStageException("redirect_blocked", "Too many redirects while contacting GitHub.")
    }

    private fun readBodyCapped(resp: Response, maxBytes: Int): ByteArray {
        val stream = resp.body.byteStream()
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var total = 0
        while (true) {
            val n = stream.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) {
                throw UpdateStageException("invalid_release", "Release metadata exceeded size limit.")
            }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun clearActiveCall() {
        synchronized(this) {
            activeCall = null
        }
    }

    fun downloadApkWithRetry(meta: CachedReleaseMeta): Long {
        val safeDownloadUrl = validateGitHubAssetUrl(meta.apkUrl)
            ?: throw UpdateStageException("redirect_blocked", "Update download URL failed host security validation.", canRetry = false)
        runCatching { partFile.delete() }
        var offset = 0L
        var expectedTotal = meta.apkSize
        var lastEtag: String? = null
        val retryDelaysMs = longArrayOf(1000L, 3000L)

        for (attempt in 0..retryDelaysMs.size) {
            if (cancelled) throw DownloadCanceledException()
            if (offset in 1L..3L) {
                offset = 0L
                runCatching { partFile.delete() }
            }
            val reqHeaders = LinkedHashMap<String, String>()
            reqHeaders["User-Agent"] = UpdateConstants.USER_AGENT
            reqHeaders["Accept"] = "application/octet-stream"
            if (offset >= 4L) {
                reqHeaders["Range"] = "bytes=$offset-"
                val etag = lastEtag
                if (!etag.isNullOrBlank()) {
                    reqHeaders["If-Range"] = etag
                }
            }
            try {
                try {
                    executePinnedRequest(
                        client = downloadHttp,
                        initialUrl = safeDownloadUrl,
                        allowedHosts = UpdateConstants.ALLOWED_REDIRECT_HOSTS,
                        maxHops = UpdateConstants.MAX_REDIRECT_HOPS,
                        headers = reqHeaders,
                        trackActiveCall = true,
                    ).use { resp ->
                        if (resp.code == 416 && offset > 0L) {
                            offset = 0L
                            runCatching { partFile.delete() }
                            throw IOException("Range reset")
                        }
                        if (resp.code != 200 && resp.code != 206) {
                            throw UpdateStageException("network_error", "Download failed (HTTP ${resp.code}). Check connection and retry.")
                        }
                        if (resp.code == 206) {
                            val contentRange = resp.header("Content-Range")?.trim().orEmpty()
                            if (offset < 4L || !contentRange.startsWith("bytes $offset-")) {
                                offset = 0L
                                runCatching { partFile.delete() }
                                throw IOException("Unexpected Content-Range header")
                            }
                            val slashIdx = contentRange.lastIndexOf('/')
                            if (slashIdx > 0) {
                                val rangeTotal = contentRange.substring(slashIdx + 1).trim().toLongOrNull()
                                if (rangeTotal != null && meta.apkSize > 0L && rangeTotal != meta.apkSize) {
                                    throw UpdateStageException("size_invalid", "Downloaded package size did not match release metadata.", canRetry = false)
                                }
                            }
                        }
                        if (resp.code == 200 && offset > 0L) {
                            offset = 0L
                            runCatching { partFile.delete() }
                        }
                        resp.header("ETag")?.trim()?.takeIf { it.isNotEmpty() }?.let { lastEtag = it }

                        val contentLen = resp.header("Content-Length")?.trim()?.toLongOrNull() ?: -1L
                        val totalFromResp = when {
                            resp.code == 206 && contentLen > 0L -> offset + contentLen
                            resp.code == 200 && contentLen > 0L -> contentLen
                            else -> expectedTotal
                        }
                        if (totalFromResp > 0L) {
                            if (totalFromResp < UpdateConstants.MIN_APK_BYTES || totalFromResp > UpdateConstants.MAX_APK_BYTES) {
                                throw UpdateStageException("size_invalid", "Downloaded package size is out of allowed bounds.", canRetry = false)
                            }
                            if (meta.apkSize > 0L && totalFromResp != meta.apkSize) {
                                throw UpdateStageException("size_invalid", "Downloaded package size did not match release metadata.", canRetry = false)
                            }
                            val needed = maxOf(
                                totalFromResp * 2L + UpdateConstants.FREE_SPACE_OVERHEAD_BYTES,
                                UpdateConstants.MIN_FREE_SPACE_BYTES,
                            )
                            if (availableCacheBytes() < needed) {
                                throw UpdateStageException("insufficient_storage", formatRequiredMbMessage(needed), canRetry = true)
                            }
                            expectedTotal = totalFromResp
                        }

                        RandomAccessFile(partFile, "rw").use { raf ->
                            runCatching {
                                Files.setPosixFilePermissions(partFile.toPath(), PosixFilePermissions.fromString("rw-------"))
                            }
                            if (offset == 0L) {
                                raf.setLength(0L)
                            }
                            raf.seek(offset)
                            val input = resp.body.byteStream()
                            val buf = ByteArray(16 * 1024)
                            var sinceProgress = 0L
                            val headerBytes = ByteArray(4)
                            var headerRead = if (offset >= 4L) 4 else 0
                            while (true) {
                                if (cancelled) throw DownloadCanceledException()
                                val n = input.read(buf)
                                if (n < 0) break
                                if (n == 0) continue
                                if (headerRead < 4) {
                                    val take = minOf(4 - headerRead, n)
                                    System.arraycopy(buf, 0, headerBytes, headerRead, take)
                                    headerRead += take
                                    if (headerRead == 4) {
                                        if (
                                            headerBytes[0] != 0x50.toByte() ||
                                            headerBytes[1] != 0x4B.toByte() ||
                                            headerBytes[2] != 0x03.toByte() ||
                                            headerBytes[3] != 0x04.toByte()
                                        ) {
                                            throw UpdateStageException(
                                                "magic_invalid",
                                                "Download interrupted by network. Check connection and retry.",
                                                canRetry = true,
                                            )
                                        }
                                    }
                                }
                                offset += n
                                if (offset > UpdateConstants.MAX_APK_BYTES) {
                                    throw UpdateStageException("size_invalid", "Downloaded package exceeded size limit.", canRetry = false)
                                }
                                raf.write(buf, 0, n)
                                sinceProgress += n
                                if (sinceProgress >= 64 * 1024L) {
                                    sinceProgress = 0L
                                    updateDownloadProgress(offset, expectedTotal)
                                }
                            }
                            raf.fd.sync()
                        }
                        updateDownloadProgress(offset, expectedTotal)
                        if (offset < UpdateConstants.MIN_APK_BYTES) {
                            throw UpdateStageException("size_invalid", "Downloaded package was incomplete.", canRetry = true)
                        }
                        if (expectedTotal > 0L && offset != expectedTotal) {
                            throw IOException("Truncated APK stream")
                        }
                        return offset
                    }
                } finally {
                    clearActiveCall()
                }
            } catch (exc: DownloadCanceledException) {
                throw exc
            } catch (exc: UpdateStageException) {
                throw exc
            } catch (exc: IOException) {
                if (cancelled) throw DownloadCanceledException()
                if (attempt >= retryDelaysMs.size) {
                    throw UpdateStageException("network_error", "Download interrupted by network. Check connection and retry.", canRetry = true)
                }
                runCatching { Thread.sleep(retryDelaysMs[attempt]) }
            }
        }
        throw UpdateStageException("network_error", "Download interrupted by network. Check connection and retry.", canRetry = true)
    }

    fun verifyApkFile(
        apkFile: File,
        meta: CachedReleaseMeta,
        expectedSize: Long,
        checkCancel: Boolean,
    ): VerifiedApkResult {
        val actualSize = apkFile.length()
        if (actualSize !in UpdateConstants.MIN_APK_BYTES..UpdateConstants.MAX_APK_BYTES || actualSize != expectedSize) {
            throw UpdateStageException("size_invalid", "Downloaded package size verification failed.", canRetry = true)
        }
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(apkFile).use { fis ->
            val magic = ByteArray(4)
            var mRead = 0
            while (mRead < 4) {
                val n = fis.read(magic, mRead, 4 - mRead)
                if (n < 0) break
                mRead += n
            }
            if (
                mRead < 4 ||
                magic[0] != 0x50.toByte() ||
                magic[1] != 0x4B.toByte() ||
                magic[2] != 0x03.toByte() ||
                magic[3] != 0x04.toByte()
            ) {
                throw UpdateStageException("magic_invalid", "Downloaded file is not a valid Android APK.", canRetry = true)
            }
            digest.update(magic, 0, 4)
            val buf = ByteArray(64 * 1024)
            while (true) {
                if (checkCancel && cancelled) throw DownloadCanceledException()
                val n = fis.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
            }
        }
        val actualSha256 = digest.digest()

        if (!meta.apkSha256.isNullOrBlank()) {
            val expectedBytes = hexToBytes(meta.apkSha256)
                ?: throw UpdateStageException("digest_mismatch", "Release checksum metadata was invalid.", canRetry = false)
            if (!MessageDigest.isEqual(actualSha256, expectedBytes)) {
                throw UpdateStageException("digest_mismatch", "Downloaded package checksum mismatch.", canRetry = true)
            }
        }

        if (!meta.sha256SumsUrl.isNullOrBlank()) {
            val safeSumsUrl = validateGitHubAssetUrl(meta.sha256SumsUrl)
                ?: throw UpdateStageException("redirect_blocked", "Release checksum URL failed host security validation.", canRetry = false)
            val sumsText = try {
                executePinnedRequest(
                    client = metadataHttp,
                    initialUrl = safeSumsUrl,
                    allowedHosts = UpdateConstants.ALLOWED_REDIRECT_HOSTS,
                    maxHops = UpdateConstants.MAX_REDIRECT_HOPS,
                    headers = mapOf("User-Agent" to UpdateConstants.USER_AGENT),
                    trackActiveCall = checkCancel,
                ).use { resp ->
                    if (!resp.isSuccessful) {
                        throw UpdateStageException("digest_mismatch", "Could not verify release SHA256SUMS file.", canRetry = true)
                    }
                    readBodyCapped(resp, UpdateConstants.MAX_SHA256SUMS_BYTES).toString(Charsets.UTF_8)
                }
            } finally {
                if (checkCancel) {
                    clearActiveCall()
                }
            }
            val expectedHex = parseSha256Sums(sumsText, meta.apkName)
                ?: throw UpdateStageException("digest_mismatch", "Release SHA256SUMS did not list this APK.", canRetry = false)
            val expectedBytes = hexToBytes(expectedHex)
                ?: throw UpdateStageException("digest_mismatch", "Release SHA256SUMS entry was malformed.", canRetry = false)
            if (!MessageDigest.isEqual(actualSha256, expectedBytes)) {
                throw UpdateStageException("digest_mismatch", "Downloaded package checksum mismatch.", canRetry = true)
            }
        }

        val pm = appContext.packageManager
        val archiveInfo = readArchivePackageInfo(pm, apkFile.absolutePath)
            ?: throw UpdateStageException("invalid_release", "Update package could not be parsed.", canRetry = true)
        if (archiveInfo.packageName != appContext.packageName) {
            throw UpdateStageException("package_mismatch", "Update package ID does not match Sweepy.", canRetry = false)
        }
        val archiveVersionCode = PackageInfoCompat.getLongVersionCode(archiveInfo)
        if (archiveVersionCode <= buildInfo.versionCode) {
            throw UpdateStageException("downgrade_blocked", "Update package version is not newer than the installed app.", canRetry = false)
        }
        val archiveAppInfo = archiveInfo.applicationInfo
            ?: throw UpdateStageException("invalid_release", "Update package metadata is incomplete.", canRetry = false)
        if ((archiveAppInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            throw UpdateStageException(
                code = "debug_build",
                userDetail = "Update package is a debug build and was blocked.",
                canRetry = false,
            )
        }
        if (archiveAppInfo.targetSdkVersion < 24) {
            throw UpdateStageException("invalid_release", "Update package target SDK is unsupported.", canRetry = false)
        }

        val installedInfo = readInstalledPackageInfoWithSigners(pm, appContext.packageName)
            ?: throw UpdateStageException("signature_mismatch", "Could not verify installed app signature.", canRetry = false, releasesFallback = true)
        if (!verifyArchiveSigners(installedInfo, archiveInfo)) {
            throw UpdateStageException(
                code = "signature_mismatch",
                userDetail = "This update was signed with a different key. Open GitHub Releases for manual installation.",
                canRetry = false,
                releasesFallback = true,
            )
        }

        return VerifiedApkResult(sha256 = actualSha256, versionCode = archiveVersionCode)
    }

    private fun readArchivePackageInfo(pm: PackageManager, apkPath: String): PackageInfo? = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
            @Suppress("DEPRECATION")
            val flags = PackageManager.GET_SIGNING_CERTIFICATES.toLong() or PackageManager.GET_SIGNATURES.toLong()
            pm.getPackageArchiveInfo(apkPath, PackageManager.PackageInfoFlags.of(flags))
        }
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> {
            @Suppress("DEPRECATION")
            val flags = PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
            pm.getPackageArchiveInfo(apkPath, flags)
        }
        else -> {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
        }
    }

    private fun readInstalledPackageInfoWithSigners(pm: PackageManager, pkg: String): PackageInfo? = runCatching {
        when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                @Suppress("DEPRECATION")
                val flags = PackageManager.GET_SIGNING_CERTIFICATES.toLong() or PackageManager.GET_SIGNATURES.toLong()
                pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(flags))
            }
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> {
                @Suppress("DEPRECATION")
                val flags = PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
                pm.getPackageInfo(pkg, flags)
            }
            else -> {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES)
            }
        }
    }.getOrNull()

    private fun hashCerts(rawBytesList: List<ByteArray>): List<ByteArray> {
        val dedup = LinkedHashMap<String, ByteArray>()
        for (cert in rawBytesList) {
            val hash = MessageDigest.getInstance("SHA-256").digest(cert)
            dedup[bytesToHex(hash)] = hash
        }
        return dedup.values.toList()
    }

    private fun extractCertSha256List(pkgInfo: PackageInfo): List<ByteArray> {
        val rawBytesList = mutableListOf<ByteArray>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val si = pkgInfo.signingInfo
            if (si != null) {
                val signers = if (si.hasMultipleSigners()) {
                    si.apkContentsSigners
                } else {
                    si.signingCertificateHistory?.lastOrNull()?.let { arrayOf(it) } ?: si.apkContentsSigners
                }
                if (signers != null) {
                    for (sig in signers) {
                        rawBytesList.add(sig.toByteArray())
                    }
                }
            }
        }
        if (rawBytesList.isEmpty()) {
            @Suppress("DEPRECATION")
            val legacy = pkgInfo.signatures
            if (legacy != null) {
                for (sig in legacy) {
                    rawBytesList.add(sig.toByteArray())
                }
            }
        }
        return hashCerts(rawBytesList)
    }

    private fun extractSigningHistorySha256(pkgInfo: PackageInfo): List<ByteArray> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return emptyList()
        val si = pkgInfo.signingInfo ?: return emptyList()
        if (si.hasMultipleSigners()) return emptyList()
        val history = si.signingCertificateHistory ?: return emptyList()
        return hashCerts(history.map { it.toByteArray() })
    }

    private fun hasMultipleSignersCompat(pkgInfo: PackageInfo): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            pkgInfo.signingInfo?.let { return it.hasMultipleSigners() }
        }
        return extractCertSha256List(pkgInfo).size > 1
    }

    private fun verifyArchiveSigners(installedInfo: PackageInfo, archiveInfo: PackageInfo): Boolean {
        val installedCerts = extractCertSha256List(installedInfo)
        val archiveCerts = extractCertSha256List(archiveInfo)
        if (certSetsEqual(installedCerts, archiveCerts)) return true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (!hasMultipleSignersCompat(installedInfo) && !hasMultipleSignersCompat(archiveInfo) && installedCerts.size == 1) {
                val archiveHistory = extractSigningHistorySha256(archiveInfo)
                if (archiveHistory.any { MessageDigest.isEqual(it, installedCerts[0]) }) {
                    return true
                }
            }
        }
        return false
    }

    private fun certSetsEqual(a: List<ByteArray>, b: List<ByteArray>): Boolean {
        if (a.isEmpty() || b.isEmpty() || a.size != b.size) return false
        val matched = BooleanArray(b.size)
        for (da in a) {
            var found = false
            for (i in b.indices) {
                if (!matched[i] && MessageDigest.isEqual(da, b[i])) {
                    matched[i] = true
                    found = true
                    break
                }
            }
            if (!found) return false
        }
        return true
    }

    fun formatRequiredMbMessage(requiredBytes: Long): String {
        val mb = ((requiredBytes + (1024L * 1024L) - 1L) / (1024L * 1024L)).coerceAtLeast(1L)
        return "At least $mb MB of free space is required to update."
    }

    fun availableCacheBytes(): Long = runCatching {
        StatFs(appContext.cacheDir.absolutePath).availableBytes
    }.getOrDefault(0L)

}

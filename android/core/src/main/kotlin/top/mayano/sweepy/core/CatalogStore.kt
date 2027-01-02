package top.mayano.sweepy.core

import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.min
import kotlin.random.Random

data class CatalogBaseline(
    val schemaVersion: Int,
    val resVer: Int,
    val catalogRev: Int,
    val catalogVersion: String,
    val manifestSha256: String,
)

data class ActiveCatalogState(
    val resVer: Int,
    val catalogRev: Int,
    val catalogVersion: String,
    val manifestSha256: String,
    val releaseDir: Path?,
    val files: Map<String, Path>,
    val catalog: Catalog,
    val source: String,
)

private class OverlayAssetSource(
    private val bundled: AssetSource,
    private val overlayFiles: Map<String, Path>,
) : AssetSource {
    override fun readBytes(relativePath: String): ByteArray? {
        val clean = CatalogStore.normalizeRelPath(relativePath)
        if (clean in CatalogStore.CATALOG_ALLOWLIST) {
            val candidate = overlayFiles[clean]
            if (candidate != null && !Files.isSymbolicLink(candidate) && Files.isRegularFile(candidate)) {
                val data = runCatching { Files.readAllBytes(candidate) }.getOrNull()
                if (data != null) return data
            }
        }
        return bundled.readBytes(relativePath)
    }
}

private data class PendingCatalogRelease(
    val state: ActiveCatalogState,
    val activeRecord: LinkedHashMap<String, Any?>,
    val etag: String,
    val apiUrl: String,
    val stagedAtSec: Double,
)

class CatalogStore(
    catalogDir: Path,
    private val bundledAssets: AssetSource,
    http: OkHttpClient,
    private val apiUrlProvider: () -> String,
    private val isBusyProvider: () -> Boolean = { false },
    private val onActivated: ((ActiveCatalogState) -> Unit)? = null,
    private val autoCheck: Boolean = true,
) : Closeable {
    val catalogDir: Path = catalogDir.toAbsolutePath().normalize()
    val releasesDir: Path = this.catalogDir.resolve("releases").toAbsolutePath().normalize()
    val activePath: Path = this.catalogDir.resolve("active.json")
    val checkStatePath: Path = this.catalogDir.resolve("check_state.json")
    val baseline: CatalogBaseline = loadBundledBaseline(bundledAssets)

    private val client: OkHttpClient = http.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build()

    private val lock = Any()
    private val closed = AtomicBoolean(false)
    private val checkInProgress = AtomicBoolean(false)
    private val activeCall = AtomicReference<Call?>(null)
    private var pending: PendingCatalogRelease? = null
    private val activeRef: AtomicReference<ActiveCatalogState>
    private val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { task ->
        Thread(task, "sweepy-catalog-sync").apply { isDaemon = true }
    }

    init {
        runCatching { PrivateFiles.ensurePrivateDir(this.catalogDir) }
        val bootState = loadBootState()
        activeRef = AtomicReference(bootState)
        cleanupStaleReleases(bootState)
        if (autoCheck && !isUpdateCheckDisabled()) {
            runCatching {
                executor.schedule({ triggerBackgroundCheck() }, 2L, TimeUnit.SECONDS)
            }
        }
    }

    val active: ActiveCatalogState get() = activeRef.get()
    val catalog: Catalog get() = activeRef.get().catalog
    val catalogVersion: String get() = activeRef.get().catalogVersion

    fun overlayFilesForWeb(): Map<String, Path> =
        activeRef.get().files.filterKeys { it in WEB_OVERLAY_ALLOWLIST }

    private fun bundledState(): ActiveCatalogState = ActiveCatalogState(
        resVer = baseline.resVer,
        catalogRev = baseline.catalogRev,
        catalogVersion = baseline.catalogVersion,
        manifestSha256 = baseline.manifestSha256,
        releaseDir = null,
        files = emptyMap(),
        catalog = Catalog(bundledAssets),
        source = "bundled",
    )

    private fun hasSymlinkComponent(base: Path, cleanRel: String): Boolean {
        var cur = base
        for (part in cleanRel.split('/')) {
            cur = cur.resolve(part)
            if (Files.isSymbolicLink(cur)) return true
        }
        return false
    }

    private fun loadBootState(): ActiveCatalogState {
        if (Files.isSymbolicLink(activePath) || !Files.isRegularFile(activePath)) return bundledState()
        return runCatching {
            val obj = JsonCodec.decodeMap(Files.readAllBytes(activePath).toString(Charsets.UTF_8))
            if (JsonCodec.asInt(obj["schema_version"], 0) != CATALOG_SCHEMA_VERSION) {
                return@runCatching bundledState()
            }
            val resVer = JsonCodec.asInt(obj["res_ver"], 0)
            val catalogRev = JsonCodec.asInt(obj["catalog_rev"], 0)
            val catalogVer = JsonCodec.asString(obj["catalog_version"], "").trim()
            val manifestSha = JsonCodec.asString(obj["manifest_sha256"], "").trim()
            val relName = JsonCodec.asString(obj["release_dir"], "").trim()
            val filesObj = JsonCodec.asMap(obj["files"])
            if (
                catalogVer.isEmpty() ||
                relName == "." ||
                relName == ".." ||
                !REL_DIR_RE.matches(relName) ||
                filesObj.isNullOrEmpty()
            ) {
                return@runCatching bundledState()
            }
            if (!isNewerVersion(resVer, catalogRev, baseline.resVer, baseline.catalogRev)) {
                return@runCatching bundledState()
            }
            val rawRelDir = releasesDir.resolve(relName)
            if (Files.isSymbolicLink(rawRelDir)) {
                return@runCatching bundledState()
            }
            val relDir = rawRelDir.toAbsolutePath().normalize()
            if (relDir.parent != releasesDir || !Files.isDirectory(relDir)) {
                return@runCatching bundledState()
            }
            val resolvedFiles = LinkedHashMap<String, Path>()
            for ((rawRel, rawMeta) in filesObj) {
                val clean = normalizeRelPath(rawRel)
                val meta = JsonCodec.asMap(rawMeta) ?: return@runCatching bundledState()
                if (clean !in CATALOG_ALLOWLIST) return@runCatching bundledState()
                val expectedSize = JsonCodec.asLong(meta["size"], -1L)
                val expectedSha = JsonCodec.asString(meta["sha256"], "").trim().lowercase()
                if (expectedSize <= 0L || expectedSize > MAX_BLOB_BYTES || !SHA256_RE.matches(expectedSha)) {
                    return@runCatching bundledState()
                }
                if (hasSymlinkComponent(relDir, clean)) {
                    return@runCatching bundledState()
                }
                val target = relDir.resolve(clean).toAbsolutePath().normalize()
                if (!target.startsWith(relDir) || !Files.isRegularFile(target)) {
                    return@runCatching bundledState()
                }
                val rawBytes = Files.readAllBytes(target)
                if (rawBytes.size.toLong() != expectedSize) return@runCatching bundledState()
                if (!MessageDigest.isEqual(sha256Bytes(rawBytes), hexToBytes(expectedSha))) {
                    return@runCatching bundledState()
                }
                resolvedFiles[clean] = target
            }
            if (resolvedFiles.isEmpty()) return@runCatching bundledState()
            val bootCatalog = validateCandidateFiles(resolvedFiles)
            ActiveCatalogState(
                resVer = resVer,
                catalogRev = catalogRev,
                catalogVersion = catalogVer,
                manifestSha256 = manifestSha,
                releaseDir = relDir,
                files = resolvedFiles,
                catalog = bootCatalog,
                source = "ota",
            )
        }.getOrElse { bundledState() }
    }

    private fun cleanupStaleReleases(current: ActiveCatalogState) {
        if (!Files.isDirectory(releasesDir)) return
        val keepName = current.releaseDir?.fileName?.toString() ?: ""
        runCatching {
            Files.newDirectoryStream(releasesDir).use { stream ->
                for (child in stream) {
                    if (child.fileName?.toString() == keepName) continue
                    deleteRecursively(child)
                }
            }
        }
    }

    private fun loadCheckState(): Map<String, Any?> {
        if (Files.isSymbolicLink(checkStatePath) || !Files.isRegularFile(checkStatePath)) return emptyMap()
        return runCatching {
            JsonCodec.decodeMap(Files.readAllBytes(checkStatePath).toString(Charsets.UTF_8))
        }.getOrDefault(emptyMap())
    }

    private fun saveCheckState(state: Map<String, Any?>) {
        if (closed.get()) return
        runCatching {
            PrivateFiles.atomicWriteUtf8(checkStatePath, JsonCodec.encodePretty(state))
        }
    }

    private fun resolveApiUrl(): String {
        val rawApiUrl = apiUrlProvider().trim()
        return validateBrainUrl(rawApiUrl.ifEmpty { DEFAULT_API_URL })
    }

    fun promotePendingIfIdle(): Boolean {
        var activated: ActiveCatalogState? = null
        var staleDir: Path? = null
        var stateToSave: LinkedHashMap<String, Any?>? = null
        synchronized(lock) {
            if (closed.get()) return false
            val next = pending ?: return false
            val busy = runCatching { isBusyProvider() }.getOrDefault(true)
            if (busy) return false
            val cur = activeRef.get()
            if (!isNewerVersion(next.state.resVer, next.state.catalogRev, cur.resVer, cur.catalogRev)) {
                val candDir = next.state.releaseDir
                if (candDir != null && candDir != cur.releaseDir) {
                    staleDir = candDir
                }
                pending = null
            } else {
                val written = runCatching {
                    PrivateFiles.atomicWriteUtf8(activePath, JsonCodec.encodePretty(next.activeRecord))
                }.isSuccess
                if (!written) return false
                activeRef.set(next.state)
                pending = null
                activated = next.state
                val now = System.currentTimeMillis() / 1000.0
                stateToSave = linkedMapOf(
                    "last_check_at" to now,
                    "next_check_at" to now + CHECK_TTL_SECONDS + Random.nextInt(0, CHECK_JITTER_SECONDS + 1),
                    "etag" to next.etag,
                    "applied_catalog_version" to next.state.catalogVersion,
                    "api_url" to next.apiUrl,
                    "error_count" to 0,
                )
            }
        }
        staleDir?.let { deleteRecursively(it) }
        stateToSave?.let { saveCheckState(it) }
        val act = activated ?: return false
        runCatching { onActivated?.invoke(act) }
        return true
    }

    fun triggerBackgroundCheck(force: Boolean = false) {
        if (isUpdateCheckDisabled()) return
        promotePendingIfIdle()
        if (closed.get()) return
        if (!force && !autoCheck) return
        if (!force) {
            val now = System.currentTimeMillis() / 1000.0
            val curApiUrl = runCatching { resolveApiUrl() }.getOrDefault("")
            val skipPending = synchronized(lock) {
                val p = pending
                p != null && p.apiUrl == curApiUrl && (now - p.stagedAtSec) < CHECK_TTL_SECONDS
            }
            if (skipPending) return
            val st = loadCheckState()
            val nextAt = JsonCodec.asDouble(st["next_check_at"], 0.0)
            val errCount = JsonCodec.asInt(st["error_count"], 0).coerceAtLeast(0)
            val savedApplied = JsonCodec.asString(st["applied_catalog_version"], "").trim()
            val savedApiUrl = JsonCodec.asString(st["api_url"], "").trim()
            val curVer = activeRef.get().catalogVersion
            val apiMatches = savedApiUrl.isEmpty() || curApiUrl.isEmpty() || savedApiUrl == curApiUrl
            val appliedMatches = savedApplied.isEmpty() || savedApplied == curVer
            if (nextAt > now && nextAt - now <= CHECK_TTL_SECONDS + CHECK_JITTER_SECONDS + 60) {
                if (errCount > 0) {
                    if (apiMatches) return
                } else if (apiMatches && appliedMatches) {
                    return
                }
            }
        }
        if (!checkInProgress.compareAndSet(false, true)) return
        val submitted = runCatching {
            executor.execute {
                try {
                    checkAndStage(force = force)
                } catch (_: Exception) {
                    return@execute
                } finally {
                    checkInProgress.set(false)
                }
            }
        }.isSuccess
        if (!submitted) {
            checkInProgress.set(false)
        }
    }

    private data class HttpBlobResponse(
        val code: Int,
        val body: ByteArray,
        val etag: String,
    )

    private fun httpGet(url: String, maxBytes: Int, etag: String = ""): HttpBlobResponse {
        if (closed.get()) throw IllegalStateException("CatalogStore closed")
        val reqBuilder = Request.Builder()
            .url(url)
            .get()
            .header("Accept", "application/json")
            .header("User-Agent", "sweepy-catalog/1.0")
        if (etag.isNotEmpty()) {
            reqBuilder.header("If-None-Match", etag)
        }
        val call = client.newCall(reqBuilder.build())
        activeCall.set(call)
        if (closed.get()) {
            activeCall.compareAndSet(call, null)
            call.cancel()
            throw IllegalStateException("CatalogStore closed")
        }
        try {
            call.execute().use { resp ->
                val code = resp.code
                val respEtag = resp.header("ETag") ?: ""
                if (code == 304) {
                    return HttpBlobResponse(304, ByteArray(0), respEtag)
                }
                if (code != 200) {
                    throw IllegalStateException("Catalog HTTP $code")
                }
                val bytes = resp.body.byteStream().use { readBounded(it, maxBytes) }
                return HttpBlobResponse(code, bytes, respEtag)
            }
        } finally {
            activeCall.compareAndSet(call, null)
        }
    }

    private fun validateCandidateFiles(stagedFiles: Map<String, Path>): Catalog {
        val parsedMaps = HashMap<String, Map<String, Any?>>()
        for ((rel, path) in stagedFiles) {
            val parsed = JsonCodec.decodeAny(Files.readAllBytes(path).toString(Charsets.UTF_8))
            if (rel == "daily_legends.json" || rel == "data/parent_skills.json") {
                val list = JsonCodec.asList(parsed)
                require(!list.isNullOrEmpty()) { "Invalid list payload for $rel" }
                if (rel == "daily_legends.json") {
                    require(list.any { JsonCodec.asMap(it)?.get("id") != null }) {
                        "Candidate daily legends has no valid rows"
                    }
                }
            } else {
                val map = JsonCodec.asMap(parsed)
                require(!map.isNullOrEmpty()) { "Invalid dict payload for $rel" }
                parsedMaps[rel] = map
            }
        }
        val candidateCatalog = Catalog(OverlayAssetSource(bundledAssets, stagedFiles))
        if ("skill_catalog.json" in stagedFiles || "skill_evo.json" in stagedFiles) {
            val meta = candidateCatalog.skillShop?.skillMetaMap()
            require(!meta.isNullOrEmpty()) { "Candidate SkillShop has zero skills" }
        }
        if ("skill_evo.json" in stagedFiles) {
            val evo = candidateCatalog.skillEvoTable
            require(
                evo != null &&
                    !JsonCodec.asMap(evo["desc"]).isNullOrEmpty() &&
                    !JsonCodec.asMap(evo["cond_to_desc"]).isNullOrEmpty()
            ) { "Candidate skill_evo incomplete" }
        }
        if ("data/chara_names.json" in stagedFiles) {
            require(candidateCatalog.charaNames.isNotEmpty()) { "Candidate chara names empty" }
        }
        if ("daily_legends.json" in stagedFiles) {
            require(candidateCatalog.dailyLegends.isNotEmpty()) { "Candidate daily legends empty" }
        }
        if ("data/parent_races.json" in stagedFiles) {
            require(
                candidateCatalog.validParentTurnPrograms().isNotEmpty() &&
                    !JsonCodec.asMap(candidateCatalog.parentRaw["chara_routes"]).isNullOrEmpty() &&
                    !JsonCodec.asList(candidateCatalog.parentRaw["filter_rows"]).isNullOrEmpty()
            ) { "Candidate parent_races incomplete" }
        }
        if ("data/lineage.json" in stagedFiles) {
            require(candidateCatalog.hasLineageTables) { "Candidate lineage tables empty" }
        }
        if ("data/parent_events.json" in stagedFiles) {
            require(!JsonCodec.asMap(parsedMaps["data/parent_events.json"]?.get("events")).isNullOrEmpty()) {
                "Candidate parent_events missing events"
            }
        }
        if ("data/cm_courses.json" in stagedFiles) {
            val cm = parsedMaps["data/cm_courses.json"]
            require(
                !JsonCodec.asList(cm?.get("presets")).isNullOrEmpty() ||
                    !JsonCodec.asList(cm?.get("courses")).isNullOrEmpty()
            ) { "Candidate cm_courses empty" }
        }
        return candidateCatalog
    }

    fun checkAndStage(force: Boolean = false): Boolean {
        val now = System.currentTimeMillis() / 1000.0
        val currentAtStart = activeRef.get()
        val prevState = loadCheckState()
        val savedEtag = JsonCodec.asString(prevState["etag"], "").trim()
        val savedApplied = JsonCodec.asString(prevState["applied_catalog_version"], "").trim()
        val savedApiUrl = JsonCodec.asString(prevState["api_url"], "").trim()
        val errCount = JsonCodec.asInt(prevState["error_count"], 0).coerceAtLeast(0)
        var resolvedApiUrl = savedApiUrl

        return try {
            if (closed.get()) return false
            val apiUrl = resolveApiUrl()
            resolvedApiUrl = apiUrl
            val manifestUrl = "$apiUrl/v1/catalog/manifest"
            val prevEtag = if (
                force ||
                savedEtag.isEmpty() ||
                savedApplied != currentAtStart.catalogVersion ||
                savedApiUrl != apiUrl
            ) "" else savedEtag

            val resp = httpGet(manifestUrl, MAX_MANIFEST_BYTES, etag = prevEtag)
            if (resp.code == 304) {
                if (prevEtag.isEmpty()) {
                    throw IllegalStateException("Unexpected HTTP 304 without ETag")
                }
                saveCheckState(
                    linkedMapOf(
                        "last_check_at" to now,
                        "next_check_at" to now + CHECK_TTL_SECONDS + Random.nextInt(0, CHECK_JITTER_SECONDS + 1),
                        "etag" to resp.etag.ifEmpty { prevEtag },
                        "applied_catalog_version" to currentAtStart.catalogVersion,
                        "api_url" to apiUrl,
                        "error_count" to 0,
                    )
                )
                return false
            }

            val manifest = JsonCodec.decodeMap(resp.body.toString(Charsets.UTF_8))
            if (JsonCodec.asInt(manifest["schema_version"], 0) != CATALOG_SCHEMA_VERSION) {
                throw IllegalArgumentException("Unsupported catalog manifest schema")
            }
            val remoteRv = JsonCodec.asInt(manifest["res_ver"], 0)
            val remoteRev = JsonCodec.asInt(manifest["catalog_rev"], 0)
            val remoteVer = JsonCodec.asString(manifest["catalog_version"], "").trim()
            val remoteFp = JsonCodec.asString(manifest["manifest_sha256"], "").trim()
            val remoteFiles = JsonCodec.asMap(manifest["files"])
            if (remoteRv <= 0 || remoteRev <= 0 || remoteVer.isEmpty() || remoteFiles.isNullOrEmpty()) {
                throw IllegalArgumentException("Incomplete catalog manifest")
            }

            val current = activeRef.get()
            val respEtag = resp.etag.ifEmpty { "\"$remoteVer\"" }
            if (!isNewerVersion(remoteRv, remoteRev, current.resVer, current.catalogRev)) {
                saveCheckState(
                    linkedMapOf(
                        "last_check_at" to now,
                        "next_check_at" to now + CHECK_TTL_SECONDS + Random.nextInt(0, CHECK_JITTER_SECONDS + 1),
                        "etag" to respEtag,
                        "applied_catalog_version" to current.catalogVersion,
                        "api_url" to apiUrl,
                        "error_count" to 0,
                    )
                )
                return false
            }

            val alreadyPending = synchronized(lock) {
                val existing = pending
                if (
                    existing != null &&
                    existing.apiUrl == apiUrl &&
                    !isNewerVersion(remoteRv, remoteRev, existing.state.resVer, existing.state.catalogRev)
                ) {
                    pending = existing.copy(stagedAtSec = now, etag = respEtag)
                    true
                } else {
                    false
                }
            }
            if (alreadyPending) {
                promotePendingIfIdle()
                return false
            }

            if (remoteVer.contains("..") || remoteVer.contains('/') || remoteVer.contains('\\')) {
                throw IllegalArgumentException("Invalid remote catalog_version")
            }
            val baseName = SAFE_DIR_REPLACE_RE.replace(remoteVer, "_").trim('.', '_', '-').ifEmpty { "rel" }.take(79)
            val safeDirName = "${baseName}_${PrivateFiles.randomHex(8)}"
            if (!REL_DIR_RE.matches(safeDirName)) {
                throw IllegalArgumentException("Invalid release directory name")
            }

            PrivateFiles.ensurePrivateDir(releasesDir)
            val stageDir = Files.createTempDirectory(releasesDir, ".stage_").toAbsolutePath().normalize()
            val stagedFiles = LinkedHashMap<String, Path>()
            val verifiedMeta = LinkedHashMap<String, LinkedHashMap<String, Any>>()
            var finalDir: Path? = null
            val candidateCatalog: Catalog
            try {
                for ((rawRel, rawMeta) in remoteFiles) {
                    val clean = normalizeRelPath(rawRel)
                    if (clean !in CATALOG_ALLOWLIST) continue
                    val meta = JsonCodec.asMap(rawMeta) ?: throw IllegalArgumentException("Bad file entry for $clean")
                    val sha = JsonCodec.asString(meta["sha256"], "").trim().lowercase()
                    val size = JsonCodec.asLong(meta["size"], 0L)
                    if (!SHA256_RE.matches(sha) || size <= 0L || size > MAX_BLOB_BYTES) {
                        throw IllegalArgumentException("Invalid hash or size for $clean")
                    }
                    val expectedDigest = hexToBytes(sha)

                    var blobBytes: ByteArray? = null
                    val existingLocal = current.files[clean]
                    if (existingLocal != null && !Files.isSymbolicLink(existingLocal) && Files.isRegularFile(existingLocal)) {
                        val cand = runCatching { Files.readAllBytes(existingLocal) }.getOrNull()
                        if (cand != null && cand.size.toLong() == size && MessageDigest.isEqual(sha256Bytes(cand), expectedDigest)) {
                            blobBytes = cand
                        }
                    }

                    if (blobBytes == null) {
                        val bResp = httpGet("$apiUrl/v1/catalog/blobs/$sha", MAX_BLOB_BYTES)
                        if (bResp.body.size.toLong() != size) {
                            throw IllegalStateException("Blob size mismatch for $clean")
                        }
                        if (!MessageDigest.isEqual(sha256Bytes(bResp.body), expectedDigest)) {
                            throw IllegalArgumentException("SHA-256 mismatch for $clean")
                        }
                        blobBytes = bResp.body
                    }

                    val destFile = stageDir.resolve(clean).toAbsolutePath().normalize()
                    if (!destFile.startsWith(stageDir)) {
                        throw IllegalArgumentException("Path traversal for $clean")
                    }
                    PrivateFiles.atomicWriteBytes(destFile, blobBytes)
                    stagedFiles[clean] = destFile
                    verifiedMeta[clean] = linkedMapOf("sha256" to sha, "size" to size)
                }

                if (stagedFiles.isEmpty()) {
                    throw IllegalArgumentException("No allowlisted files in manifest")
                }

                candidateCatalog = validateCandidateFiles(stagedFiles)

                val targetDir = releasesDir.resolve(safeDirName).toAbsolutePath().normalize()
                if (targetDir.parent != releasesDir || Files.exists(targetDir, LinkOption.NOFOLLOW_LINKS)) {
                    throw IllegalArgumentException("Invalid or colliding release directory")
                }
                try {
                    Files.move(stageDir, targetDir, StandardCopyOption.ATOMIC_MOVE)
                } catch (_: Exception) {
                    Files.move(stageDir, targetDir)
                }
                finalDir = targetDir
            } catch (t: Throwable) {
                deleteRecursively(stageDir)
                throw t
            }

            val resolvedFinalDir = finalDir!!
            val finalFiles = LinkedHashMap<String, Path>()
            for (clean in stagedFiles.keys) {
                finalFiles[clean] = resolvedFinalDir.resolve(clean).toAbsolutePath().normalize()
            }

            val nextState = ActiveCatalogState(
                resVer = remoteRv,
                catalogRev = remoteRev,
                catalogVersion = remoteVer,
                manifestSha256 = remoteFp,
                releaseDir = resolvedFinalDir,
                files = finalFiles,
                catalog = candidateCatalog,
                source = "ota",
            )
            val activeRecord = linkedMapOf<String, Any?>(
                "schema_version" to CATALOG_SCHEMA_VERSION,
                "res_ver" to remoteRv,
                "catalog_rev" to remoteRev,
                "catalog_version" to remoteVer,
                "manifest_sha256" to remoteFp,
                "release_dir" to resolvedFinalDir.fileName.toString(),
                "files" to verifiedMeta,
            )
            var oldPendingDir: Path? = null
            var discardNew = false
            synchronized(lock) {
                if (closed.get()) {
                    discardNew = true
                } else {
                    val prevDir = pending?.state?.releaseDir
                    if (prevDir != null && prevDir != resolvedFinalDir && prevDir != activeRef.get().releaseDir) {
                        oldPendingDir = prevDir
                    }
                    pending = PendingCatalogRelease(nextState, activeRecord, respEtag, apiUrl, now)
                }
            }
            if (discardNew) {
                deleteRecursively(resolvedFinalDir)
                return false
            }
            oldPendingDir?.let { deleteRecursively(it) }
            promotePendingIfIdle()
            true
        } catch (_: Exception) {
            if (!closed.get()) {
                val sameUrl = resolvedApiUrl == savedApiUrl
                val baseErr = if (sameUrl) errCount else 0
                val nextErr = min(baseErr + 1, 6)
                val backoff = min(ERROR_BACKOFF_MAX, ERROR_BACKOFF_BASE * (1 shl (nextErr - 1)))
                saveCheckState(
                    linkedMapOf(
                        "last_check_at" to now,
                        "next_check_at" to now + backoff,
                        "etag" to if (sameUrl) savedEtag else "",
                        "applied_catalog_version" to if (sameUrl) savedApplied else "",
                        "api_url" to resolvedApiUrl,
                        "error_count" to nextErr,
                    )
                )
            }
            false
        }
    }

    override fun close() {
        closed.set(true)
        activeCall.getAndSet(null)?.cancel()
        var pendingDir: Path? = null
        synchronized(lock) {
            val pDir = pending?.state?.releaseDir
            if (pDir != null && pDir != activeRef.get().releaseDir) {
                pendingDir = pDir
            }
            pending = null
        }
        executor.shutdownNow()
        pendingDir?.let { deleteRecursively(it) }
    }

    companion object {
        const val CATALOG_SCHEMA_VERSION = 1
        private const val DEFAULT_API_URL = "https://mayano.top/sweepy"
        private const val CHECK_TTL_SECONDS = 6 * 3600
        private const val CHECK_JITTER_SECONDS = 900
        private const val ERROR_BACKOFF_BASE = 900
        private const val ERROR_BACKOFF_MAX = 6 * 3600
        private const val MAX_MANIFEST_BYTES = 256 * 1024
        private const val MAX_BLOB_BYTES = 4 * 1024 * 1024

        val CATALOG_ALLOWLIST: Set<String> = setOf(
            "skill_catalog.json",
            "skill_evo.json",
            "daily_legends.json",
            "data/chara_names.json",
            "data/cm_courses.json",
            "data/lineage.json",
            "data/parent_races.json",
            "data/parent_skills.json",
            "data/parent_events.json",
        )

        val WEB_OVERLAY_ALLOWLIST: Set<String> = setOf(
            "data/lineage.json",
            "data/parent_races.json",
            "data/parent_skills.json",
            "data/parent_events.json",
        )

        private val SHA256_RE = Regex("^[0-9a-f]{64}$")
        private val REL_DIR_RE = Regex("^[0-9A-Za-z](?:[0-9A-Za-z._-]{0,94}[0-9A-Za-z_-])?$")
        private val SAFE_DIR_REPLACE_RE = Regex("[^0-9A-Za-z._-]")

        fun normalizeRelPath(relPath: String): String {
            val clean = relPath.trim().trimStart('/')
            if (clean.isEmpty() || clean.contains('\\') || clean.contains('\u0000')) return ""
            val parts = clean.split('/')
            if (parts.any { it.isEmpty() || it == "." || it == ".." }) return ""
            return parts.joinToString("/")
        }

        private fun isNewerVersion(resVer: Int, catalogRev: Int, baseResVer: Int, baseCatalogRev: Int): Boolean =
            resVer > baseResVer || (resVer == baseResVer && catalogRev > baseCatalogRev)

        private fun isUpdateCheckDisabled(): Boolean =
            (System.getenv("SWEEPY_NO_UPDATE_CHECK") ?: "").trim().lowercase() in setOf("1", "true", "yes")

        private fun loadBundledBaseline(assets: AssetSource): CatalogBaseline {
            val parsed = runCatching {
                assets.readText("catalog_baseline.json")?.let(JsonCodec::decodeMap)
            }.getOrNull()
            if (parsed != null && JsonCodec.asInt(parsed["schema_version"], 0) == CATALOG_SCHEMA_VERSION) {
                return CatalogBaseline(
                    schemaVersion = CATALOG_SCHEMA_VERSION,
                    resVer = JsonCodec.asInt(parsed["res_ver"], 0),
                    catalogRev = JsonCodec.asInt(parsed["catalog_rev"], 0),
                    catalogVersion = JsonCodec.asString(parsed["catalog_version"], "bundled").ifBlank { "bundled" },
                    manifestSha256 = JsonCodec.asString(parsed["manifest_sha256"], ""),
                )
            }
            return CatalogBaseline(CATALOG_SCHEMA_VERSION, 0, 0, "bundled", "")
        }

        private fun sha256Bytes(data: ByteArray): ByteArray =
            MessageDigest.getInstance("SHA-256").digest(data)

        private fun hexToBytes(hex: String): ByteArray {
            val out = ByteArray(hex.length / 2)
            for (i in out.indices) {
                val hi = Character.digit(hex[i * 2], 16)
                val lo = Character.digit(hex[i * 2 + 1], 16)
                out[i] = ((hi shl 4) or lo).toByte()
            }
            return out
        }

        private fun readBounded(stream: InputStream, maxBytes: Int): ByteArray {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16384)
            var total = 0
            while (true) {
                val n = stream.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBytes) {
                    throw IllegalStateException("Catalog response exceeded size cap")
                }
                out.write(buf, 0, n)
            }
            return out.toByteArray()
        }

        private fun deleteRecursively(root: Path) {
            if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) return
            if (Files.isSymbolicLink(root) || !Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS)) {
                runCatching { Files.deleteIfExists(root) }
                return
            }
            runCatching {
                Files.newDirectoryStream(root).use { stream ->
                    for (child in stream) {
                        deleteRecursively(child)
                    }
                }
            }
            runCatching { Files.deleteIfExists(root) }
        }
    }
}

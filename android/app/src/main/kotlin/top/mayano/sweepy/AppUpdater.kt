package top.mayano.sweepy

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import top.mayano.sweepy.core.AppBuildInfo
import top.mayano.sweepy.core.JsonCodec
import top.mayano.sweepy.core.LatestReleaseRedirectResult
import top.mayano.sweepy.core.PrivateFiles
import top.mayano.sweepy.core.ReleaseVersion
import top.mayano.sweepy.core.SweepyEngine
import top.mayano.sweepy.core.UpdateActionResponse
import top.mayano.sweepy.core.UpdateBlockStatus
import top.mayano.sweepy.core.UpdateConstants
import top.mayano.sweepy.core.UpdateService
import top.mayano.sweepy.core.buildCanonicalUpdateSnapshot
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
import java.lang.ref.WeakReference
import java.net.URI
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.PosixFilePermissions
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.random.Random

fun readAppBuildInfo(context: Context): AppBuildInfo {
    val pm = context.packageManager
    val pkgInfo = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, 0)
        }
    }.getOrNull()
    val rawName = pkgInfo?.versionName?.trim()?.takeIf { it.isNotEmpty() } ?: "7.2"
    val code = pkgInfo?.let { PackageInfoCompat.getLongVersionCode(it) } ?: 70200L
    val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    return AppBuildInfo(
        versionName = rawName,
        versionCode = code,
        isDebuggable = debuggable,
        platform = "android",
    )
}

class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent == null || intent.action != ACTION_INSTALL_STATUS) return
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        if (sessionId >= 0) {
            SweepyApplication.protectInstallSession(context, sessionId)
        }
        val ready = SweepyApplication.runtimeIfReady(context)
        if (ready != null) {
            try {
                ready.updater.onInstallStatusReceived(context, intent, fromColdStart = false)
            } finally {
                if (sessionId >= 0) SweepyApplication.unprotectInstallSession(context, sessionId)
            }
            return
        }
        val copyIntent = Intent(intent)
        val pendingResult = goAsync()
        val finished = AtomicBoolean(false)
        val fallbackHandler = Handler(Looper.getMainLooper())
        val finishOnce = {
            if (finished.compareAndSet(false, true)) {
                if (sessionId >= 0) SweepyApplication.unprotectInstallSession(context, sessionId)
                runCatching { pendingResult.finish() }
            }
        }
        val timeoutTask = Runnable { finishOnce() }
        fallbackHandler.postDelayed(timeoutTask, 8000L)
        SweepyApplication.withRuntime(context) { rt ->
            try {
                rt.updater.onInstallStatusReceived(context, copyIntent, fromColdStart = true)
            } finally {
                fallbackHandler.removeCallbacks(timeoutTask)
                finishOnce()
            }
        }
    }

    companion object {
        const val ACTION_INSTALL_STATUS = "top.mayano.sweepy.action.UPDATE_INSTALL_STATUS"
    }
}

class AndroidAppUpdater(
    context: Context,
    private val runtimeDir: Path,
    baseHttp: OkHttpClient,
    private val ioExecutor: ExecutorService,
    override val buildInfo: AppBuildInfo = readAppBuildInfo(context),
) : UpdateService {
    private val appContext: Context = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val cacheFile: Path = runtimeDir.resolve("update_cache.json")
    private val updatesDir: File = File(appContext.cacheDir, "updates")
    private val partFile: File = File(updatesDir, "pending.apk.part")
    private val verifiedFile: File = File(updatesDir, "pending.apk")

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

    private val updateStateLock = Any()
    private val checkIdleLock = ReentrantLock()
    private val checkIdleCond = checkIdleLock.newCondition()
    private val updaterExecutor: ExecutorService = Executors.newSingleThreadExecutor { task ->
        Thread(task, "sweepy-updater").apply { isDaemon = true }
    }

    @Volatile private var boundEngine: SweepyEngine? = null
    @Volatile private var currentState: String = "idle"
    @Volatile private var closed: Boolean = false
    @Volatile private var cancelRequested: Boolean = false
    @Volatile private var activeCall: Call? = null
    @Volatile private var startupCheckScheduled: Boolean = false

    private var currentStage: String = ""
    private var currentStageLabel: String = ""
    private var seq: Int = 0
    private var userInitiated: Boolean = false
    private var latestMeta: CachedReleaseMeta? = null
    private var dismissedTarget: String = ""
    private var checkedAtSec: Long? = null
    private var nextCheckAtSec: Long? = null
    private var failStreak: Int = 0
    private var rateLimitedUntilSec: Long = 0L
    private var lastManualCheckMonoMs: Long = 0L
    private var bytesDownloaded: Long = 0L
    private var bytesTotal: Long = 0L
    private var progressPercent: Int? = null
    private var errorCode: String? = null
    private var errorDetail: String = ""
    private var retryable: Boolean = false
    private var notice: String = ""
    private var signatureMismatchLocked: Boolean = false
    private var checkInFlight: Boolean = false
    private var pendingResumeInFlight: Boolean = false
    private var lastVerifiedVersionCode: Long = 0L
    private var activeSessionId: Int = -1
    private var confirmLaunchedAtMs: Long = 0L
    private var baselineSessionProgress: Float = 0f
    private var installProgressObserved: Boolean = false
    private var sessionFinishedObserved: Boolean = false
    private var registeredSessionCallback: PackageInstaller.SessionCallback? = null
    private var pendingWatchdogTask: Runnable? = null
    private var pendingFinishFallbackTask: Runnable? = null
    private val abandonedSessionIds = HashSet<Int>()
    private var pendingConfirmIntent: Intent? = null
    private var foregroundActivityRef: WeakReference<Activity>? = null

    private data class VerifiedApkResult(
        val sha256: ByteArray,
        val versionCode: Long,
    )

    private data class CachedReleaseMeta(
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

    private data class PendingUpdateMarker(
        val awaitingPermission: Boolean,
        val tag: String,
        val versionCode: Long,
        val apkPath: String,
        val sha256: String,
        val createdAtMs: Long,
    )

    private class UpdateStageException(
        val code: String,
        val userDetail: String,
        val canRetry: Boolean = true,
        val releasesFallback: Boolean = false,
    ) : RuntimeException(userDetail)

    private class DownloadCanceledException : RuntimeException("canceled")

    init {
        loadCacheFromDisk()
    }

    fun bindEngine(engine: SweepyEngine) {
        boundEngine = engine
    }

    override fun isApplyActive(): Boolean = currentState in UpdateConstants.APPLY_ACTIVE_STATES

    override fun isInstallCritical(): Boolean = currentState in UpdateConstants.INSTALL_CRITICAL_STATES

    override fun isRestarting(): Boolean = currentState == "restarting"

    override fun verifiedLatestReleaseTag(): String? = synchronized(updateStateLock) {
        latestMeta?.tag?.takeIf { UpdateConstants.SAFE_TAG_RE.matches(it) }
    }

    fun scheduleStartupCheck(bootId: String) {
        if (closed || isUpdateCheckDisabledByEnv()) return
        if (startupCheckScheduled) return
        startupCheckScheduled = true
        mainHandler.postDelayed({
            if (closed) return@postDelayed
            triggerBackgroundCheckIfDue(bootId)
        }, STARTUP_CHECK_DELAY_MS)
    }

    fun cleanupStartupStorage(protectedSessionIds: Set<Int> = emptySet()) {
        val pending = readPendingMarker()
        val persistedSession = readPersistedInstallSession()
        val nowMs = System.currentTimeMillis()
        val pendingValid = pending != null &&
            pending.awaitingPermission &&
            (nowMs - pending.createdAtMs) in 0L..PENDING_UPDATE_TTL_MS &&
            (pending.versionCode > buildInfo.versionCode ||
                (pending.tag.isNotEmpty() && ReleaseVersion.isNewer(pending.tag, buildInfo.normalizedVersion)))
        if (pending != null && !pendingValid) {
            clearPendingMarker()
        }
        val persistedSessionValid = persistedSession != null &&
            (nowMs - persistedSession.second) in 0L..ACTIVE_SESSION_RECOVERY_TTL_MS
        if (persistedSession != null && !persistedSessionValid) {
            clearPersistedInstallSession()
        }
        val keepSessions = HashSet<Int>(protectedSessionIds)
        if (persistedSessionValid) {
            keepSessions.add(persistedSession.first)
        }
        val keepPaths = HashSet<String>()
        if (pendingValid && pending.apkPath.isNotEmpty()) {
            runCatching { File(pending.apkPath).canonicalPath }.getOrNull()?.let { keepPaths.add(it) }
        }
        if (keepSessions.isNotEmpty() && verifiedFile.isFile) {
            runCatching { verifiedFile.canonicalPath }.getOrNull()?.let { keepPaths.add(it) }
        }
        if (updatesDir.isDirectory) {
            updatesDir.listFiles()?.forEach { file ->
                val canon = runCatching { file.canonicalPath }.getOrNull()
                if (canon == null || canon !in keepPaths) {
                    runCatching { file.delete() }
                }
            }
        }
        abandonStaleSessions(excludeSessionIds = keepSessions)
    }

    fun markPendingPermissionGrant() {
        val (meta, verCode) = synchronized(updateStateLock) {
            if (currentState == "available") {
                currentStage = "awaiting_permission"
                currentStageLabel = "Allow installs from Sweepy in Settings"
                seq += 1
            }
            latestMeta to lastVerifiedVersionCode
        }
        val tag = meta?.tag ?: ""
        val existingVerifiedPath = if (verifiedFile.isFile) verifiedFile.absolutePath else ""
        if (tag.isEmpty() && verCode <= buildInfo.versionCode) return
        writePendingMarkerAsync(
            PendingUpdateMarker(
                awaitingPermission = true,
                tag = tag,
                versionCode = if (existingVerifiedPath.isNotEmpty()) verCode else 0L,
                apkPath = existingVerifiedPath,
                sha256 = meta?.apkSha256.orEmpty(),
                createdAtMs = System.currentTimeMillis(),
            )
        )
    }

    fun rollbackPendingPermissionGrant() {
        clearPendingMarkerAsync()
        synchronized(updateStateLock) {
            if (currentStage == "awaiting_permission") {
                currentStage = ""
                currentStageLabel = ""
                seq += 1
            }
        }
    }

    fun onConfirmActivityReturned() {
        val sessionToWatch = synchronized(updateStateLock) {
            if (
                currentState == "installing" &&
                currentStage == "awaiting_user_action" &&
                activeSessionId >= 0 &&
                !installProgressObserved &&
                !sessionFinishedObserved
            ) {
                activeSessionId
            } else {
                -1
            }
        }
        if (sessionToWatch >= 0) {
            armSilentCancelWatchdog(sessionToWatch)
        }
    }

    fun onActivityResumed(activity: Activity) {
        var confirmToLaunch: Intent? = null
        var confirmSessionId = -1
        var checkWatchdogSessionId = -1
        synchronized(updateStateLock) {
            foregroundActivityRef = WeakReference(activity)
            if (pendingConfirmIntent != null && currentState == "installing" && activeSessionId >= 0) {
                confirmToLaunch = pendingConfirmIntent
                confirmSessionId = activeSessionId
                pendingConfirmIntent = null
            } else if (
                currentState == "installing" &&
                currentStage == "awaiting_user_action" &&
                activeSessionId >= 0 &&
                confirmLaunchedAtMs > 0L &&
                !installProgressObserved &&
                !sessionFinishedObserved
            ) {
                checkWatchdogSessionId = activeSessionId
            }
        }
        cancelUpdateNotification()

        val launchIntent = confirmToLaunch
        if (launchIntent != null && confirmSessionId >= 0) {
            val baseline = runCatching {
                appContext.packageManager.packageInstaller.getSessionInfo(confirmSessionId)?.progress ?: 0f
            }.getOrDefault(0f)
            synchronized(updateStateLock) {
                if (currentState == "installing" && activeSessionId == confirmSessionId) {
                    baselineSessionProgress = maxOf(baselineSessionProgress, baseline)
                    installProgressObserved = false
                    sessionFinishedObserved = false
                    currentStage = "awaiting_user_action"
                    currentStageLabel = "Confirm update in Android dialog"
                    confirmLaunchedAtMs = SystemClock.uptimeMillis()
                    seq += 1
                }
            }
            val launched = when (activity) {
                is MainActivity -> activity.launchUpdateConfirmIntent(launchIntent)
                else -> runCatching {
                    activity.startActivity(launchIntent)
                    true
                }.getOrDefault(false)
            }
            if (!launched) {
                synchronized(updateStateLock) {
                    if (currentState == "installing" && activeSessionId == confirmSessionId) {
                        pendingConfirmIntent = launchIntent
                        confirmLaunchedAtMs = 0L
                        currentStage = "awaiting_foreground"
                        currentStageLabel = "Return to Sweepy to confirm update"
                        seq += 1
                    }
                }
            }
            return
        }

        if (checkWatchdogSessionId >= 0) {
            armSilentCancelWatchdog(checkWatchdogSessionId)
        }

        val pending = readPendingMarker()
        if (pending != null && pending.awaitingPermission) {
            val ageMs = System.currentTimeMillis() - pending.createdAtMs
            val fresh = ageMs in 0L..PENDING_UPDATE_TTL_MS
            val stillNewer = pending.versionCode > buildInfo.versionCode ||
                (pending.tag.isNotEmpty() && ReleaseVersion.isNewer(pending.tag, buildInfo.normalizedVersion)) ||
                (pending.tag.isEmpty() && pending.versionCode == 0L)
            if (!fresh || !stillNewer) {
                updaterExecutor.execute { clearPendingMarker() }
            } else if (!canInstallPackages()) {
                updaterExecutor.execute { clearPendingMarker() }
                synchronized(updateStateLock) {
                    if (currentState == "available") {
                        currentStage = "awaiting_permission"
                        currentStageLabel = "Allow installs from Sweepy in Settings"
                        notice = "Allow 'Install unknown apps' to finish updating."
                        seq += 1
                    }
                }
            } else {
                var warmMeta: CachedReleaseMeta? = null
                val shouldProceed = synchronized(updateStateLock) {
                    if (pendingResumeInFlight || currentState in UpdateConstants.APPLY_ACTIVE_STATES) {
                        false
                    } else {
                        pendingResumeInFlight = true
                        val cur = latestMeta
                        if (
                            cur != null &&
                            (pending.tag.isEmpty() || cur.tag == pending.tag) &&
                            currentState in setOf("available", "error") &&
                            !buildInfo.isDebuggable &&
                            !signatureMismatchLocked &&
                            !cur.rateLimitedMeta &&
                            cur.apkUrl.isNotEmpty()
                        ) {
                            warmMeta = cur
                        }
                        true
                    }
                }
                if (!shouldProceed) return
                val engine = boundEngine
                val immediateTarget = warmMeta
                if (engine != null && engine.isLoggedIn() && immediateTarget != null) {
                    val res = engine.applyUpdate(expectedTarget = immediateTarget.tag)
                    if (res.status == 202) {
                        synchronized(updateStateLock) { pendingResumeInFlight = false }
                        updaterExecutor.execute { clearPendingMarker() }
                    } else if (res.status == 409 && res.payload["error"] == "auth_in_progress") {
                        synchronized(updateStateLock) {
                            if (currentState !in UpdateConstants.APPLY_ACTIVE_STATES && currentState != "checking") {
                                currentState = "checking"
                                currentStage = ""
                                currentStageLabel = "Resuming update"
                                userInitiated = true
                                seq += 1
                            }
                        }
                        ioExecutor.execute { resumeAfterPermissionGranted(pending) }
                    } else {
                        synchronized(updateStateLock) { pendingResumeInFlight = false }
                        if (res.payload["error"] != "permission_required") {
                            updaterExecutor.execute { clearPendingMarker() }
                        }
                    }
                } else {
                    synchronized(updateStateLock) {
                        if (currentState !in UpdateConstants.APPLY_ACTIVE_STATES && currentState != "checking") {
                            currentState = "checking"
                            currentStage = ""
                            currentStageLabel = "Resuming update"
                            userInitiated = true
                            seq += 1
                        }
                    }
                    ioExecutor.execute { resumeAfterPermissionGranted(pending) }
                }
            }
        }
    }

    fun onActivityPaused(activity: Activity) {
        synchronized(updateStateLock) {
            if (foregroundActivityRef?.get() === activity) {
                foregroundActivityRef = null
            }
        }
    }

    override fun snapshot(
        bootId: String,
        liveBlocker: UpdateBlockStatus?,
        triggerBackgroundCheck: Boolean,
    ): LinkedHashMap<String, Any?> {
        if (triggerBackgroundCheck && !isUpdateCheckDisabledByEnv()) {
            triggerBackgroundCheckIfDue(bootId)
        }
        val canInstallPerm = canInstallPackages()
        return synchronized(updateStateLock) {
            snapshotLocked(bootId, liveBlocker, canInstallPerm)
        }
    }

    override fun check(
        bootId: String,
        force: Boolean,
        userInitiated: Boolean,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse {
        val nowMono = SystemClock.elapsedRealtime()
        val nowSec = nowEpochSec()
        val canInstallPerm = canInstallPackages()
        val shouldSpawn = synchronized(updateStateLock) {
            if (pendingResumeInFlight || currentState == "checking" || currentState in UpdateConstants.APPLY_ACTIVE_STATES) {
                return UpdateActionResponse(200, linkedMapOf("ok" to true, "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm)))
            }
            if (force && userInitiated && currentState != "error" && lastManualCheckMonoMs > 0L) {
                val elapsedMs = nowMono - lastManualCheckMonoMs
                if (elapsedMs in 0L until MANUAL_COOLDOWN_MS) {
                    return UpdateActionResponse(200, linkedMapOf("ok" to true, "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm)))
                }
            }
            if (!force && nextCheckAtSec != null && nowSec < nextCheckAtSec!! && currentState != "idle") {
                return UpdateActionResponse(200, linkedMapOf("ok" to true, "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm)))
            }
            if (checkInFlight) {
                return UpdateActionResponse(200, linkedMapOf("ok" to true, "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm)))
            }
            checkInFlight = true
            if (force && userInitiated) {
                lastManualCheckMonoMs = nowMono
            }
            currentState = "checking"
            currentStage = ""
            currentStageLabel = "Checking for updates"
            this.userInitiated = userInitiated
            errorCode = null
            errorDetail = ""
            retryable = false
            notice = ""
            seq += 1
            true
        }
        if (shouldSpawn) {
            updaterExecutor.execute {
                runCheckWorker(force = force, userInitiated = userInitiated)
            }
        }
        val snap = synchronized(updateStateLock) { snapshotLocked(bootId, liveBlocker, canInstallPerm) }
        return UpdateActionResponse(202, linkedMapOf("ok" to true, "update" to snap))
    }

    override fun apply(
        bootId: String,
        expectedTarget: String?,
        acquireApplyGate: () -> UpdateBlockStatus?,
        recheckApplyGate: () -> UpdateBlockStatus?,
    ): UpdateActionResponse {
        val blocker = acquireApplyGate()
        val canInstall = canInstallPackages()
        if (blocker != null && blocker.reason != null) {
            val snap = synchronized(updateStateLock) { snapshotLocked(bootId, blocker, canInstall) }
            return UpdateActionResponse(
                409,
                linkedMapOf("ok" to false, "error" to blocker.reason, "detail" to blocker.detail, "update" to snap),
            )
        }

        val availBytes = availableCacheBytes()

        var targetToRun: CachedReleaseMeta? = null
        var pendingMarkerToWrite: PendingUpdateMarker? = null
        var delegateToRetryCheck = false
        val earlyResponse: UpdateActionResponse? = synchronized(updateStateLock) {
            if (currentState in UpdateConstants.APPLY_ACTIVE_STATES) {
                return@synchronized UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "update_in_progress",
                        "detail" to "An update is already in progress.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            val meta = latestMeta
            if (meta == null && currentState == "error" && retryable && expectedTarget.isNullOrBlank()) {
                delegateToRetryCheck = true
                return@synchronized null
            }
            if (meta == null || currentState !in setOf("available", "error")) {
                return@synchronized UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "no_update_available",
                        "detail" to "No update is ready to install. Check for updates first.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            if (!expectedTarget.isNullOrBlank() && expectedTarget != meta.tag) {
                return@synchronized UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "target_changed",
                        "detail" to "A newer update target is available. Refresh before installing.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            if (buildInfo.isDebuggable) {
                return@synchronized UpdateActionResponse(
                    400,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "debug_build",
                        "detail" to "Debug builds cannot auto-update. Open GitHub Releases instead.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            if (signatureMismatchLocked || meta.rateLimitedMeta || meta.apkUrl.isEmpty()) {
                return@synchronized UpdateActionResponse(
                    400,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "releases_only",
                        "detail" to "Automatic install is unavailable for this release. Open GitHub Releases instead.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            if (!canInstall) {
                currentState = "available"
                currentStage = "awaiting_permission"
                currentStageLabel = "Allow installs from Sweepy in Settings"
                userInitiated = true
                notice = ""
                seq += 1
                val existingPath = if (verifiedFile.isFile) verifiedFile.absolutePath else ""
                pendingMarkerToWrite = PendingUpdateMarker(
                    awaitingPermission = true,
                    tag = meta.tag,
                    versionCode = if (existingPath.isNotEmpty()) lastVerifiedVersionCode else 0L,
                    apkPath = existingPath,
                    sha256 = meta.apkSha256.orEmpty(),
                    createdAtMs = System.currentTimeMillis(),
                )
                return@synchronized UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "permission_required",
                        "detail" to "Allow Sweepy to install app updates in Android Settings.",
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            val requiredBytes = maxOf(
                meta.apkSize * 2L + UpdateConstants.FREE_SPACE_OVERHEAD_BYTES,
                UpdateConstants.MIN_FREE_SPACE_BYTES,
            )
            if (availBytes < requiredBytes) {
                return@synchronized UpdateActionResponse(
                    507,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "insufficient_storage",
                        "detail" to formatRequiredMbMessage(requiredBytes),
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            currentState = "downloading"
            currentStage = ""
            currentStageLabel = "Downloading update"
            userInitiated = true
            cancelRequested = false
            bytesDownloaded = 0L
            bytesTotal = meta.apkSize
            progressPercent = if (meta.apkSize > 0L) 0 else null
            errorCode = null
            errorDetail = ""
            retryable = false
            notice = ""
            seq += 1
            targetToRun = meta
            null
        }
        if (delegateToRetryCheck) {
            return check(bootId = bootId, force = true, userInitiated = true, liveBlocker = null)
        }
        pendingMarkerToWrite?.let { writePendingMarkerAsync(it) }
        if (earlyResponse != null) return earlyResponse

        val meta = targetToRun!!
        updaterExecutor.execute {
            runApplyWorker(meta, recheckApplyGate)
        }
        val snap = synchronized(updateStateLock) { snapshotLocked(bootId, null, canInstall) }
        return UpdateActionResponse(202, linkedMapOf("ok" to true, "update" to snap))
    }

    override fun dismiss(
        bootId: String,
        targetId: String,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse {
        val canInstallPerm = canInstallPackages()
        val (snap, cachePayload) = synchronized(updateStateLock) {
            dismissedTarget = targetId
            seq += 1
            snapshotLocked(bootId, liveBlocker, canInstallPerm) to buildCachePayloadLocked()
        }
        writeCachePayload(cachePayload)
        return UpdateActionResponse(200, linkedMapOf("ok" to true, "update" to snap))
    }

    override fun cancel(
        bootId: String,
        liveBlocker: UpdateBlockStatus?,
    ): UpdateActionResponse {
        val canInstallPerm = canInstallPackages()
        var callToCancel: Call? = null
        val response: UpdateActionResponse? = synchronized(updateStateLock) {
            if (currentState in UpdateConstants.INSTALL_CRITICAL_STATES) {
                return@synchronized UpdateActionResponse(
                    409,
                    linkedMapOf(
                        "ok" to false,
                        "error" to "cannot_cancel",
                        "detail" to "Update can no longer be canceled.",
                        "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm),
                    ),
                )
            }
            if (currentState != "downloading" && currentState != "verifying") {
                return@synchronized UpdateActionResponse(
                    200,
                    linkedMapOf(
                        "ok" to true,
                        "canceled" to false,
                        "update" to snapshotLocked(bootId, liveBlocker, canInstallPerm),
                    ),
                )
            }
            cancelRequested = true
            callToCancel = activeCall
            null
        }
        if (response != null) return response
        runCatching { callToCancel?.cancel() }
        val snap = synchronized(updateStateLock) { snapshotLocked(bootId, liveBlocker, canInstallPerm) }
        return UpdateActionResponse(200, linkedMapOf("ok" to true, "canceled" to true, "update" to snap))
    }

    override fun close() {
        val callToCancel = synchronized(updateStateLock) {
            closed = true
            cancelRequested = true
            activeCall
        }
        checkIdleLock.withLock {
            checkIdleCond.signalAll()
        }
        cancelWatchdogTasks()
        unregisterActiveSessionCallback()
        runCatching { callToCancel?.cancel() }
        cancelUpdateNotification()
        updaterExecutor.shutdownNow()
    }

    fun onInstallStatusReceived(context: Context, intent: Intent, fromColdStart: Boolean = false) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        if (sessionId < 0) return
        val persistedMatch = readPersistedInstallSession()?.first == sessionId
        val (accepted, adoptedColdStart) = synchronized(updateStateLock) {
            if (sessionId in abandonedSessionIds) {
                false to false
            } else if (currentState == "installing" && activeSessionId == sessionId) {
                true to false
            } else if (
                currentState !in UpdateConstants.APPLY_ACTIVE_STATES &&
                activeSessionId < 0 &&
                (fromColdStart || persistedMatch)
            ) {
                activeSessionId = sessionId
                currentState = "installing"
                currentStage = "ready_to_install"
                currentStageLabel = "Preparing Android installer"
                baselineSessionProgress = 0f
                installProgressObserved = false
                sessionFinishedObserved = false
                seq += 1
                true to true
            } else {
                false to false
            }
        }
        if (!accepted) return
        if (adoptedColdStart && status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            registerActiveSessionCallback(sessionId)
        }
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirmIntent = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                if (confirmIntent == null) {
                    cancelWatchdogTasks()
                    unregisterActiveSessionCallback()
                    clearPersistedInstallSessionAsync()
                    updaterExecutor.execute { cleanupStagedApks() }
                    transitionToError(
                        code = "install_failed",
                        detail = "Could not open Android update prompt. Retry or open GitHub Releases.",
                        canRetry = true,
                    )
                    return
                }
                val launchConfirm = {
                    val fgActivity = synchronized(updateStateLock) {
                        if (currentState != "installing" || activeSessionId != sessionId) {
                            null
                        } else {
                            foregroundActivityRef?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
                        }
                    }
                    if (fgActivity != null) {
                        val baseline = runCatching {
                            appContext.packageManager.packageInstaller.getSessionInfo(sessionId)?.progress ?: 0f
                        }.getOrDefault(0f)
                        val stillActive = synchronized(updateStateLock) {
                            if (currentState != "installing" || activeSessionId != sessionId) {
                                false
                            } else if (foregroundActivityRef?.get() !== fgActivity) {
                                false
                            } else {
                                baselineSessionProgress = maxOf(baselineSessionProgress, baseline)
                                installProgressObserved = false
                                sessionFinishedObserved = false
                                currentStage = "awaiting_user_action"
                                currentStageLabel = "Confirm update in Android dialog"
                                confirmLaunchedAtMs = SystemClock.uptimeMillis()
                                pendingConfirmIntent = null
                                seq += 1
                                true
                            }
                        }
                        if (stillActive) {
                            val launched = when (fgActivity) {
                                is MainActivity -> fgActivity.launchUpdateConfirmIntent(confirmIntent)
                                else -> runCatching {
                                    fgActivity.startActivity(confirmIntent)
                                    true
                                }.getOrDefault(false)
                            }
                            if (!launched) {
                                synchronized(updateStateLock) {
                                    if (currentState == "installing" && activeSessionId == sessionId) {
                                        confirmLaunchedAtMs = 0L
                                    }
                                }
                                stashConfirmIntentAndNotify(confirmIntent, sessionId)
                            }
                        } else {
                            stashConfirmIntentAndNotify(confirmIntent, sessionId)
                        }
                    } else {
                        stashConfirmIntentAndNotify(confirmIntent, sessionId)
                    }
                }
                if (Looper.myLooper() == Looper.getMainLooper()) {
                    launchConfirm()
                } else {
                    mainHandler.post(launchConfirm)
                }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                updaterExecutor.execute {
                    clearPendingMarker()
                    cleanupStagedApks()
                }
                cancelUpdateNotification()
                synchronized(updateStateLock) {
                    if (activeSessionId == sessionId || currentState == "installing") {
                        pendingConfirmIntent = null
                        activeSessionId = -1
                        confirmLaunchedAtMs = 0L
                        baselineSessionProgress = 0f
                        installProgressObserved = false
                        sessionFinishedObserved = false
                        currentState = "restarting"
                        currentStage = ""
                        currentStageLabel = "Finishing update"
                        seq += 1
                    }
                }
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                synchronized(updateStateLock) {
                    recordAbandonedSessionLocked(sessionId)
                    pendingConfirmIntent = null
                    activeSessionId = -1
                    confirmLaunchedAtMs = 0L
                    baselineSessionProgress = 0f
                    installProgressObserved = false
                    sessionFinishedObserved = false
                    bytesDownloaded = 0L
                    bytesTotal = 0L
                    progressPercent = null
                    currentState = if (latestMeta != null) "available" else "idle"
                    currentStage = ""
                    currentStageLabel = ""
                    errorCode = null
                    errorDetail = ""
                    retryable = false
                    notice = "Update canceled"
                    seq += 1
                }
                runCatching { appContext.packageManager.packageInstaller.abandonSession(sessionId) }
                updaterExecutor.execute { cleanupStagedApks() }
                cancelUpdateNotification()
            }
            PackageInstaller.STATUS_FAILURE_STORAGE -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                updaterExecutor.execute { cleanupStagedApks() }
                cancelUpdateNotification()
                transitionToError(
                    code = "insufficient_storage",
                    detail = "Not enough storage space to install update.",
                    canRetry = true,
                )
            }
            PackageInstaller.STATUS_FAILURE_CONFLICT -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                updaterExecutor.execute { cleanupStagedApks() }
                cancelUpdateNotification()
                transitionToError(
                    code = "signature_mismatch",
                    detail = "Update signature does not match this install. Open GitHub Releases for manual installation.",
                    canRetry = false,
                    releasesFallback = true,
                )
            }
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                updaterExecutor.execute { cleanupStagedApks() }
                cancelUpdateNotification()
                transitionToError(
                    code = "install_incompatible",
                    detail = "This update package is not compatible with this device. Open GitHub Releases for manual installation.",
                    canRetry = false,
                    releasesFallback = true,
                )
            }
            else -> {
                cancelWatchdogTasks()
                unregisterActiveSessionCallback()
                clearPersistedInstallSessionAsync()
                updaterExecutor.execute { cleanupStagedApks() }
                cancelUpdateNotification()
                transitionToError(
                    code = "install_failed",
                    detail = "Update installation failed. Retry or install from GitHub Releases.",
                    canRetry = true,
                )
            }
        }
    }

    private fun stashConfirmIntentAndNotify(confirmIntent: Intent, expectedSessionId: Int) {
        val stashed = synchronized(updateStateLock) {
            if (currentState != "installing" || activeSessionId != expectedSessionId) return@synchronized false
            pendingConfirmIntent = confirmIntent
            currentStage = "awaiting_foreground"
            currentStageLabel = "Return to Sweepy to confirm update"
            seq += 1
            true
        }
        if (stashed) {
            postUpdateReadyNotification()
        }
    }

    private fun postUpdateReadyNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }
        val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
        val openIntent = Intent(appContext, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val openPending = PendingIntent.getActivity(
            appContext,
            UPDATE_NOTIF_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notif = NotificationCompat.Builder(appContext, SweepyApplication.UPDATE_NOTIF_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sweepy)
            .setContentTitle("Sweepy update ready")
            .setContentText("Tap to confirm and install the update.")
            .setContentIntent(openPending)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
        runCatching { manager.notify(UPDATE_NOTIF_ID, notif) }
    }

    private fun cancelUpdateNotification() {
        val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
        runCatching { manager.cancel(UPDATE_NOTIF_ID) }
    }

    private fun armSilentCancelWatchdog(expectedSessionId: Int) {
        if (expectedSessionId < 0) return
        val task = Runnable { verifySessionAfterConfirmReturn(expectedSessionId) }
        val prev: Runnable?
        synchronized(updateStateLock) {
            prev = pendingWatchdogTask
            pendingWatchdogTask = task
        }
        prev?.let { mainHandler.removeCallbacks(it) }
        mainHandler.postDelayed(task, OEM_CANCEL_WATCHDOG_MS)
    }

    private fun cancelWatchdogTasks() {
        val w: Runnable?
        val f: Runnable?
        synchronized(updateStateLock) {
            w = pendingWatchdogTask
            pendingWatchdogTask = null
            f = pendingFinishFallbackTask
            pendingFinishFallbackTask = null
        }
        w?.let { mainHandler.removeCallbacks(it) }
        f?.let { mainHandler.removeCallbacks(it) }
    }

    private fun verifySessionAfterConfirmReturn(expectedSessionId: Int) {
        val checkState = synchronized(updateStateLock) {
            val active = currentState == "installing" &&
                currentStage == "awaiting_user_action" &&
                activeSessionId == expectedSessionId &&
                !installProgressObserved &&
                !sessionFinishedObserved
            val fg = foregroundActivityRef?.get()?.let { !it.isFinishing && !it.isDestroyed } == true
            Triple(active, fg, baselineSessionProgress)
        }
        val (stillWaiting, isForeground, baseline) = checkState
        if (!stillWaiting || !isForeground) return
        val info = runCatching {
            appContext.packageManager.packageInstaller.getSessionInfo(expectedSessionId)
        }.getOrNull()
        if (info != null && info.progress > baseline + 0.001f) {
            synchronized(updateStateLock) {
                if (currentState == "installing" && activeSessionId == expectedSessionId) {
                    installProgressObserved = true
                    currentStage = "installing_apk"
                    currentStageLabel = "Installing update"
                    seq += 1
                }
            }
            return
        }
        recoverFromSilentCancel(expectedSessionId)
    }

    private fun recoverFromSilentCancel(expectedSessionId: Int) {
        val shouldRecover = synchronized(updateStateLock) {
            if (currentState == "installing" && activeSessionId == expectedSessionId) {
                recordAbandonedSessionLocked(expectedSessionId)
                activeSessionId = -1
                confirmLaunchedAtMs = 0L
                baselineSessionProgress = 0f
                installProgressObserved = false
                sessionFinishedObserved = false
                pendingConfirmIntent = null
                bytesDownloaded = 0L
                bytesTotal = 0L
                progressPercent = null
                currentState = if (latestMeta != null) "available" else "idle"
                currentStage = ""
                currentStageLabel = ""
                errorCode = null
                errorDetail = ""
                retryable = false
                notice = "Update canceled"
                seq += 1
                true
            } else {
                false
            }
        }
        if (!shouldRecover) return
        cancelWatchdogTasks()
        unregisterActiveSessionCallback()
        clearPersistedInstallSessionAsync()
        cancelUpdateNotification()
        runCatching { appContext.packageManager.packageInstaller.abandonSession(expectedSessionId) }
        updaterExecutor.execute { cleanupStagedApks() }
    }

    private fun registerActiveSessionCallback(targetSessionId: Int) {
        unregisterActiveSessionCallback()
        val installer = appContext.packageManager.packageInstaller
        val cb = object : PackageInstaller.SessionCallback() {
            override fun onCreated(sessionId: Int) {}
            override fun onBadgingChanged(sessionId: Int) {}
            override fun onActiveChanged(sessionId: Int, active: Boolean) {}
            override fun onProgressChanged(sessionId: Int, progress: Float) {
                synchronized(updateStateLock) {
                    if (currentState != "installing" || activeSessionId != targetSessionId || sessionId != targetSessionId) {
                        return
                    }
                    if (confirmLaunchedAtMs <= 0L) {
                        if (progress > baselineSessionProgress) {
                            baselineSessionProgress = progress
                        }
                        return
                    }
                    if (progress > baselineSessionProgress + 0.001f) {
                        installProgressObserved = true
                        if (currentStage == "awaiting_user_action") {
                            currentStage = "installing_apk"
                            currentStageLabel = "Installing update"
                            seq += 1
                        }
                    }
                }
            }
            override fun onFinished(sessionId: Int, success: Boolean) {
                val scheduleFallback = synchronized(updateStateLock) {
                    if (currentState != "installing" || activeSessionId != targetSessionId || sessionId != targetSessionId) {
                        false
                    } else {
                        sessionFinishedObserved = true
                        !success
                    }
                }
                if (scheduleFallback) {
                    val fallback = Runnable {
                        recoverFromSilentCancel(targetSessionId)
                    }
                    val prev: Runnable?
                    synchronized(updateStateLock) {
                        prev = pendingFinishFallbackTask
                        pendingFinishFallbackTask = fallback
                    }
                    prev?.let { mainHandler.removeCallbacks(it) }
                    mainHandler.postDelayed(fallback, OEM_FINISH_FALLBACK_MS)
                }
            }
        }
        synchronized(updateStateLock) {
            registeredSessionCallback = cb
        }
        runCatching { installer.registerSessionCallback(cb, mainHandler) }
    }

    private fun unregisterActiveSessionCallback() {
        val cb = synchronized(updateStateLock) {
            val cur = registeredSessionCallback
            registeredSessionCallback = null
            cur
        } ?: return
        runCatching { appContext.packageManager.packageInstaller.unregisterSessionCallback(cb) }
    }

    private fun recordAbandonedSessionLocked(sessionId: Int) {
        if (sessionId < 0) return
        if (abandonedSessionIds.size >= 64) {
            abandonedSessionIds.clear()
        }
        abandonedSessionIds.add(sessionId)
    }

    private fun awaitCheckIdle(timeoutMs: Long) {
        val deadlineNs = System.nanoTime() + timeoutMs * 1_000_000L
        checkIdleLock.withLock {
            while (!closed && synchronized(updateStateLock) { checkInFlight }) {
                val remNs = deadlineNs - System.nanoTime()
                if (remNs <= 0L) break
                try {
                    checkIdleCond.awaitNanos(remNs)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        }
    }

    private fun resumeAfterPermissionGranted(pending: PendingUpdateMarker) {
        try {
            val engine = boundEngine ?: return
            if (closed) return
            engine.awaitInitialAuthSettled(initialWaitMs = 3000L, totalWaitMs = 15000L)
            if (closed) return

            awaitCheckIdle(15_000L)
            if (closed) return

            val needsCheck = synchronized(updateStateLock) {
                val currentMeta = latestMeta
                val missing = currentMeta == null ||
                    (pending.tag.isNotEmpty() && currentMeta.tag != pending.tag) ||
                    currentMeta.apkUrl.isEmpty() ||
                    currentMeta.rateLimitedMeta
                if (missing && !checkInFlight) {
                    checkInFlight = true
                    currentState = "checking"
                    currentStage = ""
                    currentStageLabel = "Checking for updates"
                    userInitiated = true
                    seq += 1
                    true
                } else {
                    false
                }
            }
            if (needsCheck) {
                updaterExecutor.execute {
                    runCheckWorker(force = true, userInitiated = true)
                }
                awaitCheckIdle(25_000L)
            }
            if (closed) return

            val readyMeta = synchronized(updateStateLock) {
                val m = latestMeta
                if (m != null && currentState == "checking" && !checkInFlight) {
                    currentState = "available"
                    currentStage = ""
                    currentStageLabel = ""
                    seq += 1
                }
                m
            }
            if (readyMeta == null || !ReleaseVersion.isNewer(readyMeta.tag, buildInfo.normalizedVersion)) {
                updaterExecutor.execute { clearPendingMarker() }
                return
            }
            if (pending.tag.isNotEmpty() && readyMeta.tag != pending.tag && !ReleaseVersion.isNewer(readyMeta.tag, buildInfo.normalizedVersion)) {
                updaterExecutor.execute { clearPendingMarker() }
                return
            }

            val retryDeadlineNs = System.nanoTime() + 15_000_000_000L
            while (!closed) {
                val res = engine.applyUpdate(expectedTarget = readyMeta.tag)
                if (res.status == 202) {
                    updaterExecutor.execute { clearPendingMarker() }
                    return
                }
                if (res.status == 409 && res.payload["error"] == "auth_in_progress") {
                    if (System.nanoTime() >= retryDeadlineNs) {
                        updaterExecutor.execute { clearPendingMarker() }
                        return
                    }
                    try {
                        Thread.sleep(250L)
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        return
                    }
                    continue
                }
                if (res.payload["error"] != "permission_required") {
                    updaterExecutor.execute { clearPendingMarker() }
                }
                return
            }
        } finally {
            synchronized(updateStateLock) {
                pendingResumeInFlight = false
                if (currentState == "checking" && !checkInFlight) {
                    currentState = if (latestMeta != null) "available" else "idle"
                    currentStage = ""
                    currentStageLabel = ""
                    seq += 1
                }
            }
        }
    }

    private fun triggerBackgroundCheckIfDue(bootId: String) {
        if (closed) return
        val nowSec = nowEpochSec()
        val shouldStart = synchronized(updateStateLock) {
            if (pendingResumeInFlight || checkInFlight || currentState == "checking" || currentState in UpdateConstants.APPLY_ACTIVE_STATES) {
                return@synchronized false
            }
            if (nextCheckAtSec != null && nowSec < nextCheckAtSec!!) {
                return@synchronized false
            }
            checkInFlight = true
            currentState = "checking"
            currentStage = ""
            currentStageLabel = "Checking for updates"
            userInitiated = false
            seq += 1
            true
        }
        if (shouldStart) {
            updaterExecutor.execute {
                runCheckWorker(force = false, userInitiated = false)
            }
        }
    }

    private fun runCheckWorker(force: Boolean, userInitiated: Boolean) {
        try {
            val nowSec = nowEpochSec()
            val remoteTag = fetchLatestReleaseTagStage1()
            if (remoteTag == null || !ReleaseVersion.isNewer(remoteTag, buildInfo.normalizedVersion)) {
                val jitter = Random.nextLong(0L, CHECK_JITTER_SECONDS)
                val cachePayload = synchronized(updateStateLock) {
                    latestMeta = null
                    currentState = "up_to_date"
                    currentStage = ""
                    currentStageLabel = ""
                    checkedAtSec = nowSec
                    nextCheckAtSec = nowSec + CHECK_TTL_SECONDS + jitter
                    failStreak = 0
                    errorCode = null
                    errorDetail = ""
                    retryable = false
                    notice = ""
                    seq += 1
                    buildCachePayloadLocked()
                }
                writeCachePayload(cachePayload)
                return
            }

            val cachedSame = synchronized(updateStateLock) {
                val existing = latestMeta
                if (
                    existing != null &&
                    existing.tag == remoteTag &&
                    !force &&
                    !existing.rateLimitedMeta &&
                    existing.apkUrl.isNotEmpty()
                ) {
                    existing
                } else {
                    null
                }
            }
            if (cachedSame != null) {
                val jitter = Random.nextLong(0L, CHECK_JITTER_SECONDS)
                val cachePayload = synchronized(updateStateLock) {
                    currentState = "available"
                    currentStage = ""
                    currentStageLabel = ""
                    checkedAtSec = nowSec
                    nextCheckAtSec = nowSec + CHECK_TTL_SECONDS + jitter
                    failStreak = 0
                    errorCode = null
                    errorDetail = ""
                    retryable = false
                    seq += 1
                    buildCachePayloadLocked()
                }
                writeCachePayload(cachePayload)
                return
            }

            val rateLimitedActive = synchronized(updateStateLock) { nowSec < rateLimitedUntilSec }
            if (rateLimitedActive && !force) {
                applyRateLimitedFallback(remoteTag, nowSec, synchronized(updateStateLock) { rateLimitedUntilSec })
                return
            }

            val stage2 = fetchReleaseTagMetadataStage2(remoteTag, nowSec)
            when (stage2) {
                is Stage2Result.Ready -> {
                    val jitter = Random.nextLong(0L, CHECK_JITTER_SECONDS)
                    val cachePayload = synchronized(updateStateLock) {
                        latestMeta = stage2.meta
                        signatureMismatchLocked = false
                        currentState = "available"
                        currentStage = ""
                        currentStageLabel = ""
                        checkedAtSec = nowSec
                        nextCheckAtSec = nowSec + CHECK_TTL_SECONDS + jitter
                        failStreak = 0
                        rateLimitedUntilSec = 0L
                        errorCode = null
                        errorDetail = ""
                        retryable = false
                        notice = ""
                        seq += 1
                        buildCachePayloadLocked()
                    }
                    writeCachePayload(cachePayload)
                }
                is Stage2Result.NoApkYet -> {
                    val cachePayload = synchronized(updateStateLock) {
                        latestMeta = null
                        currentState = "up_to_date"
                        currentStage = ""
                        currentStageLabel = ""
                        checkedAtSec = nowSec
                        nextCheckAtSec = nowSec + MISSING_APK_RETRY_SECONDS
                        failStreak = 0
                        errorCode = null
                        errorDetail = ""
                        retryable = false
                        notice = ""
                        seq += 1
                        buildCachePayloadLocked()
                    }
                    writeCachePayload(cachePayload)
                }
                is Stage2Result.RateLimited -> {
                    applyRateLimitedFallback(remoteTag, nowSec, stage2.resetAtSec)
                }
            }
        } catch (exc: Exception) {
            val nowSec = nowEpochSec()
            val cachePayload = synchronized(updateStateLock) {
                failStreak += 1
                val shift = minOf(failStreak - 1, 5)
                val backoff = minOf(CHECK_TTL_SECONDS, OFFLINE_BACKOFF_BASE_SECONDS * (1L shl shift))
                checkedAtSec = nowSec
                nextCheckAtSec = nowSec + backoff
                this.userInitiated = userInitiated
                currentState = "error"
                currentStage = ""
                currentStageLabel = ""
                errorCode = if (exc is UpdateStageException) exc.code else "network_error"
                errorDetail = if (exc is UpdateStageException) exc.userDetail else "Could not check for updates. Check your connection and retry."
                retryable = true
                seq += 1
                buildCachePayloadLocked()
            }
            writeCachePayload(cachePayload)
        } finally {
            synchronized(updateStateLock) {
                checkInFlight = false
            }
            checkIdleLock.withLock {
                checkIdleCond.signalAll()
            }
        }
    }

    private fun applyRateLimitedFallback(remoteTag: String, nowSec: Long, resetAtSec: Long) {
        val fallbackMeta = CachedReleaseMeta(
            tag = remoteTag,
            releaseUrl = buildSafeReleaseUrl(remoteTag),
            releaseNotes = "",
            publishedAt = "",
            apkName = "",
            apkUrl = "",
            apkSize = 0L,
            apkSha256 = null,
            sha256SumsUrl = null,
            sha256SumsSize = 0L,
            rateLimitedMeta = true,
        )
        val cachePayload = synchronized(updateStateLock) {
            latestMeta = fallbackMeta
            rateLimitedUntilSec = resetAtSec
            checkedAtSec = nowSec
            nextCheckAtSec = maxOf(resetAtSec, nowSec + 60L)
            failStreak = 0
            currentState = "available"
            currentStage = ""
            currentStageLabel = ""
            errorCode = null
            errorDetail = ""
            retryable = false
            seq += 1
            buildCachePayloadLocked()
        }
        writeCachePayload(cachePayload)
    }

    private sealed class Stage2Result {
        data class Ready(val meta: CachedReleaseMeta) : Stage2Result()
        object NoApkYet : Stage2Result()
        data class RateLimited(val resetAtSec: Long) : Stage2Result()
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

    private fun fetchLatestReleaseTagStage1(): String? {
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

    private fun fetchReleaseTagMetadataStage2(tag: String, nowSec: Long): Stage2Result {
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
                return Stage2Result.RateLimited(resetSec)
            }
            if (code == 403) {
                return Stage2Result.RateLimited(nowSec + 300L)
            }
            if (code == 404) {
                return Stage2Result.NoApkYet
            }
            if (!resp.isSuccessful) {
                throw UpdateStageException("network_error", "Could not load release metadata from GitHub.")
            }
            val rawBytes = readBodyCapped(resp, UpdateConstants.MAX_METADATA_BYTES)
            val parsed = runCatching { JsonCodec.decodeMap(rawBytes.toString(Charsets.UTF_8)) }.getOrNull()
                ?: throw UpdateStageException("invalid_release", "Release metadata was malformed.")
            if (parsed["draft"] == true || parsed["prerelease"] == true) {
                return Stage2Result.NoApkYet
            }
            val assetsRaw = JsonCodec.asList(parsed["assets"]).orEmpty().mapNotNull(JsonCodec::asMap)
            val bestApk = selectBestApkAsset(
                assets = assetsRaw,
                supportedAbis = Build.SUPPORTED_ABIS?.toList().orEmpty(),
                tag = tag,
            ) ?: return Stage2Result.NoApkYet

            val shaSums = findSha256SumsAsset(assetsRaw)
            val notes = sanitizeReleaseNotes(parsed["body"] as? String, 1000)
            val publishedAt = (parsed["published_at"] as? String)?.trim().orEmpty().take(64)
            return Stage2Result.Ready(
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
                synchronized(updateStateLock) {
                    if (cancelRequested || closed) throw DownloadCanceledException()
                    activeCall = call
                }
            }
            val resp = try {
                call.execute()
            } catch (t: Throwable) {
                if (trackActiveCall) {
                    synchronized(updateStateLock) {
                        if (activeCall === call) activeCall = null
                    }
                }
                throw t
            }
            if (resp.code in setOf(301, 302, 303, 307, 308)) {
                val loc = resp.header("Location").orEmpty()
                resp.close()
                if (trackActiveCall) {
                    synchronized(updateStateLock) {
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

    private fun runApplyWorker(
        meta: CachedReleaseMeta,
        recheckApplyGate: () -> UpdateBlockStatus?,
    ) {
        try {
            ensurePrivateUpdatesDir()
            abandonStaleSessions()

            var verified: VerifiedApkResult? = null
            if (verifiedFile.isFile) {
                val cachedSize = verifiedFile.length()
                val sizeOk = cachedSize in UpdateConstants.MIN_APK_BYTES..UpdateConstants.MAX_APK_BYTES &&
                    (meta.apkSize <= 0L || cachedSize == meta.apkSize)
                if (sizeOk) {
                    synchronized(updateStateLock) {
                        currentState = "verifying"
                        currentStage = ""
                        currentStageLabel = "Verifying update package"
                        bytesDownloaded = cachedSize
                        bytesTotal = cachedSize
                        progressPercent = 100
                        seq += 1
                    }
                    verified = runCatching {
                        verifyApkFile(verifiedFile, meta, expectedSize = cachedSize, checkCancel = true)
                    }.getOrNull()
                }
                if (verified == null) {
                    if (cancelRequested || closed) throw DownloadCanceledException()
                    runCatching { verifiedFile.delete() }
                    synchronized(updateStateLock) {
                        currentState = "downloading"
                        currentStage = ""
                        currentStageLabel = "Downloading update"
                        bytesDownloaded = 0L
                        bytesTotal = meta.apkSize
                        progressPercent = if (meta.apkSize > 0L) 0 else null
                        seq += 1
                    }
                }
            }

            if (verified == null) {
                val downloadedSize = downloadApkWithRetry(meta)
                if (cancelRequested || closed) throw DownloadCanceledException()

                synchronized(updateStateLock) {
                    currentState = "verifying"
                    currentStage = ""
                    currentStageLabel = "Verifying update package"
                    progressPercent = 100
                    seq += 1
                }

                verified = verifyApkFile(partFile, meta, expectedSize = downloadedSize, checkCancel = true)
                if (cancelRequested || closed) throw DownloadCanceledException()

                try {
                    Files.move(
                        partFile.toPath(),
                        verifiedFile.toPath(),
                        StandardCopyOption.REPLACE_EXISTING,
                        StandardCopyOption.ATOMIC_MOVE,
                    )
                } catch (_: Exception) {
                    Files.move(
                        partFile.toPath(),
                        verifiedFile.toPath(),
                        StandardCopyOption.REPLACE_EXISTING,
                    )
                }
                runCatching {
                    Files.setPosixFilePermissions(verifiedFile.toPath(), PosixFilePermissions.fromString("rw-------"))
                }
            }

            synchronized(updateStateLock) {
                lastVerifiedVersionCode = verified.versionCode
            }

            val gateBlocker = recheckApplyGate()
            if (gateBlocker != null && gateBlocker.reason != null) {
                cleanupStagedApks()
                synchronized(updateStateLock) {
                    currentState = "available"
                    currentStage = ""
                    currentStageLabel = ""
                    bytesDownloaded = 0L
                    bytesTotal = 0L
                    progressPercent = null
                    notice = gateBlocker.detail
                    seq += 1
                }
                return
            }

            if (!canInstallPackages()) {
                writePendingMarkerSync(
                    PendingUpdateMarker(
                        awaitingPermission = true,
                        tag = meta.tag,
                        versionCode = verified.versionCode,
                        apkPath = verifiedFile.absolutePath,
                        sha256 = bytesToHex(verified.sha256),
                        createdAtMs = System.currentTimeMillis(),
                    )
                )
                synchronized(updateStateLock) {
                    currentState = "available"
                    currentStage = "awaiting_permission"
                    currentStageLabel = "Allow installs from Sweepy in Settings"
                    bytesDownloaded = 0L
                    bytesTotal = 0L
                    progressPercent = null
                    seq += 1
                }
                return
            }

            if (cancelRequested || closed) throw DownloadCanceledException()

            synchronized(updateStateLock) {
                currentState = "installing"
                currentStage = "ready_to_install"
                currentStageLabel = "Preparing Android installer"
                seq += 1
            }

            commitVerifiedApkToPackageInstaller(verifiedFile, verified.sha256)
        } catch (_: DownloadCanceledException) {
            cleanupStagedApks()
            synchronized(updateStateLock) {
                currentState = if (latestMeta != null) "available" else "idle"
                currentStage = ""
                currentStageLabel = ""
                bytesDownloaded = 0L
                bytesTotal = 0L
                progressPercent = null
                errorCode = null
                errorDetail = ""
                retryable = false
                notice = "Update canceled"
                seq += 1
            }
        } catch (exc: UpdateStageException) {
            cleanupStagedApks()
            transitionToError(
                code = exc.code,
                detail = exc.userDetail,
                canRetry = exc.canRetry,
                releasesFallback = exc.releasesFallback,
            )
        } catch (_: Exception) {
            cleanupStagedApks()
            transitionToError(
                code = "install_failed",
                detail = "Update failed unexpectedly. Retry or install from GitHub Releases.",
                canRetry = true,
            )
        }
    }

    private fun ensurePrivateUpdatesDir() {
        if (!updatesDir.exists()) {
            updatesDir.mkdirs()
        }
        runCatching {
            Files.setPosixFilePermissions(updatesDir.toPath(), PosixFilePermissions.fromString("rwx------"))
        }
    }

    private fun downloadApkWithRetry(meta: CachedReleaseMeta): Long {
        val safeDownloadUrl = validateGitHubAssetUrl(meta.apkUrl)
            ?: throw UpdateStageException("redirect_blocked", "Update download URL failed host security validation.", canRetry = false)
        runCatching { partFile.delete() }
        var offset = 0L
        var expectedTotal = meta.apkSize
        var lastEtag: String? = null
        val retryDelaysMs = longArrayOf(1000L, 3000L)

        for (attempt in 0..retryDelaysMs.size) {
            if (cancelRequested || closed) throw DownloadCanceledException()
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
                                if (cancelRequested || closed) throw DownloadCanceledException()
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
                    synchronized(updateStateLock) {
                        activeCall = null
                    }
                }
            } catch (exc: DownloadCanceledException) {
                throw exc
            } catch (exc: UpdateStageException) {
                throw exc
            } catch (exc: IOException) {
                if (cancelRequested || closed) throw DownloadCanceledException()
                if (attempt >= retryDelaysMs.size) {
                    throw UpdateStageException("network_error", "Download interrupted by network. Check connection and retry.", canRetry = true)
                }
                runCatching { Thread.sleep(retryDelaysMs[attempt]) }
            }
        }
        throw UpdateStageException("network_error", "Download interrupted by network. Check connection and retry.", canRetry = true)
    }

    private fun updateDownloadProgress(downloaded: Long, total: Long) {
        val pct = if (total > 0L) ((downloaded * 100L) / total).toInt().coerceIn(0, 100) else null
        synchronized(updateStateLock) {
            if (currentState != "downloading") return
            val changed = bytesDownloaded != downloaded || bytesTotal != total || progressPercent != pct
            bytesDownloaded = downloaded
            bytesTotal = total
            progressPercent = pct
            if (changed) {
                seq += 1
            }
        }
    }

    private fun verifyApkFile(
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
                if (checkCancel && (cancelRequested || closed)) throw DownloadCanceledException()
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
                    synchronized(updateStateLock) {
                        activeCall = null
                    }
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

    private fun commitVerifiedApkToPackageInstaller(apkFile: File, expectedSha256: ByteArray) {
        abandonStaleSessions()
        val installer = appContext.packageManager.packageInstaller
        val apkSize = apkFile.length()
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(appContext.packageName)
            setSize(apkSize)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
            }
        }
        val sessionId = installer.createSession(params)
        var session: PackageInstaller.Session? = null
        try {
            session = installer.openSession(sessionId)
            val rehash = MessageDigest.getInstance("SHA-256")
            FileInputStream(apkFile).use { fis ->
                session.openWrite("base.apk", 0L, apkSize).use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = fis.read(buf)
                        if (n < 0) break
                        rehash.update(buf, 0, n)
                        out.write(buf, 0, n)
                    }
                    if (!MessageDigest.isEqual(rehash.digest(), expectedSha256)) {
                        throw UpdateStageException("digest_mismatch", "Staged package changed before install.", canRetry = true)
                    }
                    session.fsync(out)
                }
            }
            val callbackIntent = Intent(appContext, UpdateInstallReceiver::class.java).apply {
                action = UpdateInstallReceiver.ACTION_INSTALL_STATUS
                setPackage(appContext.packageName)
            }
            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val pendingIntent = PendingIntent.getBroadcast(appContext, sessionId, callbackIntent, piFlags)
            synchronized(updateStateLock) {
                abandonedSessionIds.remove(sessionId)
                activeSessionId = sessionId
                confirmLaunchedAtMs = 0L
                baselineSessionProgress = 0f
                installProgressObserved = false
                sessionFinishedObserved = false
            }
            writePersistedInstallSessionSync(sessionId)
            registerActiveSessionCallback(sessionId)
            session.commit(pendingIntent.intentSender)
            session.close()
            session = null
            val postCommitProgress = runCatching { installer.getSessionInfo(sessionId)?.progress ?: 0f }.getOrDefault(0f)
            synchronized(updateStateLock) {
                if (activeSessionId == sessionId && postCommitProgress > baselineSessionProgress) {
                    baselineSessionProgress = postCommitProgress
                }
            }
        } catch (t: Throwable) {
            synchronized(updateStateLock) {
                recordAbandonedSessionLocked(sessionId)
                if (activeSessionId == sessionId) {
                    activeSessionId = -1
                    confirmLaunchedAtMs = 0L
                    baselineSessionProgress = 0f
                    installProgressObserved = false
                    sessionFinishedObserved = false
                }
            }
            unregisterActiveSessionCallback()
            clearPersistedInstallSession()
            runCatching { session?.abandon() }
            runCatching { session?.close() }
            runCatching { installer.abandonSession(sessionId) }
            throw t
        }
    }

    private fun abandonStaleSessions(excludeSessionIds: Set<Int> = emptySet()) {
        val installer = appContext.packageManager.packageInstaller
        val activeId = synchronized(updateStateLock) { activeSessionId }
        runCatching {
            for (info in installer.mySessions) {
                val sid = info.sessionId
                if (sid in excludeSessionIds || (activeId >= 0 && sid == activeId)) continue
                synchronized(updateStateLock) { recordAbandonedSessionLocked(sid) }
                runCatching { installer.abandonSession(sid) }
            }
        }
    }

    private fun cleanupStagedApks() {
        runCatching { partFile.delete() }
        runCatching { verifiedFile.delete() }
    }

    private fun transitionToError(
        code: String,
        detail: String,
        canRetry: Boolean,
        releasesFallback: Boolean = false,
    ) {
        synchronized(updateStateLock) {
            if (releasesFallback) {
                signatureMismatchLocked = true
            }
            pendingConfirmIntent = null
            activeSessionId = -1
            confirmLaunchedAtMs = 0L
            baselineSessionProgress = 0f
            installProgressObserved = false
            sessionFinishedObserved = false
            bytesDownloaded = 0L
            bytesTotal = 0L
            progressPercent = null
            currentState = "error"
            currentStage = ""
            currentStageLabel = ""
            errorCode = code
            errorDetail = detail
            retryable = canRetry
            userInitiated = true
            seq += 1
        }
    }

    private fun formatRequiredMbMessage(requiredBytes: Long): String {
        val mb = ((requiredBytes + (1024L * 1024L) - 1L) / (1024L * 1024L)).coerceAtLeast(1L)
        return "At least $mb MB of free space is required to update."
    }

    private fun canInstallPackages(): Boolean = runCatching {
        appContext.packageManager.canRequestPackageInstalls()
    }.getOrDefault(false)

    private fun availableCacheBytes(): Long = runCatching {
        StatFs(appContext.cacheDir.absolutePath).availableBytes
    }.getOrDefault(0L)

    private fun nowEpochSec(): Long = System.currentTimeMillis() / 1000L

    private fun isUpdateCheckDisabledByEnv(): Boolean =
        System.getenv("SWEEPY_NO_UPDATE_CHECK")?.trim()?.lowercase() in setOf("1", "true", "yes", "on")

    private fun readPersistedInstallSession(): Pair<Int, Long>? {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val sid = prefs.getInt(KEY_ACTIVE_INSTALL_SESSION_ID, -1)
        val atMs = prefs.getLong(KEY_ACTIVE_INSTALL_SESSION_AT_MS, 0L)
        if (sid < 0 || atMs <= 0L) return null
        return sid to atMs
    }

    private fun writePersistedInstallSessionSync(sessionId: Int) {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putInt(KEY_ACTIVE_INSTALL_SESSION_ID, sessionId)
            .putLong(KEY_ACTIVE_INSTALL_SESSION_AT_MS, System.currentTimeMillis())
            .commit()
    }

    private fun clearPersistedInstallSession() {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(KEY_ACTIVE_INSTALL_SESSION_ID)
            .remove(KEY_ACTIVE_INSTALL_SESSION_AT_MS)
            .commit()
    }

    private fun clearPersistedInstallSessionAsync() {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(KEY_ACTIVE_INSTALL_SESSION_ID)
            .remove(KEY_ACTIVE_INSTALL_SESSION_AT_MS)
            .apply()
    }

    private fun readPendingMarker(): PendingUpdateMarker? {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val createdAt = prefs.getLong(KEY_PENDING_CREATED_AT, 0L)
        if (createdAt <= 0L) return null
        return PendingUpdateMarker(
            awaitingPermission = prefs.getBoolean(KEY_PENDING_AWAITING_PERM, false),
            tag = prefs.getString(KEY_PENDING_TAG, "").orEmpty(),
            versionCode = prefs.getLong(KEY_PENDING_VER_CODE, 0L),
            apkPath = prefs.getString(KEY_PENDING_APK_PATH, "").orEmpty(),
            sha256 = prefs.getString(KEY_PENDING_SHA256, "").orEmpty(),
            createdAtMs = createdAt,
        )
    }

    private fun writePendingMarkerAsync(marker: PendingUpdateMarker) {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_PENDING_AWAITING_PERM, marker.awaitingPermission)
            .putString(KEY_PENDING_TAG, marker.tag)
            .putLong(KEY_PENDING_VER_CODE, marker.versionCode)
            .putString(KEY_PENDING_APK_PATH, marker.apkPath)
            .putString(KEY_PENDING_SHA256, marker.sha256)
            .putLong(KEY_PENDING_CREATED_AT, marker.createdAtMs)
            .apply()
    }

    private fun writePendingMarkerSync(marker: PendingUpdateMarker) {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_PENDING_AWAITING_PERM, marker.awaitingPermission)
            .putString(KEY_PENDING_TAG, marker.tag)
            .putLong(KEY_PENDING_VER_CODE, marker.versionCode)
            .putString(KEY_PENDING_APK_PATH, marker.apkPath)
            .putString(KEY_PENDING_SHA256, marker.sha256)
            .putLong(KEY_PENDING_CREATED_AT, marker.createdAtMs)
            .commit()
    }

    private fun clearPendingMarkerAsync() {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(KEY_PENDING_AWAITING_PERM)
            .remove(KEY_PENDING_TAG)
            .remove(KEY_PENDING_VER_CODE)
            .remove(KEY_PENDING_APK_PATH)
            .remove(KEY_PENDING_SHA256)
            .remove(KEY_PENDING_CREATED_AT)
            .apply()
    }

    private fun clearPendingMarker() {
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(KEY_PENDING_AWAITING_PERM)
            .remove(KEY_PENDING_TAG)
            .remove(KEY_PENDING_VER_CODE)
            .remove(KEY_PENDING_APK_PATH)
            .remove(KEY_PENDING_SHA256)
            .remove(KEY_PENDING_CREATED_AT)
            .commit()
    }

    private fun loadCacheFromDisk() {
        if (!Files.isRegularFile(cacheFile)) return
        val parsed = runCatching {
            JsonCodec.decodeMap(Files.readAllBytes(cacheFile).toString(Charsets.UTF_8))
        }.getOrNull() ?: return
        val nowSec = nowEpochSec()
        val cachedVer = (parsed["local_version"] as? String).orEmpty()
        val cachedCode = JsonCodec.asLong(parsed["local_version_code"], -1L)
        synchronized(updateStateLock) {
            dismissedTarget = (parsed["dismissed_target"] as? String)?.trim().orEmpty().take(64)
            if (cachedVer != buildInfo.normalizedVersion || cachedCode != buildInfo.versionCode) {
                checkedAtSec = null
                nextCheckAtSec = null
                rateLimitedUntilSec = 0L
                failStreak = 0
                latestMeta = null
                currentState = "idle"
                return
            }
            var cAt = JsonCodec.asLongOrNull(parsed["checked_at"])
            var nAt = JsonCodec.asLongOrNull(parsed["next_check_at"])
            var rlUntil = JsonCodec.asLong(parsed["rate_limited_until"], 0L)
            if (cAt != null && cAt > nowSec + 60L) {
                cAt = null
                nAt = null
                rlUntil = 0L
            }
            val maxNextCheck = nowSec + CHECK_TTL_SECONDS + CHECK_JITTER_SECONDS + 300L
            if (nAt != null && nAt > maxNextCheck) {
                nAt = maxNextCheck
            }
            if (rlUntil > nowSec + 7200L) {
                rlUntil = nowSec + 7200L
            }
            if (rlUntil < 0L) {
                rlUntil = 0L
            }
            checkedAtSec = cAt
            nextCheckAtSec = nAt
            rateLimitedUntilSec = rlUntil
            failStreak = JsonCodec.asInt(parsed["fail_streak"], 0).coerceAtLeast(0)
            val cachedState = (parsed["state"] as? String)?.trim().orEmpty()
            val metaMap = JsonCodec.asMap(parsed["latest_meta"])
            var loadedMeta: CachedReleaseMeta? = null
            if (metaMap != null) {
                val tag = (metaMap["tag"] as? String)?.trim().orEmpty()
                if (
                    tag.isNotEmpty() &&
                    UpdateConstants.SAFE_TAG_RE.matches(tag) &&
                    ReleaseVersion.isNewer(tag, buildInfo.normalizedVersion)
                ) {
                    val rateLimitedMeta = metaMap["rate_limited_meta"] == true
                    val rawApkName = (metaMap["apk_name"] as? String)?.trim().orEmpty()
                    val rawApkUrl = (metaMap["apk_url"] as? String)?.trim().orEmpty()
                    val validApkName = rawApkName.isEmpty() || UpdateConstants.SAFE_APK_NAME_RE.matches(rawApkName)
                    val validApkUrl = if (rawApkUrl.isEmpty()) "" else validateGitHubAssetUrl(rawApkUrl)
                    val rawApkSha = (metaMap["apk_sha256"] as? String)?.trim().orEmpty()
                    val validApkSha = if (rawApkSha.isEmpty()) {
                        null
                    } else if (hexToBytes(rawApkSha) != null) {
                        rawApkSha.lowercase()
                    } else {
                        null
                    }
                    val shaValidOrAbsent = rawApkSha.isEmpty() || validApkSha != null
                    val rawSumsUrl = (metaMap["sha256sums_url"] as? String)?.trim().orEmpty()
                    val validSumsUrl = if (rawSumsUrl.isEmpty()) null else validateGitHubAssetUrl(rawSumsUrl)
                    val sumsValidOrAbsent = rawSumsUrl.isEmpty() || validSumsUrl != null
                    val assetComplete = rateLimitedMeta || (
                        validApkName &&
                            rawApkName.isNotEmpty() &&
                            validApkUrl != null &&
                            validApkUrl.isNotEmpty() &&
                            shaValidOrAbsent &&
                            sumsValidOrAbsent
                        )
                    if (assetComplete) {
                        loadedMeta = CachedReleaseMeta(
                            tag = tag,
                            releaseUrl = buildSafeReleaseUrl(tag),
                            releaseNotes = sanitizeReleaseNotes(metaMap["release_notes"] as? String, 1000),
                            publishedAt = (metaMap["published_at"] as? String)?.trim().orEmpty().take(64),
                            apkName = if (rateLimitedMeta) "" else rawApkName,
                            apkUrl = if (rateLimitedMeta) "" else validApkUrl.orEmpty(),
                            apkSize = JsonCodec.asLong(metaMap["apk_size"], 0L).coerceAtLeast(0L),
                            apkSha256 = if (rateLimitedMeta) null else validApkSha,
                            sha256SumsUrl = if (rateLimitedMeta) null else validSumsUrl,
                            sha256SumsSize = JsonCodec.asLong(metaMap["sha256sums_size"], 0L).coerceAtLeast(0L),
                            rateLimitedMeta = rateLimitedMeta,
                        )
                    }
                }
            }
            if (loadedMeta != null) {
                latestMeta = loadedMeta
                currentState = "available"
            } else if (cAt != null && (cachedState == "up_to_date" || (cachedState.isEmpty() && failStreak == 0))) {
                latestMeta = null
                currentState = "up_to_date"
            } else {
                latestMeta = null
                currentState = "idle"
            }
        }
    }

    private fun buildCachePayloadLocked(): LinkedHashMap<String, Any?> {
        val persistedState = when {
            currentState == "up_to_date" -> "up_to_date"
            latestMeta != null && currentState != "error" -> "available"
            else -> "idle"
        }
        return linkedMapOf(
            "local_version" to buildInfo.normalizedVersion,
            "local_version_code" to buildInfo.versionCode,
            "state" to persistedState,
            "checked_at" to checkedAtSec,
            "next_check_at" to nextCheckAtSec,
            "fail_streak" to failStreak,
            "rate_limited_until" to rateLimitedUntilSec,
            "dismissed_target" to dismissedTarget,
            "latest_meta" to latestMeta?.let { m ->
                linkedMapOf<String, Any?>(
                    "tag" to m.tag,
                    "release_url" to m.releaseUrl,
                    "release_notes" to m.releaseNotes,
                    "published_at" to m.publishedAt,
                    "apk_name" to m.apkName,
                    "apk_url" to m.apkUrl,
                    "apk_size" to m.apkSize,
                    "apk_sha256" to m.apkSha256,
                    "sha256sums_url" to m.sha256SumsUrl,
                    "sha256sums_size" to m.sha256SumsSize,
                    "rate_limited_meta" to m.rateLimitedMeta,
                )
            },
        )
    }

    private fun writeCachePayload(payload: LinkedHashMap<String, Any?>) {
        runCatching {
            PrivateFiles.atomicWriteUtf8(cacheFile, JsonCodec.encodePretty(payload))
        }
    }

    private fun snapshotLocked(
        bootId: String,
        liveBlocker: UpdateBlockStatus?,
        canInstallPerm: Boolean,
    ): LinkedHashMap<String, Any?> {
        val meta = latestMeta
        val updateAvail = meta != null && ReleaseVersion.isNewer(meta.tag, buildInfo.normalizedVersion)
        val isDismissed = updateAvail && dismissedTarget.isNotEmpty() && dismissedTarget == meta.tag
        val releasesOnly = buildInfo.isDebuggable ||
            signatureMismatchLocked ||
            (meta != null && (meta.rateLimitedMeta || meta.apkUrl.isEmpty()))
        val canAutoUpdate = updateAvail && !releasesOnly
        val canCancel = currentState == "downloading" || currentState == "verifying"

        val effState = if (pendingResumeInFlight && currentState == "available" && canInstallPerm) {
            "checking"
        } else {
            currentState
        }
        var effStage = if (effState == "checking" && pendingResumeInFlight) "" else currentStage
        var effStageLabel = if (effState == "checking" && pendingResumeInFlight) "Resuming update" else currentStageLabel
        var effBlockedReason = liveBlocker?.reason
        var effBlockedDetail = liveBlocker?.detail.orEmpty()
        var actionVal = "none"
        var actionLabelVal = ""

        if (updateAvail) {
            when {
                buildInfo.isDebuggable -> {
                    actionVal = "open_releases"
                    actionLabelVal = "Open Releases"
                    if (effBlockedReason == null) {
                        effBlockedReason = "debug_build"
                        effBlockedDetail = "Debug builds cannot auto-update. Open GitHub Releases instead."
                    }
                }
                signatureMismatchLocked -> {
                    actionVal = "open_releases"
                    actionLabelVal = "Open Releases"
                }
                meta.rateLimitedMeta || meta.apkUrl.isEmpty() -> {
                    actionVal = "open_releases"
                    actionLabelVal = "Open Releases"
                    if (effBlockedReason == null) {
                        effBlockedReason = "metadata_rate_limited"
                        effBlockedDetail = "GitHub API rate limit reached. Open Releases to download manually."
                    }
                }
                !canInstallPerm && currentState in setOf("available", "error") -> {
                    effStage = "awaiting_permission"
                    effStageLabel = "Allow installs from Sweepy in Settings"
                    actionVal = "open_settings"
                    actionLabelVal = "Open Settings"
                    if (effBlockedReason == null) {
                        effBlockedReason = "permission_required"
                        effBlockedDetail = "Allow Sweepy to install app updates in Android Settings."
                    }
                }
                currentState == "error" && retryable -> {
                    actionVal = "retry"
                    actionLabelVal = "Retry Update"
                }
                currentState == "error" -> {
                    actionVal = "open_releases"
                    actionLabelVal = "Open Releases"
                }
                currentState == "available" -> {
                    if (effStage == "awaiting_permission") {
                        effStage = ""
                        effStageLabel = ""
                    }
                    actionVal = "auto_update"
                    actionLabelVal = "Download & Install"
                }
                else -> {
                    actionVal = "auto_update"
                    actionLabelVal = "Download & Install"
                }
            }
        } else if (currentState == "error" && retryable) {
            actionVal = "retry"
            actionLabelVal = "Retry"
        }

        val nowMono = SystemClock.elapsedRealtime()
        val cooldownSec = if (lastManualCheckMonoMs > 0L) {
            val remMs = MANUAL_COOLDOWN_MS - (nowMono - lastManualCheckMonoMs)
            if (remMs > 0L) ((remMs + 999L) / 1000L).toInt() else 0
        } else {
            0
        }
        val nowSec = nowEpochSec()
        val retryAfterSec = if (rateLimitedUntilSec > nowSec) (rateLimitedUntilSec - nowSec).toInt() else 0

        val latestMap = if (updateAvail) {
            linkedMapOf<String, Any?>(
                "target_id" to meta.tag,
                "version" to ReleaseVersion.stripPrefix(meta.tag),
                "sha" to null,
                "short_sha" to null,
                "commits_behind" to 0,
                "label" to ReleaseVersion.normalizeLabel(meta.tag),
                "release_url" to meta.releaseUrl,
                "release_notes" to meta.releaseNotes,
                "published_at" to meta.publishedAt.ifEmpty { null },
            )
        } else {
            null
        }

        return buildCanonicalUpdateSnapshot(
            bootId = bootId,
            buildInfo = buildInfo,
            state = effState,
            stage = effStage,
            stageLabel = effStageLabel,
            seq = seq,
            userInitiated = userInitiated,
            updateAvailable = updateAvail,
            dismissed = isDismissed,
            canAutoUpdate = canAutoUpdate,
            canCancel = canCancel,
            action = actionVal,
            actionLabel = actionLabelVal,
            blockedReason = effBlockedReason,
            blockedDetail = effBlockedDetail,
            latest = latestMap,
            percent = progressPercent,
            bytesDownloaded = bytesDownloaded,
            bytesTotal = bytesTotal,
            errorCode = errorCode,
            errorDetail = errorDetail,
            retryable = retryable,
            retryAfterSec = retryAfterSec,
            notice = notice,
            checkedAt = checkedAtSec,
            nextCheckAt = nextCheckAtSec,
            manualCooldownSeconds = cooldownSec,
        )
    }

    companion object {
        private const val PREFS_NAME = "sweepy_update"
        private const val KEY_PENDING_AWAITING_PERM = "pending_awaiting_permission"
        private const val KEY_PENDING_TAG = "pending_tag"
        private const val KEY_PENDING_VER_CODE = "pending_version_code"
        private const val KEY_PENDING_APK_PATH = "pending_apk_path"
        private const val KEY_PENDING_SHA256 = "pending_sha256"
        private const val KEY_PENDING_CREATED_AT = "pending_created_at_ms"
        private const val KEY_ACTIVE_INSTALL_SESSION_ID = "active_install_session_id"
        private const val KEY_ACTIVE_INSTALL_SESSION_AT_MS = "active_install_session_at_ms"
        private const val PENDING_UPDATE_TTL_MS = 10L * 60L * 1000L
        private const val ACTIVE_SESSION_RECOVERY_TTL_MS = 2L * 60L * 1000L
        private const val STARTUP_CHECK_DELAY_MS = 2000L
        private const val MANUAL_COOLDOWN_MS = 30_000L
        private const val CHECK_TTL_SECONDS = 6L * 3600L
        private const val CHECK_JITTER_SECONDS = 1800L
        private const val MISSING_APK_RETRY_SECONDS = 15L * 60L
        private const val OFFLINE_BACKOFF_BASE_SECONDS = 15L * 60L
        private const val OEM_CANCEL_WATCHDOG_MS = 3500L
        private const val OEM_FINISH_FALLBACK_MS = 1200L
        private const val UPDATE_NOTIF_ID = 3902
    }
}

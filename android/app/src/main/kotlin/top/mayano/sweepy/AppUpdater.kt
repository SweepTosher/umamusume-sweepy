package top.mayano.sweepy

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.pm.PackageInfoCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import okhttp3.Call
import okhttp3.OkHttpClient
import top.mayano.sweepy.core.AppBuildInfo
import top.mayano.sweepy.core.JsonCodec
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
import top.mayano.sweepy.core.hexToBytes
import top.mayano.sweepy.core.sanitizeReleaseNotes
import top.mayano.sweepy.core.validateGitHubAssetUrl
import java.io.File
import java.io.FileInputStream
import java.lang.ref.WeakReference
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.PosixFilePermissions
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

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
        SweepyApplication.withRuntime(context, onFailure = finishOnce) { rt ->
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
) : UpdateService {
    override val buildInfo: AppBuildInfo = context.run {
        val info = if (Build.VERSION.SDK_INT >= 33) {
            packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0)
        }
        AppBuildInfo(
            versionName = requireNotNull(info.versionName),
            versionCode = PackageInfoCompat.getLongVersionCode(info),
            isDebuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0,
        )
    }
    private val appContext: Context = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val cacheFile: Path = runtimeDir.resolve("update_cache.json")
    private val updatesDir: File = File(appContext.cacheDir, "updates")
    private val partFile: File = File(updatesDir, "pending.apk.part")
    private val verifiedFile: File = File(updatesDir, "pending.apk")

    private val installs = InstallStore(appContext)
    private val transfer = ReleaseTransfer(appContext, buildInfo, baseHttp, partFile, ::updateDownloadProgress)

    private val updateStateLock = Any()
    private val updaterExecutor: ExecutorService = Executors.newSingleThreadExecutor { task ->
        Thread(task, "sweepy-updater").apply { isDaemon = true }
    }

    @Volatile private var boundEngine: SweepyEngine? = null
    @Volatile private var currentState: String = "idle"
    @Volatile private var closed: Boolean = false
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

    fun scheduleStartupCheck() {
        if (closed || isUpdateCheckDisabledByEnv()) return
        if (startupCheckScheduled) return
        startupCheckScheduled = true
        mainHandler.postDelayed({
            if (closed) return@postDelayed
            triggerBackgroundCheckIfDue()
        }, STARTUP_CHECK_DELAY_MS)
    }

    fun cleanupStartupStorage(protectedSessionIds: Set<Int> = emptySet()) {
        val pending = installs.pending()
        val persistedSession = installs.session()
        val nowMs = System.currentTimeMillis()
        val pendingValid = pending != null &&
            pending.awaitingPermission &&
            (nowMs - pending.createdAtMs) in 0L..PENDING_UPDATE_TTL_MS &&
            (pending.versionCode > buildInfo.versionCode ||
                (pending.tag.isNotEmpty() && ReleaseVersion.isNewer(pending.tag, buildInfo.normalizedVersion)))
        if (pending != null && !pendingValid) {
            installs.clearPending()
        }
        val persistedSessionValid = persistedSession != null &&
            (nowMs - persistedSession.second) in 0L..ACTIVE_SESSION_RECOVERY_TTL_MS
        if (persistedSession != null && !persistedSessionValid) {
            installs.clearSession()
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
        installs.save(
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
        installs.clearPending()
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

        val pending = installs.pending()
        if (pending != null && pending.awaitingPermission) {
            val ageMs = System.currentTimeMillis() - pending.createdAtMs
            val fresh = ageMs in 0L..PENDING_UPDATE_TTL_MS
            val stillNewer = pending.versionCode > buildInfo.versionCode ||
                (pending.tag.isNotEmpty() && ReleaseVersion.isNewer(pending.tag, buildInfo.normalizedVersion)) ||
                (pending.tag.isEmpty() && pending.versionCode == 0L)
            if (!fresh || !stillNewer) {
                updaterExecutor.execute { installs.clearPending() }
            } else if (!canInstallPackages()) {
                updaterExecutor.execute { installs.clearPending() }
                synchronized(updateStateLock) {
                    if (currentState == "available") {
                        currentStage = "awaiting_permission"
                        currentStageLabel = "Allow installs from Sweepy in Settings"
                        notice = "Allow 'Install unknown apps' to finish updating."
                        seq += 1
                    }
                }
            } else {
                val engine = boundEngine ?: return
                synchronized(updateStateLock) {
                    if (pendingResumeInFlight || currentState in UpdateConstants.APPLY_ACTIVE_STATES) return
                    pendingResumeInFlight = true
                    seq++
                }
                engine.afterInitialAuth {
                    if (!closed) updaterExecutor.execute { resumeAfterPermissionGranted(pending, engine) }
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
            triggerBackgroundCheckIfDue()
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
        synchronized(updateStateLock) {
            val coolingDown = force && userInitiated && currentState != "error" && lastManualCheckMonoMs > 0L &&
                nowMono - lastManualCheckMonoMs in 0L until MANUAL_COOLDOWN_MS
            val recent = !force && currentState != "idle" && nextCheckAtSec?.let { nowSec < it } == true
            val queued = !coolingDown && !recent && scheduleCheck(force, userInitiated)
            if (queued && force && userInitiated) lastManualCheckMonoMs = nowMono
            val snap = snapshotLocked(bootId, liveBlocker, canInstallPerm)
            return UpdateActionResponse(if (queued) 202 else 200, linkedMapOf("ok" to true, "update" to snap))
        }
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

        val availBytes = transfer.availableCacheBytes()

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
                        "detail" to transfer.formatRequiredMbMessage(requiredBytes),
                        "update" to snapshotLocked(bootId, null, canInstall),
                    ),
                )
            }
            currentState = "downloading"
            currentStage = ""
            currentStageLabel = "Downloading update"
            userInitiated = true
            transfer.begin()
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
        pendingMarkerToWrite?.let { installs.save(it) }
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
            callToCancel = transfer.cancel()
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
            transfer.cancel()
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
        val persistedMatch = installs.session()?.first == sessionId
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
                    installs.clearSession()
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
                installs.clearSession()
                updaterExecutor.execute {
                    installs.clearPending()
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
                installs.clearSession()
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
                installs.clearSession()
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
                installs.clearSession()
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
                installs.clearSession()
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
                installs.clearSession()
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
        installs.clearSession()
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

    private fun resumeAfterPermissionGranted(pending: PendingUpdateMarker, engine: SweepyEngine) {
        try {
            if (closed || installs.pending() != pending) return
            val needsCheck = synchronized(updateStateLock) {
                if (currentState in UpdateConstants.APPLY_ACTIVE_STATES) return
                val meta = latestMeta
                meta == null || meta.apkUrl.isEmpty() || meta.rateLimitedMeta ||
                    (pending.tag.isNotEmpty() && meta.tag != pending.tag)
            }
            if (needsCheck) runCheckWorker(force = true, userInitiated = true)
            if (closed || installs.pending() != pending) return
            val target = synchronized(updateStateLock) { latestMeta }
            if (target == null || target.rateLimitedMeta || target.apkUrl.isEmpty() ||
                (pending.tag.isNotEmpty() && target.tag != pending.tag) ||
                !ReleaseVersion.isNewer(target.tag, buildInfo.normalizedVersion)
            ) {
                installs.clearPending()
                return
            }
            val result = engine.applyUpdate(expectedTarget = target.tag, waitForSession = true)
            if (result.payload["error"] != "permission_required") installs.clearPending()
        } finally {
            synchronized(updateStateLock) {
                pendingResumeInFlight = false
                seq++
            }
        }
    }

    private fun triggerBackgroundCheckIfDue() {
        if (closed) return
        synchronized(updateStateLock) {
            if (nextCheckAtSec?.let { nowEpochSec() < it } == true) return
            scheduleCheck(force = false, userInitiated = false)
        }
    }

    private fun scheduleCheck(force: Boolean, userInitiated: Boolean): Boolean {
        if (closed || pendingResumeInFlight || checkInFlight || currentState in UpdateConstants.APPLY_ACTIVE_STATES) return false
        checkInFlight = true
        this.userInitiated = userInitiated
        transition("checking", label = "Checking for updates")
        updaterExecutor.execute { runCheckWorker(force, userInitiated) }
        return true
    }

    private fun runCheckWorker(force: Boolean, userInitiated: Boolean) {
        val now = nowEpochSec()
        try {
            val tag = transfer.latestTag()?.takeIf { ReleaseVersion.isNewer(it, buildInfo.normalizedVersion) }
            val cached = synchronized(updateStateLock) {
                latestMeta?.takeIf { it.tag == tag && !force && !it.rateLimitedMeta && it.apkUrl.isNotEmpty() }
            }
            val limitedUntil = synchronized(updateStateLock) { rateLimitedUntilSec }
            val result = when {
                tag == null -> null
                cached != null -> ReleaseTransfer.Metadata.Ready(cached)
                !force && now < limitedUntil -> ReleaseTransfer.Metadata.RateLimited(limitedUntil)
                else -> transfer.metadata(tag, now)
            }
            val payload = synchronized(updateStateLock) {
                val cooldown = (result as? ReleaseTransfer.Metadata.RateLimited)?.resetAtSec
                latestMeta = when (result) {
                    is ReleaseTransfer.Metadata.Ready -> result.meta
                    is ReleaseTransfer.Metadata.RateLimited -> CachedReleaseMeta(
                        requireNotNull(tag), buildSafeReleaseUrl(tag), "", "", "", "", 0L, null, null, 0L, true,
                    )
                    else -> null
                }
                if (result is ReleaseTransfer.Metadata.Ready && cached == null) signatureMismatchLocked = false
                rateLimitedUntilSec = cooldown ?: 0L
                checkedAtSec = now
                nextCheckAtSec = when {
                    cooldown != null -> maxOf(cooldown, now + 60L)
                    result is ReleaseTransfer.Metadata.NoApkYet -> now + MISSING_APK_RETRY_SECONDS
                    else -> now + CHECK_TTL_SECONDS + Random.nextLong(CHECK_JITTER_SECONDS)
                }
                failStreak = 0
                transition(if (latestMeta == null) "up_to_date" else "available")
                buildCachePayloadLocked()
            }
            writeCachePayload(payload)
        } catch (exc: Exception) {
            val cachePayload = synchronized(updateStateLock) {
                val backoff = minOf(CHECK_TTL_SECONDS, OFFLINE_BACKOFF_BASE_SECONDS * (1L shl minOf(failStreak++, 5)))
                checkedAtSec = now
                nextCheckAtSec = now + backoff
                this.userInitiated = userInitiated
                transition("error")
                errorCode = (exc as? UpdateStageException)?.code ?: "network_error"
                errorDetail = (exc as? UpdateStageException)?.userDetail ?: "Could not check for updates. Check your connection and retry."
                retryable = true
                buildCachePayloadLocked()
            }
            writeCachePayload(cachePayload)
        } finally {
            synchronized(updateStateLock) { checkInFlight = false }
        }
    }

    private fun transition(state: String, stage: String = "", label: String = "") {
        currentState = state
        currentStage = stage
        currentStageLabel = label
        errorCode = null
        errorDetail = ""
        retryable = false
        notice = ""
        seq++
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
                        transfer.verifyApkFile(verifiedFile, meta, expectedSize = cachedSize, checkCancel = true)
                    }.getOrNull()
                }
                if (verified == null) {
                    if (transfer.cancelled || closed) throw DownloadCanceledException()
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
                val downloadedSize = transfer.downloadApkWithRetry(meta)
                if (transfer.cancelled || closed) throw DownloadCanceledException()

                synchronized(updateStateLock) {
                    currentState = "verifying"
                    currentStage = ""
                    currentStageLabel = "Verifying update package"
                    progressPercent = 100
                    seq += 1
                }

                verified = transfer.verifyApkFile(partFile, meta, expectedSize = downloadedSize, checkCancel = true)
                if (transfer.cancelled || closed) throw DownloadCanceledException()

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
                installs.save(
                    PendingUpdateMarker(
                        awaitingPermission = true,
                        tag = meta.tag,
                        versionCode = verified.versionCode,
                        apkPath = verifiedFile.absolutePath,
                        sha256 = bytesToHex(verified.sha256),
                        createdAtMs = System.currentTimeMillis(),
                    ), sync = true,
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

            if (transfer.cancelled || closed) throw DownloadCanceledException()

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
            installs.recordSession(sessionId)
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
            installs.clearSession()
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

    private fun canInstallPackages(): Boolean = runCatching {
        appContext.packageManager.canRequestPackageInstalls()
    }.getOrDefault(false)

    private fun nowEpochSec(): Long = System.currentTimeMillis() / 1000L

    private fun isUpdateCheckDisabledByEnv(): Boolean =
        System.getenv("SWEEPY_NO_UPDATE_CHECK")?.trim()?.lowercase() in setOf("1", "true", "yes", "on")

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

package top.mayano.sweepy

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import top.mayano.sweepy.core.JsonCodec

class SweepyForegroundService : Service() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var wakeLock: PowerManager.WakeLock? = null
    private var lastStartId: Int = 0
    private var activeForeground: Boolean = false

    private val refreshTick = object : Runnable {
        override fun run() {
            val runtime = SweepyApplication.runtimeIfReady(this@SweepyForegroundService)
            if (runtime == null || !runtime.engine.automationRunning) {
                if (pendingStarts == 0) shutdownService()
                return
            }
            ensureWakeLock()
            getSystemService(NotificationManager::class.java)
                ?.notify(NOTIF_ID, buildNotification(runtime))
            mainHandler.postDelayed(this, TICK_INTERVAL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        runningInstance = this
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStartId = startId
        if (intent?.getBooleanExtra(EXTRA_FGS, false) == true && pendingStarts > 0) {
            pendingStarts -= 1
        }
        val runtime = SweepyApplication.runtimeIfReady(this)
        if (runtime == null || !runtime.engine.automationRunning) {
            shutdownService()
            return START_NOT_STICKY
        }
        try {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                buildNotification(runtime),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
            activeForeground = true
            runningInstance = this
        } catch (_: Exception) {
            warnBackgroundUnavailable(this)
            shutdownService()
            return START_NOT_STICKY
        }

        when (intent?.action) {
            ACTION_STOP_DAILIES -> runtime.ioExecutor.execute {
                runCatching { runtime.engine.stopDailyRaces() }
                syncState(applicationContext)
            }
            ACTION_STOP_RUN -> runtime.ioExecutor.execute {
                if (runtime.engine.runner.running) runCatching { runtime.engine.stopRunner() }
                syncState(applicationContext)
            }
        }

        if (!runtime.engine.automationRunning) {
            if (pendingStarts == 0) shutdownService()
            return START_NOT_STICKY
        }

        ensureWakeLock()
        mainHandler.removeCallbacks(refreshTick)
        mainHandler.postDelayed(refreshTick, TICK_INTERVAL_MS)
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        val runtime = SweepyApplication.runtimeIfReady(this)
        if (runtime != null) {
            runtime.ioExecutor.execute {
                runCatching { runtime.engine.stopDailyRaces() }
                runCatching { runtime.engine.stopRunner() }
            }
        }
        shutdownService()
    }

    override fun onDestroy() {
        activeForeground = false
        if (runningInstance === this) runningInstance = null
        mainHandler.removeCallbacks(refreshTick)
        releaseWakeLock()
        super.onDestroy()
    }

    private fun refreshNow() {
        val runtime = SweepyApplication.runtimeIfReady(this)
        if (runtime == null || !runtime.engine.automationRunning) {
            if (pendingStarts == 0) shutdownService()
            return
        }
        ensureWakeLock()
        getSystemService(NotificationManager::class.java)
            ?.notify(NOTIF_ID, buildNotification(runtime))
        mainHandler.removeCallbacks(refreshTick)
        mainHandler.postDelayed(refreshTick, TICK_INTERVAL_MS)
    }

    private fun ensureWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sweepy:career").apply {
            setReferenceCounted(false)
            acquire(WAKELOCK_TIMEOUT_MS)
        }
    }

    private fun releaseWakeLock() {
        val held = wakeLock ?: return
        wakeLock = null
        if (held.isHeld) held.release()
    }

    private fun shutdownService() {
        activeForeground = false
        if (runningInstance === this) runningInstance = null
        mainHandler.removeCallbacks(refreshTick)
        releaseWakeLock()
        runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
        if (lastStartId > 0) stopSelf(lastStartId) else stopSelf()
    }

    private fun buildNotification(runtime: SweepyRuntime): Notification {
        val daily = runtime.engine.activeDailyStatus()
        val snap = daily ?: runtime.engine.runner.snapshot()
        val turn = JsonCodec.asInt(snap["turn"], 0)
        val lastAction = (snap["last_action"] as? String).orEmpty().ifBlank { "Starting…" }
        val stats = JsonCodec.asMap(snap["stats"])
        val spd = JsonCodec.asInt(stats?.get("speed"), 0)
        val wit = JsonCodec.asInt(stats?.get("wit"), 0)

        val loopOn = JsonCodec.asBool(snap["loop_enabled"], false)
        val loopRun = JsonCodec.asInt(snap["loop_run_index"], 1)
        val loopPhase = (snap["loop_phase"] as? String).orEmpty()
        val title = when {
            daily != null -> "Dailies"
            loopOn && loopPhase == "resting" -> "Auto-loop · Resting"
            loopOn && loopPhase == "waiting_tp" -> "Auto-loop · Waiting TP"
            loopOn && turn > 0 -> "Run $loopRun · Turn $turn/78"
            turn > 0 -> "Turn $turn/78"
            else -> "Career running"
        }
        val body = if (turn > 0 && (spd > 0 || wit > 0)) {
            "$lastAction · SPD $spd · WIT $wit"
        } else {
            lastAction
        }

        val openIntent = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val openPending = PendingIntent.getActivity(this, 0, openIntent, PENDING_FLAGS)

        val stopIntent = Intent(this, SweepyForegroundService::class.java)
            .setAction(if (daily != null) ACTION_STOP_DAILIES else ACTION_STOP_RUN)
        val stopPending = PendingIntent.getService(this, 1, stopIntent, PENDING_FLAGS)

        return NotificationCompat.Builder(this, SweepyApplication.NOTIF_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sweepy)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(openPending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .addAction(0, getString(R.string.notif_stop_action), stopPending)
            .build()
    }

    companion object {
        private const val NOTIF_ID = 3901
        private const val TICK_INTERVAL_MS = 2500L
        private const val WAKELOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L
        private const val ACTION_STOP_DAILIES = "top.mayano.sweepy.action.STOP_DAILIES"
        private const val ACTION_STOP_RUN = "top.mayano.sweepy.action.STOP_RUN"
        private const val EXTRA_FGS = "top.mayano.sweepy.extra.FGS"
        private const val PENDING_FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        private val mainLooperHandler = Handler(Looper.getMainLooper())
        private var pendingStarts: Int = 0
        private var runningInstance: SweepyForegroundService? = null

        private fun warnBackgroundUnavailable(context: Context) {
            android.widget.Toast.makeText(context, R.string.background_unavailable, android.widget.Toast.LENGTH_LONG).show()
        }

        fun syncState(context: Context) {
            val appCtx = context.applicationContext
            if (Looper.myLooper() != Looper.getMainLooper()) {
                mainLooperHandler.post { syncState(appCtx) }
                return
            }
            val runtime = SweepyApplication.runtimeIfReady(appCtx) ?: return
            val active = runtime.engine.automationRunning
            if (active) {
                val running = runningInstance
                if (running != null && running.activeForeground && pendingStarts == 0) {
                    running.refreshNow()
                    return
                }
                if (pendingStarts > 0) return
                val intent = Intent(appCtx, SweepyForegroundService::class.java).putExtra(EXTRA_FGS, true)
                try {
                    ContextCompat.startForegroundService(appCtx, intent)
                    pendingStarts += 1
                } catch (_: Exception) {
                    warnBackgroundUnavailable(appCtx)
                }
            } else {
                if (pendingStarts > 0) return
                runningInstance?.shutdownService()
            }
        }
    }
}

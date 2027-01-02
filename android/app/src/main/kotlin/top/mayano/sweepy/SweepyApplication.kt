package top.mayano.sweepy

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.res.AssetManager
import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import top.mayano.sweepy.core.AssetSource
import top.mayano.sweepy.core.AppApi
import top.mayano.sweepy.core.CatalogStore
import top.mayano.sweepy.core.RuntimeStore
import top.mayano.sweepy.core.SweepyEngine
import java.io.Closeable
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

private class AssetManagerSource(private val assets: AssetManager) : AssetSource {
    override fun readBytes(relativePath: String): ByteArray? = try {
        assets.open(relativePath.trimStart('/')).use { it.readBytes() }
    } catch (_: java.io.FileNotFoundException) {
        null
    }
}

data class PendingExport(
    val name: String,
    val bytes: ByteArray,
)

class SweepyRuntime(
    private val appContext: Context,
    private val protectedInstallSessionsProvider: () -> Set<Int> = { emptySet() },
    private val onAutomationStarted: () -> Unit = {},
) : Closeable {
    val store = RuntimeStore(appContext.filesDir.toPath().resolve("uma_runtime"))
    val ioExecutor: ExecutorService = Executors.newFixedThreadPool(4) { task ->
        Thread(task, "sweepy-io").apply { isDaemon = true }
    }
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    @Volatile var pendingExport: PendingExport? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    val signInExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    val updater: AndroidAppUpdater = AndroidAppUpdater(appContext, store.runtimeDir, http)
    private val engineRef = AtomicReference<SweepyEngine?>(null)
    private val bundledAssets: AssetSource = AssetManagerSource(appContext.assets)
    val catalogStore: CatalogStore = CatalogStore(
        catalogDir = appContext.filesDir.toPath().resolve("catalog"),
        bundledAssets = bundledAssets,
        http = http,
        apiUrlProvider = { store.loadSettings().apiUrl },
        isBusyProvider = { engineRef.get()?.isCatalogSwapBusy() ?: true },
        onActivated = { engineRef.get()?.onCatalogActivated() },
        autoCheck = true,
    )
    val engine: SweepyEngine = SweepyEngine(
        store = store,
        assets = bundledAssets,
        http = http,
        updateService = updater,
        catalogStore = catalogStore,
    ) { active ->
        mainHandler.post {
            SweepyForegroundService.syncState(appContext)
            if (active) {
                onAutomationStarted()
            }
        }
    }.also { engineRef.set(it) }
    val api = AppApi(engine)

    init {
        updater.bindEngine(engine)
        updater.cleanupStartupStorage(protectedInstallSessionsProvider())
        updater.scheduleStartupCheck()
    }

    override fun close() {
        engine.close()
        signInExecutor.shutdownNow()
        ioExecutor.shutdownNow()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }
}

class SweepyApplication : Application() {
    private var initialization: CompletableFuture<SweepyRuntime>? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val warmupExecutor: ExecutorService = Executors.newSingleThreadExecutor { task ->
        Thread(task, "sweepy-warmup").apply { isDaemon = true }
    }
    private val incomingInstallSessions = ConcurrentHashMap.newKeySet<Int>()
    private var automationStartedOwner: Any? = null
    private var automationStartedHandler: (() -> Unit)? = null

    @Synchronized
    private fun startRuntime(): CompletableFuture<SweepyRuntime> {
        initialization?.let { return it }
        val task = CompletableFuture.supplyAsync({
            SweepyRuntime(applicationContext, ::protectedInstallSessionIds) { automationStartedHandler?.invoke() }
        }, warmupExecutor)
        initialization = task
        return task
    }

    @Synchronized
    fun runtimeIfReady(): SweepyRuntime? {
        val task = initialization ?: return null
        return if (task.isCompletedExceptionally) null else task.getNow(null)
    }

    @Synchronized
    fun retryStartup() {
        if (initialization?.isCompletedExceptionally == true) initialization = null
    }

    private fun withRuntime(onFailure: () -> Unit, onReady: (SweepyRuntime) -> Unit) {
        startRuntime().whenComplete { runtime, failure ->
            mainHandler.post {
                if (failure == null) onReady(runtime) else onFailure()
            }
        }
    }

    fun protectInstallSession(sessionId: Int) {
        if (sessionId >= 0) incomingInstallSessions.add(sessionId)
    }

    fun unprotectInstallSession(sessionId: Int) {
        if (sessionId >= 0) incomingInstallSessions.remove(sessionId)
    }

    fun protectedInstallSessionIds(): Set<Int> = HashSet(incomingInstallSessions)

    fun setAutomationStartedHandler(owner: Any, handler: () -> Unit) {
        automationStartedOwner = owner
        automationStartedHandler = handler
    }

    fun clearAutomationStartedHandler(owner: Any) {
        if (automationStartedOwner === owner) {
            automationStartedOwner = null
            automationStartedHandler = null
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startRuntime()
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(NOTIF_CHANNEL_ID) == null) {
            val channel = NotificationChannel(
                NOTIF_CHANNEL_ID,
                getString(R.string.notif_channel_name),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = getString(R.string.notif_channel_desc)
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
        if (manager.getNotificationChannel(UPDATE_NOTIF_CHANNEL_ID) == null) {
            val updateChannel = NotificationChannel(
                UPDATE_NOTIF_CHANNEL_ID,
                "Updates",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Notifies when an app update is ready to install."
                setShowBadge(true)
            }
            manager.createNotificationChannel(updateChannel)
        }
    }

    companion object {
        const val NOTIF_CHANNEL_ID = "sweepy_career"
        const val UPDATE_NOTIF_CHANNEL_ID = "sweepy_updates"

        private fun app(context: Context): SweepyApplication =
            context.applicationContext as SweepyApplication

        fun runtimeIfReady(context: Context): SweepyRuntime? = app(context).runtimeIfReady()

        fun retryStartup(context: Context) = app(context).retryStartup()

        fun withRuntime(context: Context, onFailure: () -> Unit = {}, onReady: (SweepyRuntime) -> Unit) =
            app(context).withRuntime(onFailure, onReady)

        fun protectInstallSession(context: Context, sessionId: Int) =
            app(context).protectInstallSession(sessionId)

        fun unprotectInstallSession(context: Context, sessionId: Int) =
            app(context).unprotectInstallSession(sessionId)

        fun setAutomationStartedHandler(context: Context, owner: Any, handler: () -> Unit) =
            app(context).setAutomationStartedHandler(owner, handler)

        fun clearAutomationStartedHandler(context: Context, owner: Any) =
            app(context).clearAutomationStartedHandler(owner)
    }
}

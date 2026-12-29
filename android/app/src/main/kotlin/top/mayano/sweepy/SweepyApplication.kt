package top.mayano.sweepy

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.res.AssetManager
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import okhttp3.OkHttpClient
import top.mayano.sweepy.core.AssetSource
import top.mayano.sweepy.core.LocalHttpServer
import top.mayano.sweepy.core.RuntimeStore
import top.mayano.sweepy.core.SweepyEngine
import java.io.Closeable
import java.net.BindException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private class AssetManagerSource(private val assets: AssetManager) : AssetSource {
    private val cache = object : LruCache<String, ByteArray>(16 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray): Int = value.size
    }

    override fun readBytes(relativePath: String): ByteArray? {
        val clean = relativePath.trimStart('/')
        cache.get(clean)?.let { return it }
        val bytes = runCatching {
            assets.open(clean).use { it.readBytes() }
        }.getOrNull() ?: return null
        if (bytes.size <= 2 * 1024 * 1024) {
            cache.put(clean, bytes)
        }
        return bytes
    }
}

data class PendingExport(
    val name: String,
    val bytes: ByteArray,
)

class SweepyRuntime(
    private val appContext: Context,
    private val onAutomationStarted: () -> Unit = {},
) : Closeable {
    val store = RuntimeStore(appContext.filesDir.toPath().resolve("uma_runtime"))
    val ioExecutor: ExecutorService = Executors.newCachedThreadPool { task ->
        Thread(task, "sweepy-io").apply { isDaemon = true }
    }
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    @Volatile var pendingExport: PendingExport? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    val engine: SweepyEngine = SweepyEngine(store, AssetManagerSource(appContext.assets), http) { active ->
        mainHandler.post {
            SweepyForegroundService.syncState(appContext)
            if (active) {
                onAutomationStarted()
            }
        }
    }
    val server: LocalHttpServer = try {
        LocalHttpServer(engine, requestedPort = PREFERRED_LOCAL_PORT)
    } catch (_: BindException) {
        LocalHttpServer(engine, requestedPort = 0)
    }

    override fun close() {
        runCatching { server.close() }
        runCatching { engine.close() }
        ioExecutor.shutdownNow()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    companion object {
        const val PREFERRED_LOCAL_PORT = 18765
    }
}

class SweepyApplication : Application() {
    private val initLock = Any()
    private val callbackLock = Any()
    @Volatile private var runtimeInstance: SweepyRuntime? = null
    private val warmupScheduled = AtomicBoolean(false)
    private val readyCallbacks = ArrayDeque<(SweepyRuntime) -> Unit>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val warmupExecutor: ExecutorService = Executors.newSingleThreadExecutor { task ->
        Thread(task, "sweepy-warmup").apply { isDaemon = true }
    }
    private var automationStartedOwner: Any? = null
    private var automationStartedHandler: (() -> Unit)? = null

    val runtime: SweepyRuntime
        get() = getOrCreateRuntime()

    fun runtimeIfReady(): SweepyRuntime? = runtimeInstance

    fun ensureRuntimeAsync() {
        if (runtimeInstance != null) return
        if (warmupScheduled.compareAndSet(false, true)) {
            warmupExecutor.execute {
                runCatching { getOrCreateRuntime() }.onFailure {
                    warmupScheduled.set(false)
                }
            }
        }
    }

    fun withRuntime(onReady: (SweepyRuntime) -> Unit) {
        val immediate = runtimeInstance
        if (immediate != null) {
            postToMain { onReady(immediate) }
            return
        }
        val resolved: SweepyRuntime? = synchronized(callbackLock) {
            val current = runtimeInstance
            if (current != null) {
                current
            } else {
                readyCallbacks.addLast(onReady)
                null
            }
        }
        if (resolved != null) {
            postToMain { onReady(resolved) }
        } else {
            ensureRuntimeAsync()
        }
    }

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
        ensureRuntimeAsync()
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(NOTIF_CHANNEL_ID) != null) return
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

    private fun getOrCreateRuntime(): SweepyRuntime {
        runtimeInstance?.let { return it }
        return synchronized(initLock) {
            runtimeInstance ?: SweepyRuntime(applicationContext) {
                notifyAutomationStarted()
            }.also { built ->
                val pending = synchronized(callbackLock) {
                    runtimeInstance = built
                    val copy = readyCallbacks.toList()
                    readyCallbacks.clear()
                    copy
                }
                if (pending.isNotEmpty()) {
                    mainHandler.post {
                        for (cb in pending) {
                            cb(built)
                        }
                    }
                }
            }
        }
    }

    private fun notifyAutomationStarted() {
        postToMain {
            automationStartedHandler?.invoke()
        }
    }

    private fun postToMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post(block)
        }
    }

    companion object {
        const val NOTIF_CHANNEL_ID = "sweepy_career"

        private fun app(context: Context): SweepyApplication =
            context.applicationContext as SweepyApplication

        fun runtime(context: Context): SweepyRuntime = app(context).runtime

        fun runtimeIfReady(context: Context): SweepyRuntime? = app(context).runtimeIfReady()

        fun ensureRuntimeAsync(context: Context) = app(context).ensureRuntimeAsync()

        fun withRuntime(context: Context, onReady: (SweepyRuntime) -> Unit) =
            app(context).withRuntime(onReady)

        fun setAutomationStartedHandler(context: Context, owner: Any, handler: () -> Unit) =
            app(context).setAutomationStartedHandler(owner, handler)

        fun clearAutomationStartedHandler(context: Context, owner: Any) =
            app(context).clearAutomationStartedHandler(owner)
    }
}

package top.mayano.sweepy

import android.content.Context

internal data class PendingUpdateMarker(
    val awaitingPermission: Boolean,
    val tag: String,
    val versionCode: Long,
    val apkPath: String,
    val sha256: String,
    val createdAtMs: Long,
)

internal class InstallStore(context: Context) {
    private val prefs = context.getSharedPreferences("sweepy_update", Context.MODE_PRIVATE)

    fun session(): Pair<Int, Long>? {
        val id = prefs.getInt("active_install_session_id", -1)
        val time = prefs.getLong("active_install_session_at_ms", 0L)
        return if (id >= 0 && time > 0) id to time else null
    }

    fun recordSession(id: Int) {
        check(prefs.edit().putInt("active_install_session_id", id)
            .putLong("active_install_session_at_ms", System.currentTimeMillis()).commit())
    }

    fun clearSession() {
        prefs.edit().remove("active_install_session_id").remove("active_install_session_at_ms").apply()
    }

    fun pending(): PendingUpdateMarker? {
        val created = prefs.getLong("pending_created_at_ms", 0L)
        if (created <= 0) return null
        return PendingUpdateMarker(
            prefs.getBoolean("pending_awaiting_permission", false),
            prefs.getString("pending_tag", "").orEmpty(),
            prefs.getLong("pending_version_code", 0L),
            prefs.getString("pending_apk_path", "").orEmpty(),
            prefs.getString("pending_sha256", "").orEmpty(),
            created,
        )
    }

    fun save(marker: PendingUpdateMarker, sync: Boolean = false) {
        val change = prefs.edit()
            .putBoolean("pending_awaiting_permission", marker.awaitingPermission)
            .putString("pending_tag", marker.tag)
            .putLong("pending_version_code", marker.versionCode)
            .putString("pending_apk_path", marker.apkPath)
            .putString("pending_sha256", marker.sha256)
            .putLong("pending_created_at_ms", marker.createdAtMs)
        if (sync) check(change.commit()) else change.apply()
    }

    fun clearPending() {
        prefs.edit().remove("pending_awaiting_permission").remove("pending_tag")
            .remove("pending_version_code").remove("pending_apk_path").remove("pending_sha256")
            .remove("pending_created_at_ms").apply()
    }
}

package top.mayano.sweepy.core

import okhttp3.OkHttpClient

internal class SteamSignIn(private val store: RuntimeStore, private val http: OkHttpClient) {
    private sealed class Attempt(val provider: SteamTicketProvider) {
        class Challenge(provider: SteamTicketProvider) : Attempt(provider) {
            var prompt: Map<String, Any?> = emptyMap()
        }
        class Approved(provider: SteamTicketProvider) : Attempt(provider)
    }

    @Volatile private var current: Attempt? = null
    val waitingForApproval get() = current is Attempt.Challenge
    val approved get() = (current as? Attempt.Approved)?.provider

    fun resume(): Map<String, Any?>? = when (val attempt = current) {
        is Attempt.Approved -> approval()
        is Attempt.Challenge -> attempt.prompt
        null -> null
    }

    fun cancel() {
        val old = current
        current = null
        old?.provider?.close()
    }

    fun connected() {
        current = null
    }

    fun start(body: Map<String, Any?>?): Map<String, Any?> {
        cancel()
        val provider = SteamTicketProvider(store, http)
        val next = Attempt.Challenge(provider)
        current = next
        try {
            if (body == null) {
                return accept(next, provider.startQrSession() - "client_id")
            }
            return accept(next, provider.startCredentialsSession(
                body["username"]?.toString().orEmpty(), body["password"]?.toString().orEmpty(),
            ))
        } catch (failure: Throwable) {
            cancel()
            throw failure
        }
    }

    fun advance(guard: Map<String, Any?>?): Map<String, Any?> {
        if (guard != null && current == null) throw IllegalStateException("Steam login session expired. Sign in again")
        val pending = current as? Attempt.Challenge
            ?: return if (approved != null) approval() else mapOf("ok" to true, "status" to "expired")
        val result = try {
            if (guard == null) pending.provider.pollQrSession()
            else pending.provider.submitSteamGuardCode(
                guard["code"]?.toString().orEmpty(), JsonCodec.asLongOrNull(guard["code_type"])?.toInt(),
            )
        } catch (failure: SteamTicketException) {
            if (failure.resultCode == SteamTicketProvider.ERESULT_EXPIRED) cancel()
            throw failure
        }
        if (guard != null && result["status"] == "pending") {
            pending.prompt = pending.prompt + ("code_submitted" to true)
        }
        return accept(pending, result)
    }

    private fun approval() = mapOf("ok" to true, "status" to "steam_approved", "logged_in" to false)

    private fun accept(pending: Attempt.Challenge, result: Map<String, Any?>): Map<String, Any?> {
        when (result["status"]) {
            "approved" -> {
                current = Attempt.Approved(pending.provider)
                return approval()
            }
            "rejected", "expired", "error", "cancelled" -> cancel()
        }
        val fields = result.toMutableMap()
        fields["ok"] = true
        val url = result["challenge_url"] as? String
        if (!url.isNullOrEmpty() && url != pending.prompt["challenge_url"]) {
            fields["qr_svg"] = QrSvg.renderQrSvg(url)
            pending.prompt = fields + ("status" to "qr_pending")
        } else if (result["status"] == "guard_required") {
            pending.prompt = fields - "steam_id"
        }
        return fields
    }
}

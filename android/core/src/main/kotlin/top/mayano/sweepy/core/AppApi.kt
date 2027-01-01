package top.mayano.sweepy.core

import okhttp3.Call

data class ApiReply(val status: Int, val body: Map<String, Any?>) {
    constructor(body: Map<String, Any?>) : this(200, body)

    companion object {
        fun error(status: Int, error: String, detail: String = error) =
            ApiReply(status, mapOf("ok" to false, "error" to error, "detail" to detail))
    }
}

class AppApi(private val engine: SweepyEngine) {
    fun request(
        method: String,
        path: String,
        body: Map<String, Any?> = emptyMap(),
        fresh: Boolean = false,
        onCall: (Call) -> Unit = {},
        onEvent: (String) -> Unit = {},
    ): ApiReply = try {
        when {
            method == "GET" -> read(path, fresh)
            method != "POST" -> ApiReply.error(405, "Unsupported method")
            path.startsWith("/api/auth/") -> authenticate(path, body)
            path.startsWith("/api/update/") -> update(path, body)
            path == "/api/uql/translate" || path == "/api/uql/stream" ->
                engine.uql.translate(body, path.endsWith("/stream"), onCall, onEvent)
            else -> write(path, body)
        }
    } catch (e: UpdateBusyException) {
        ApiReply.error(409, e.code, e.message ?: "Wait for the update to finish.")
    } catch (e: CareerBusyException) {
        ApiReply.error(409, "career_running", e.message ?: "Paused while a career is running")
    } catch (e: ModeSealedException) {
        ApiReply.error(403, "mode_sealed", e.message ?: "Mode is not available")
    } catch (e: StateRecoveryException) {
        ApiReply.error(if (e.code == 429) 429 else 400, e.message ?: "Request failed")
    } catch (e: BrainApiException) {
        ApiReply.error(502, e.message ?: "Brain error")
    } catch (e: Exception) {
        ApiReply.error(400, e.message ?: "Request failed")
    }

    private fun read(path: String, fresh: Boolean): ApiReply = with(engine) {
        val result = when (path) {
            "/api/health" -> healthPayload()
            "/api/update" -> updateStatusPayload()
            "/api/session" -> sessionPayload(refresh = fresh)
            "/api/account/summary" -> accountSummary(refresh = fresh)
            "/api/utilities/veterans" -> veteranRoster(refresh = fresh)
            "/api/utilities/dailies" -> dailiesStatus()
            "/api/skills/meta" -> skillMetaPayload()
            "/api/career/runner" -> runnerStatus()
            "/api/career/final-turn-export" -> finalTurnExport()
            "/api/export/veterans" -> veteransExport(refresh = fresh)
            else -> return ApiReply.error(404, "Unknown route")
        }
        ApiReply(result)
    }

    private fun write(path: String, body: Map<String, Any?>): ApiReply = with(engine) {
        val result = when (path) {
            "/api/config/brain" -> configureBrain(body)
            "/api/logout" -> logout()
            "/api/settings/turn-delay" -> setTurnDelay(body)
            "/api/settings/mode" -> setModeSelection(body)
            "/api/settings/cm" -> setCmConfig(body)
            "/api/settings/parent" -> setParentConfig(body)
            "/api/settings/score" -> setScoreConfig(body)
            "/api/settings/loop" -> setLoopConfig(body)
            "/api/career/runner/burn_clocks" -> setBurnClocks(body)
            "/api/career/run" -> startCareerRun(body)
            "/api/career/runner/stop" -> stopRunner()
            "/api/utilities/veterans/transfer" -> transferVeterans(body)
            "/api/utilities/dailies/config" -> {
                requireNotInstallCritical()
                mapOf("ok" to true, "dailies_config" to store.setDailyConfig(body))
            }
            "/api/utilities/dailies/run" -> startDailyRaces(body)
            "/api/utilities/dailies/stop" -> {
                stopDailyRaces()
                mapOf("ok" to true, "dailies" to dailyRaces.snapshot())
            }
            else -> return ApiReply.error(404, "Unknown route")
        }
        ApiReply(result)
    }

    private fun authenticate(path: String, body: Map<String, Any?>): ApiReply = with(engine) {
        if (automationRunning) throw CareerBusyException("Finish or stop the active run before changing accounts")
        val result = if (path == "/api/auth/restore") restoreSession()
            else engine.authenticate(path.removePrefix("/api/auth/"), body)
        val status = when {
            result["error"] == "steam_unavailable" -> 503
            result["ok"] == false -> 400
            else -> 200
        }
        ApiReply(status, result)
    }

    private fun update(path: String, body: Map<String, Any?>): ApiReply = with(engine) {
        val result = when (path) {
            "/api/update/check" -> checkForUpdate(force = body["force"] == true)
            "/api/update/apply" -> {
                if (body["confirm"] != true) return ApiReply.error(400, "confirm_required", "Explicit update confirmation is required.")
                applyUpdate((body["expected_target"] as? String)?.trim()?.takeIf { it.isNotEmpty() })
            }
            "/api/update/dismiss" -> {
                val id = (body["target_id"] as? String)?.trim().orEmpty()
                if (id.length !in 1..64 || id.any { it.isISOControl() }) {
                    return ApiReply.error(400, "invalid_target_id", "Invalid update target identifier.")
                }
                dismissUpdate(id)
            }
            "/api/update/cancel" -> cancelUpdate()
            else -> return ApiReply.error(404, "Unknown route")
        }
        ApiReply(result.status, result.payload)
    }
}

package top.mayano.sweepy.core

import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayInputStream
import java.net.Socket
import java.nio.file.Path
import java.util.zip.GZIPInputStream

class LocalHttpServerTest {
    private val testHttp = OkHttpClient()

    private fun rawHttpRequest(port: Int, rawText: String): Pair<Int, Pair<Map<String, String>, String>> {
        Socket("127.0.0.1", port).use { sock ->
            sock.soTimeout = 5000
            sock.getOutputStream().write(rawText.toByteArray(Charsets.ISO_8859_1))
            sock.getOutputStream().flush()
            val full = sock.getInputStream().readBytes().toString(Charsets.UTF_8)
            val split = full.indexOf("\r\n\r\n")
            val headText = if (split >= 0) full.substring(0, split) else full
            val body = if (split >= 0) full.substring(split + 4) else ""
            val lines = headText.split("\r\n")
            val status = lines[0].split(' ').getOrNull(1)?.toIntOrNull() ?: 0
            val hdrs = LinkedHashMap<String, String>()
            for (line in lines.drop(1)) {
                val c = line.indexOf(':')
                if (c > 0) hdrs[line.substring(0, c).trim().lowercase()] = line.substring(c + 1).trim()
            }
            return status to (hdrs to body)
        }
    }

    @Test
    fun `runtime store validates urls separates secrets and persists settings`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val salt1 = store.accountSalt()
        val salt2 = store.accountSalt()
        assertEquals(64, salt1.length)
        assertEquals(salt1, salt2)

        assertThrows(IllegalArgumentException::class.java) {
            validateBrainUrl("http://remote.example.com/sweepy")
        }
        assertEquals("https://mayano.top/sweepy", validateBrainUrl("https://mayano.top/sweepy/"))
        assertEquals("http://127.0.0.1:8787", validateBrainUrl("http://127.0.0.1:8787/"))

        val saved = store.setBrainConfig("https://mayano.top/sweepy", "secret-key-123456")
        assertEquals("secret-key-123456", saved.apiKey)
        assertTrue(store.apiKeyFile.toFile().isFile)
        val settingsDisk = store.settingsFile.toFile().readText()
        assertFalse("secret-key-123456" in settingsDisk)

        store.setTurnDelay(2.1, 4.4, false)
        assertEquals(2.1, store.loadSettings().turnDelay.min)
        assertEquals(4.4, store.loadSettings().turnDelay.max)
    }

    @Test
    fun `local http server serves shared ui enforces origin and host checks and handles settings`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        SweepyEngine(store, createRepoAssetSource(), http = testHttp).use { engine ->
            LocalHttpServer(engine, requestedPort = 0).use { srv ->
                val base = srv.url

                val home = testHttp.newCall(Request.Builder().url("$base/").get().build()).execute()
                home.use { r ->
                    assertEquals(200, r.code)
                    assertEquals("nosniff", r.header("X-Content-Type-Options"))
                    assertEquals("DENY", r.header("X-Frame-Options"))
                    assertEquals("no-referrer", r.header("Referrer-Policy"))
                    val csp = r.header("Content-Security-Policy").orEmpty()
                    assertTrue("font-src 'self'" in csp)
                    assertFalse("fonts.googleapis.com" in csp)
                    assertFalse("fonts.gstatic.com" in csp)
                    val html = r.body.string()
                    assertFalse("qr-open-steam-btn" in html)
                    assertTrue("credentials-form" in html)
                    assertTrue("guard-panel" in html)
                    assertTrue("viewport-fit=cover" in html)
                }

                testHttp.newCall(Request.Builder().url("$base/styles.css").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    assertTrue("@media (max-width: 960px)" in r.body.string())
                }

                testHttp.newCall(Request.Builder().url("$base/app.js").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val js = r.body.string()
                    assertTrue("submitCredentialsLogin" in js)
                    assertTrue("finalizeApprovedLogin" in js)
                    assertTrue("Approve this sign-in using the Steam Mobile app." in js)
                }

                for (assetPath in listOf(
                    "/grimoire-shader.js",
                    "/veterans.js",
                    "/data/lineage.json",
                    "/sweepy-gm.webp",
                    "/sweepy-gl.webp",
                    "/data/portrait_manifest.json",
                    "/data/parent_races.json",
                    "/data/parent_skills.json",
                    "/assets/parent/icons/skill_20041.webp",
                    "/data/parent_events.json",
                    "/assets/parent/icons/grade_5.webp",
                    "/assets/parent/races/1001.webp",
                    "/assets/sweepy_art/cinema_gm.webp",
                    "/assets/sweepy_art/cinema_gl.webp",
                    "/assets/sweepy_art/cinema_login.webp",
                    "/assets/sweepy_art/cinema_parent.webp",
                    "/assets/sweepy_art/cinema_util.webp",
                    "/assets/sweepy_art/poster_crimson.webp",
                    "/fonts/cinzel-latin.woff2",
                    "/fonts/ShipporiMinchoB1-ExtraBold.woff2",
                    "/fonts/ShipporiMinchoB1-Medium.woff2",
                    "/fonts/YujiSyuku-Regular.woff2",
                    "/fonts/ibm-plex-mono-600.woff2",
                    "/fonts/plus-jakarta-sans-latin-var.woff2",
                    "/chara/el_condor_pasa.png",
                )) {
                    testHttp.newCall(Request.Builder().url("$base$assetPath").get().build()).execute().use { r ->
                        assertEquals(200, r.code, "Expected 200 for $assetPath")
                        assertTrue(r.body.bytes().isNotEmpty(), "Expected non-empty body for $assetPath")
                        if (assetPath.startsWith("/assets/sweepy_art/")) {
                            assertEquals("image/webp", r.header("Content-Type"), "Expected image/webp for $assetPath")
                        } else if (assetPath.startsWith("/fonts/")) {
                            assertEquals("font/woff2", r.header("Content-Type"), "Expected font/woff2 for $assetPath")
                        }
                    }
                }

                for (badPath in listOf(
                    "/fonts/../app.js",
                    "/chara/..%2Fapp.js",
                    "/fonts/bad.txt",
                    "/fonts/%2e%2e/app.js",
                    "/chara/foo%00.png",
                    "/fonts/sub/cinzel-latin.woff2",
                    "/assets/parent/races/../app.js",
                    "/assets/parent/icons/bad.png",
                    "/assets/sweepy_art/../app.js",
                    "/assets/sweepy_art/..%2Fapp.js",
                    "/assets/sweepy_art/bad.png",
                    "/assets/sweepy_art/sub/cinema_gm.webp",
                )) {
                    val res = rawHttpRequest(
                        srv.port,
                        "GET $badPath HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nConnection: close\r\n\r\n",
                    )
                    assertEquals(404, res.first, "Expected 404 for $badPath")
                }

                testHttp.newCall(Request.Builder().url("$base/api/session").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val parsed = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, parsed["ok"])
                    assertEquals(false, parsed["logged_in"])
                    assertEquals(true, parsed["password_auth"])
                    assertEquals(false, parsed["cm_enabled"])
                    assertEquals(5L, JsonCodec.asLong(parsed["default_scenario"]))
                    val sel = JsonCodec.asMap(parsed["selection"])!!
                    assertEquals(5L, JsonCodec.asLong(sel["scenario_id"]))
                    assertEquals("scoremaxxer", sel["mode"])
                    val scens = JsonCodec.asList(parsed["scenarios"])!!
                    assertEquals(1, scens.size)
                    assertEquals(listOf(5L), scens.map { JsonCodec.asLong(JsonCodec.asMap(it)!!["id"]) })
                }

                val badHost = rawHttpRequest(
                    srv.port,
                    "GET /api/session HTTP/1.1\r\nHost: evil.example:8080\r\nConnection: close\r\n\r\n",
                )
                assertEquals(403, badHost.first)

                val badOrigin = rawHttpRequest(
                    srv.port,
                    "POST /api/logout HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nOrigin: https://evil.example\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                assertEquals(403, badOrigin.first)

                val badFetchSite = rawHttpRequest(
                    srv.port,
                    "POST /api/logout HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nSec-Fetch-Site: cross-site\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                assertEquals(403, badFetchSite.first)

                val badCt = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/turn-delay")
                        .post("min=1".toRequestBody("text/plain".toMediaType()))
                        .build()
                ).execute()
                badCt.use { assertEquals(400, it.code) }

                val tdRes = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/turn-delay")
                        .post("""{"min":2.0,"max":5.0,"disabled":false}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                tdRes.use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(2.0, JsonCodec.asDouble(m["min"]))
                    assertEquals(5.0, JsonCodec.asDouble(m["max"]))
                }

                val modeGlRejected = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/mode")
                        .post("""{"scenario_id":3,"mode":"scoremaxxer"}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                modeGlRejected.use { r ->
                    assertEquals(400, r.code)
                }

                val modeOk = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/mode")
                        .post("""{"scenario_id":5,"mode":"scoremaxxer"}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                modeOk.use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    val sel = JsonCodec.asMap(m["selection"])!!
                    assertEquals(5L, JsonCodec.asLong(sel["scenario_id"]))
                    assertEquals("scoremaxxer", sel["mode"])
                }

                val modeParentGm = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/mode")
                        .post("""{"scenario_id":5,"mode":"parent_farmer"}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                modeParentGm.use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    val sel = JsonCodec.asMap(m["selection"])!!
                    assertEquals(5L, JsonCodec.asLong(sel["scenario_id"]))
                    assertEquals("parent_farmer", sel["mode"])
                }

                val modeSealedGmAce = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/mode")
                        .post("""{"scenario_id":5,"mode":"ace_factory"}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                modeSealedGmAce.use { r ->
                    assertEquals(403, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("mode_sealed", m["error"])
                }

                val parentRes = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/parent")
                        .post("""{"purchase_mode":"whitelist","skill_whitelist":[201412,true,-1,201412,201411],"extra_skills":3,"running_style":4,"filter_masks":[0,15,1,2,3,4,5,6,99],"race_schedule":{"12":163,"31":163,"34":999999,"72":81,"73":81}}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                parentRes.use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    assertEquals(true, m["parent_enabled"])
                    val pc = JsonCodec.asMap(m["parent_config"])!!
                    val opts = buildParentBrainOptions(pc)
                    assertEquals("whitelist", opts["parent_purchase_mode"])
                    assertEquals(listOf(201412, 201411), opts["parent_skill_whitelist"])
                    assertEquals(3, opts["parent_extra_skills"])
                    assertEquals(4, opts["parent_running_style"])
                    val manual = buildParentBrainOptions(pc + ("purchase_mode" to "manual"))
                    assertEquals(0, manual["parent_extra_skills"])
                    assertEquals(emptyList<Int>(), manual["parent_skill_whitelist"])
                    val masks = JsonCodec.asList(pc["filter_masks"])!!.map { JsonCodec.asInt(it, 0) }
                    assertEquals(PARENT_FILTER_FULL_MASKS[0], masks[0])
                    assertEquals(0xF, masks[1])
                    assertEquals(99 and 0x3, masks[8])
                    val sched = JsonCodec.asMap(pc["race_schedule"])!!
                    assertEquals(linkedMapOf("31" to 163L, "72" to 81L), sched.mapValues { JsonCodec.asLong(it.value) })
                }

                val parentRejectedGl = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/parent")
                        .post("""{"scenario_id":3}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                parentRejectedGl.use { r ->
                    assertEquals(400, r.code)
                }

                val cmRes = testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/cm")
                        .post("""{"cm_mode":true}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute()
                cmRes.use { r ->
                    assertEquals(403, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("mode_sealed", m["error"])
                }

                testHttp.newCall(Request.Builder().url("$base/api/career/final-turn-export").get().build()).execute().use { r ->
                    assertEquals(400, r.code)
                }

                testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/auth/credentials/start")
                        .post("""{"username":"","password":""}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute().use { r ->
                    assertEquals(400, r.code)
                }

                testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/auth/credentials/code")
                        .post("""{"code":"ABCDE"}""".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute().use { r ->
                    assertEquals(400, r.code)
                }

                testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/auth/finalize")
                        .post("{}".toRequestBody("application/json".toMediaType()))
                        .build()
                ).execute().use { r ->
                    assertEquals(400, r.code)
                }
            }
        }
    }

    @Test
    fun `career runner executes encrypted uma turn captures final export and triggers download endpoint`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "ab".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val viewerId = 123456789L
        val transitions = mutableListOf<Boolean>()
        var brainCalls = 0
        var lastStrippedSawTrainer = false
        var dailyIndexCalls = 0

        val turn78Chara = linkedMapOf<String, Any?>(
            "single_mode_chara_id" to 77777L,
            "scenario_id" to 5,
            "card_id" to 100101,
            "turn" to 78,
            "playing_state" to 5,
            "vital" to 55,
            "max_vital" to 100,
            "motivation" to 5,
            "speed" to 1400,
            "stamina" to 900,
            "power" to 1100,
            "guts" to 700,
            "wiz" to 1050,
            "skill_point" to 320,
            "fans" to 250000,
            "talent_level" to 5,
            "race_running_style" to 2,
            "proper_distance_short" to 4,
            "proper_distance_mile" to 7,
            "proper_distance_middle" to 7,
            "proper_distance_long" to 6,
            "proper_running_style_nige" to 6,
            "proper_running_style_senko" to 7,
            "proper_running_style_sashi" to 5,
            "proper_running_style_oikomi" to 2,
            "proper_ground_turf" to 7,
            "proper_ground_dirt" to 1,
            "skill_array" to listOf(mapOf("skill_id" to 200011, "level" to 1)),
            "skill_tips_array" to listOf(mapOf("group_id" to 20011, "rarity" to 1, "level" to 2)),
        )

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url.startsWith("https://127.0.0.1:") || url.startsWith("http://127.0.0.1:")) {
                return@Interceptor chain.proceed(req)
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                brainCalls++
                val buf = Buffer()
                req.body?.writeTo(buf)
                val bodyBytes = GZIPInputStream(ByteArrayInputStream(buf.readByteArray())).use { it.readBytes() }
                val bodyMap = JsonCodec.decodeMap(bodyBytes.toString(Charsets.UTF_8))
                assertTrue((bodyMap["viewer_id_hash"] as String).length == 64)
                if ("SecretTrainer" in JsonCodec.encode(bodyMap["state"])) {
                    lastStrippedSawTrainer = true
                }
                val (code, jsonOut) = if (brainCalls == 1) {
                    200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/exec_command","payload":{"command_id":101,"current_turn":78}}}"""
                } else {
                    409 to """{"detail":"Career finished","code":"career_complete"}"""
                }
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(code)
                    .message("OK")
                    .body(jsonOut.toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/close") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url.startsWith("https://api.games.umamusume.com/umamusume/")) {
                if (url.endsWith("/daily_race/index")) dailyIndexCalls++
                val buf = Buffer()
                req.body?.writeTo(buf)
                val unpacked = UmaCrypto.unpack(buf.readByteArray(), udid)
                assertTrue(unpacked.payload is Map<*, *>)
                val respData = linkedMapOf<String, Any?>(
                    "response_code" to 1,
                    "data" to linkedMapOf(
                        "item_list" to listOf(mapOf("item_id" to 96, "number" to 2)),
                        "daily_race_record_array" to listOf(mapOf("daily_race_id" to 8, "is_cleared" to 1)),
                        "chara_info" to turn78Chara,
                        "home_info" to linkedMapOf("available_continue_num" to 3, "available_free_continue_num" to 0),
                        "live_data_set" to linkedMapOf(
                            "live_performance_info" to linkedMapOf("dance" to 10, "passion" to 10, "vocal" to 10, "visual" to 10, "mental" to 10),
                            "master_live_id_array" to listOf(101, 102),
                        ),
                        "command_result" to linkedMapOf("command_id" to 101, "result_state" to 1),
                        "unchecked_event_array" to emptyList<Any>(),
                        "race_condition_array" to emptyList<Any>(),
                    ),
                )
                val packedResp = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, respData, udid)
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(packedResp.toResponseBody("application/x-msgpack".toMediaType()))
                    .build()
            }
            error("Unexpected URL in offline test: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val timing = TimingDna(store.timingSeedFile, disabled = true)
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ab".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = viewerId,
            authKeyHex = authHex,
            steamId = "76561198000000001",
            steamTicket = "",
            appVer = "1.35.5",
            resVer = "10008795",
            provider = null,
            timing = timing,
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "test-api-key", offlineHttp)

        SweepyEngine(store, createRepoAssetSource(), http = offlineHttp) { active ->
            transitions.add(active)
        }.use { engine ->
            val initialState = linkedMapOf<String, Any?>(
                "chara_info" to turn78Chara,
                "home_info" to linkedMapOf(
                    "available_continue_num" to 3,
                    "command_info_array" to listOf(mapOf("command_id" to 101, "training_partner_array" to listOf(1, 2))),
                ),
                "trainerName" to "SecretTrainer",
                "unchecked_event_array" to emptyList<Any>(),
            )
            val isolatedRunner = CareerRunner(
                fastSleep = true,
                accountSalt = store.accountSalt(),
                runtimeDir = store.runtimeDir,
                catalog = engine.catalog,
            ) { active -> transitions.add(active) }
            val snap = isolatedRunner.runSync(umaClient, brain, initialState = initialState, maxSteps = 10)
            assertFalse(lastStrippedSawTrainer)
            assertEquals(true, snap["finished"])
            assertEquals("finished", snap["status"])
            assertEquals(false, snap["running"])
            assertEquals(true, snap["final_turn_export_ready"])
            assertEquals(listOf(true, false), transitions)

            val exp = isolatedRunner.finalTurnExport()!!
            assertEquals(78L, exp["turn"])
            val expJson = JsonCodec.asMap(exp["json"])!!
            assertEquals(100101L, JsonCodec.asMap(expJson["chara_info"])?.get("card_id"))

            val f = engine.runner.javaClass.getDeclaredField("_finalTurnPayload")
            f.isAccessible = true
            f.set(engine.runner, expJson)

            LocalHttpServer(engine, requestedPort = 0).use { srv ->
                offlineHttp.newCall(
                    Request.Builder().url("${srv.url}/api/career/final-turn-export?download=1").get().build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    val cd = r.header("Content-Disposition").orEmpty()
                    assertTrue(cd.startsWith("attachment; filename=\"Special_Week_"))
                    assertTrue(cd.endsWith(".json\""))
                    val dlJson = JsonCodec.decodeMap(r.body.string())
                    assertEquals(100101L, JsonCodec.asMap(dlJson["chara_info"])?.get("card_id"))
                }
            }
            val balances = java.util.concurrent.CompletableFuture<Map<String, Any?>>()
            umaClient.itemMap[96] = 2
            val tasks = listOf("daily_races")
            engine.dailyRaces.start(umaClient, emptyMap(), mapOf("humanize_timings" to false, "daily_race_id" to 4), tasks) {
                balances.complete(engine.catalog.formatAccountSummary(it))
            }
            assertEquals(2, balances.get(5, java.util.concurrent.TimeUnit.SECONDS)["daily_race_tickets"])
            val results = JsonCodec.asMap(engine.dailyRaces.snapshot()["results"])!!
            assertTrue(JsonCodec.asMap(results["daily_races"])!!["summary"].toString().contains("tickets kept"))
            assertEquals(1, dailyIndexCalls)

            val stopped = java.util.concurrent.CountDownLatch(1)
            val pending = DailyRaces(createRepoAssetSource()) { active -> if (!active) stopped.countDown() }
            pending.start(umaClient, emptyMap(), mapOf("humanize_timings" to true), tasks) {}
            val deadline = System.nanoTime() + 2_000_000_000L
            while (pending.snapshot()["step"] != "daily_race/index" && System.nanoTime() < deadline) Thread.sleep(5)
            assertEquals("daily_race/index", pending.snapshot()["step"])
            pending.stop()
            assertTrue(stopped.await(2, java.util.concurrent.TimeUnit.SECONDS))
            assertEquals("stopped", pending.snapshot()["status"])
            assertEquals(1, dailyIndexCalls)
            engine.logout()
            assertEquals(null, engine.runner.finalTurnExport())
            assertEquals("idle", engine.dailyRaces.snapshot()["status"])
        }
    }

    @Test
    fun `partial career load retains identity and renders zero values`() {
        val light = mapOf("single_mode_chara_id" to 84L, "card_id" to 100101, "scenario_id" to 5, "turn" to 20)
        val dashboard = Catalog(createRepoAssetSource()).formatAccountStatus(
            mapOf("single_mode_chara_light" to light),
            mapOf("chara_info" to mapOf("speed" to 255, "vital" to 0, "skill_point" to 0)),
        )
        val career = JsonCodec.asMap(dashboard["career"])!!
        assertEquals(84L, career["single_mode_chara_id"])
        assertEquals(5, career["scenario_id"])
        assertEquals(20, career["turn"])
        assertEquals(mapOf("hp" to 0, "speed" to 255, "sp" to 0), career["stats"])
    }

    @Test
    fun `bootstrap falls back through pre_signup and signup when get_by_social_account returns no viewer_id`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val calledEndpoints = mutableListOf<String>()
        val authBytes = ByteArray(48) { (it + 1).toByte() }
        var capturedUdid = ""

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url == UmaClient.APP_LOOKUP_URL) {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(
                        """{"resultCount":1,"results":[{"trackId":6480433538,"bundleId":"com.cygames.umamusume","version":"1.35.5"}]}"""
                            .toResponseBody("application/json; charset=utf-8".toMediaType())
                    )
                    .build()
            }
            if (url.startsWith(UmaClient.BASE_URL)) {
                val ep = url.removePrefix(UmaClient.BASE_URL)
                calledEndpoints.add(ep)
                val buf = Buffer()
                req.body?.writeTo(buf)
                val rawReqBytes = buf.readByteArray()
                if (capturedUdid.isEmpty()) {
                    val b64 = rawReqBytes.toString(Charsets.UTF_8)
                    val raw = java.util.Base64.getDecoder().decode(b64)
                    val udidSlice = raw.copyOfRange(4 + UmaCrypto.HEAD.size + 16, 4 + UmaCrypto.HEAD.size + 32)
                    val hex = UmaCrypto.bytesToHex(udidSlice)
                    capturedUdid = "${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20, 32)}"
                }
                val (respPayload, issuedAuth) = when (ep) {
                    UmaClient.PRE_DOWNLOAD_RESOURCE_VERSION_ENDPOINT -> linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data_headers" to linkedMapOf("result_code" to 1, "sid" to "probe_sid"),
                        "data" to linkedMapOf("resource_version" to "10008795"),
                    ) to ByteArray(0)
                    "account/get_by_social_account" -> linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data_headers" to linkedMapOf("result_code" to 1, "sid" to "social_sid"),
                        "data" to linkedMapOf<String, Any?>(),
                    ) to ByteArray(0)
                    "tool/pre_signup" -> linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data_headers" to linkedMapOf("result_code" to 1, "sid" to "pre_sid"),
                        "data" to linkedMapOf(
                            "enable_steam_account" to true,
                            "country_list" to listOf(mapOf("country" to "SG")),
                        ),
                    ) to ByteArray(0)
                    "tool/signup" -> {
                        val reqUnpacked = UmaCrypto.unpack(rawReqBytes, capturedUdid)
                        @Suppress("UNCHECKED_CAST")
                        val reqMap = reqUnpacked.payload as Map<String, Any?>
                        assertEquals("SG", reqMap["country"])
                        assertEquals("ABCDEF", reqMap["steam_session_ticket"])
                        linkedMapOf<String, Any?>(
                            "response_code" to 1,
                            "data_headers" to linkedMapOf("result_code" to 1, "viewer_id" to 888999111L, "sid" to "sign_sid"),
                            "data" to linkedMapOf("viewer_id" to 888999111L),
                        ) to authBytes
                    }
                    "tool/start_session" -> linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data_headers" to linkedMapOf("result_code" to 1, "viewer_id" to 888999111L, "sid" to "start_sid"),
                        "data" to linkedMapOf("is_tutorial" to false),
                    ) to authBytes
                    "load/index" -> linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data_headers" to linkedMapOf("result_code" to 1, "viewer_id" to 888999111L, "sid" to "load_sid"),
                        "data" to linkedMapOf("user_info" to linkedMapOf("name" to "SweepyTester", "tutorial_step" to 1000)),
                    ) to ByteArray(0)
                    else -> error("Unexpected UMA endpoint: $ep")
                }
                val packed = UmaCrypto.pack(
                    UmaCrypto.makeSid("0", capturedUdid),
                    UmaCrypto.getRawUdid(capturedUdid),
                    issuedAuth,
                    respPayload,
                    capturedUdid,
                )
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(packed.toResponseBody("application/x-msgpack".toMediaType()))
                    .build()
            }
            error("Unexpected URL: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val (client, loadRes) = UmaClient.bootstrapWithTicket(
            store = store,
            http = offlineHttp,
            steamId = "76561198000000001",
            ticket = "ABCDEF",
            persistDevice = true,
        )
        client.use { c ->
            assertEquals(888999111L, c.viewerId)
            assertEquals(UmaCrypto.bytesToHex(authBytes), c.authKeyHex)
            assertEquals("10008795", c.resVer)
            assertTrue("tool/pre_signup" in calledEndpoints)
            assertTrue("tool/signup" in calledEndpoints)
            assertTrue("tool/start_session" in calledEndpoints)
            assertTrue("load/index" in calledEndpoints)
            assertEquals(1L, JsonCodec.asLong(loadRes["response_code"]))
            assertTrue(store.deviceFile.toFile().isFile)
        }
    }

    @Test
    fun `grand masters runner polls async brain job executes spirit_use and venus_race_macro and populates gm telemetry`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "cd".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val viewerId = 987654321L
        val calledUmaEndpoints = mutableListOf<String>()
        var decideCalls = 0
        var jobPolls = 0
        var gmClosed = false
        var sawAsyncHeader = false
        var sawVenusInStripped = false
        var sawLiveInStripped = false
        var sawTrainerInStripped = false

        val gmChara = linkedMapOf<String, Any?>(
            "single_mode_chara_id" to 88888L,
            "scenario_id" to 5,
            "card_id" to 101401,
            "turn" to 34,
            "playing_state" to 1,
            "vital" to 80,
            "max_vital" to 100,
            "motivation" to 4,
            "speed" to 820,
            "stamina" to 540,
            "power" to 700,
            "guts" to 410,
            "wiz" to 610,
            "skill_point" to 210,
            "fans" to 45000,
        )
        val gmVenus = linkedMapOf<String, Any?>(
            "venus_chara_info_array" to listOf(
                linkedMapOf("chara_id" to 9040, "venus_level" to 3),
                linkedMapOf("chara_id" to 9041, "venus_level" to 2),
                linkedMapOf("chara_id" to 9042, "venus_level" to 4),
            ),
            "venus_spirit_active_effect_info_array" to listOf(
                linkedMapOf("chara_id" to 9042, "effect_id" to 1),
            ),
            "spirit_info_array" to listOf(
                linkedMapOf("spirit_num" to 2, "spirit_id" to 201, "effect_group_id" to 2),
                linkedMapOf("spirit_num" to 1, "spirit_id" to 101, "effect_group_id" to 1),
            ),
            "venus_race_history_array" to listOf(
                linkedMapOf("turn" to 24, "result_rank" to 1),
                linkedMapOf("turn" to 30, "result_rank" to 2),
            ),
        )

        val strippedDirect = StateStripper.stripCareerState(
            linkedMapOf(
                "chara_info" to gmChara,
                "venus_data_set" to gmVenus,
                "live_data_set" to linkedMapOf("should_drop" to true),
                "trainerName" to "HiddenGMTrainer",
            ),
            scenarioId = 5,
        )
        assertTrue("venus_data_set" in strippedDirect)
        assertFalse("live_data_set" in strippedDirect)
        assertFalse("hiddengmtrainer" in JsonCodec.encode(strippedDirect).lowercase())

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                decideCalls++
                if (req.header("X-Sweepy-Async") == "1") sawAsyncHeader = true
                val buf = Buffer()
                req.body?.writeTo(buf)
                val bodyBytes = GZIPInputStream(ByteArrayInputStream(buf.readByteArray())).use { it.readBytes() }
                val bodyMap = JsonCodec.decodeMap(bodyBytes.toString(Charsets.UTF_8))
                val stateMap = JsonCodec.asMap(bodyMap["state"])!!
                if (decideCalls <= 2) {
                    assertEquals(true, JsonCodec.asMap(bodyMap["options"])?.get("resume"))
                    assertEquals(listOf(88001L), JsonCodec.asMap(bodyMap["delta"])?.get("drained_stories"))
                }
                if (decideCalls == 4) {
                    val venus = JsonCodec.asMap(stateMap["venus_data_set"])!!
                    assertFalse("race_start_info" in venus || "race_reward_info" in venus)
                }
                if ("venus_data_set" in stateMap) sawVenusInStripped = true
                if ("live_data_set" in stateMap) sawLiveInStripped = true
                if ("HiddenGMTrainer" in JsonCodec.encode(stateMap)) sawTrainerInStripped = true

                val (code, jsonOut) = when (decideCalls) {
                    1 -> 503 to """{"detail":"busy"}"""
                    2 -> 202 to """{"job_id":"job-gm-1","status":"queued","queue_depth":2,"elapsed_ms":100}"""
                    3 -> 200 to """{"op":"venus_race_macro","params":{"phase":"entry","current_turn":34}}"""
                    else -> 409 to """{"detail":"Career finished","code":"career_complete"}"""
                }
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(code)
                    .message("OK")
                    .body(jsonOut.toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/jobs/job-gm-1") {
                jobPolls++
                val (code, jsonOut) = if (jobPolls == 1) {
                    202 to """{"job_id":"job-gm-1","status":"running","elapsed_ms":400}"""
                } else {
                    200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/spirit_use","payload":{"current_turn":34}}}"""
                }
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(code)
                    .message("OK")
                    .body(jsonOut.toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/close") {
                gmClosed = true
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url.startsWith(UmaClient.BASE_URL)) {
                val ep = url.removePrefix(UmaClient.BASE_URL)
                calledUmaEndpoints.add(ep)
                val outChara = LinkedHashMap(gmChara)
                if (ep == "single_mode_venus/venus_race_out") {
                    outChara["turn"] = 35
                }
                val venus = LinkedHashMap(gmVenus)
                if (ep.endsWith("/venus_race_start")) venus["race_start_info"] = mapOf("program_id" to 44)
                if (ep.endsWith("/venus_race_end")) venus["race_reward_info"] = mapOf("result_rank" to 1)
                val respData = linkedMapOf<String, Any?>(
                    "response_code" to 1,
                    "data" to linkedMapOf(
                        "chara_info" to outChara,
                        "home_info" to linkedMapOf("available_continue_num" to 3, "available_free_continue_num" to 0),
                        "venus_data_set" to venus,
                        "race_reward_info" to linkedMapOf("result_rank" to 1),
                        "unchecked_event_array" to emptyList<Any>(),
                        "race_condition_array" to emptyList<Any>(),
                    ),
                )
                if (ep.endsWith("/check_event")) {
                    respData["data"] = mapOf("chara_info" to outChara)
                }
                val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, respData, udid)
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(packed.toResponseBody("application/x-msgpack".toMediaType()))
                    .build()
            }
            error("Unexpected URL in GM offline test: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ef".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = viewerId,
            authKeyHex = authHex,
            steamId = "76561198000000002",
            steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER,
            resVer = "10008795",
            provider = null,
            timing = TimingDna(store.timingSeedFile, disabled = true),
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "gm-test-key", offlineHttp)
        val runner = CareerRunner(
            fastSleep = true,
            accountSalt = store.accountSalt(),
            runtimeDir = store.runtimeDir,
        )
        val initialState = linkedMapOf<String, Any?>(
            "chara_info" to gmChara,
            "home_info" to linkedMapOf("available_continue_num" to 3),
            "venus_data_set" to gmVenus,
            "live_data_set" to linkedMapOf("stale" to 1),
            "trainerName" to "HiddenGMTrainer",
            "unchecked_event_array" to listOf(mapOf("event_id" to 3, "story_id" to 88001)),
        )
        val snap = runner.runSync(
            umaClient,
            brain,
            scenarioId = 5,
            mode = "scoremaxxer",
            initialState = initialState,
            maxSteps = 10,
        )
        assertEquals(1, calledUmaEndpoints.count { it.endsWith("/check_event") })
        assertTrue(sawAsyncHeader)
        assertTrue(sawVenusInStripped)
        assertFalse(sawLiveInStripped)
        assertFalse(sawTrainerInStripped)
        assertEquals(2, jobPolls)
        assertTrue(gmClosed)
        assertEquals(true, snap["finished"])
        assertEquals(5, snap["scenario_id"])
        assertEquals("scoremaxxer", snap["mode"])
        assertTrue("single_mode_venus/spirit_use" in calledUmaEndpoints)
        assertTrue("single_mode_venus/venus_race_entry" in calledUmaEndpoints)
        assertTrue("single_mode_venus/venus_race_start" in calledUmaEndpoints)
        assertTrue("single_mode_venus/venus_race_end" in calledUmaEndpoints)
        assertTrue("single_mode_venus/venus_race_out" in calledUmaEndpoints)

        val gmSnap = JsonCodec.asMap(snap["gm"])!!
        assertEquals(listOf(3, 2, 4), gmSnap["venus_levels"])
        assertEquals(9042, gmSnap["active_goddess"])
        assertEquals("Byerley Turk", gmSnap["active_goddess_label"])
        assertEquals(1, gmSnap["gm_race_wins"])
        assertEquals(2, gmSnap["gm_race_total"])
        val pyramid = JsonCodec.asList(gmSnap["pyramid"])!!
        assertEquals(2, pyramid.size)
        assertEquals(1, JsonCodec.asMap(pyramid[0])!!["num"])
        assertEquals(2, JsonCodec.asMap(pyramid[1])!!["num"])
    }

    @Test
    fun `red team stopping runner during GM async job polling aborts immediately`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val authHex = "cd".repeat(48)
        val viewerId = 987654321L
        val pollEntered = java.util.concurrent.CountDownLatch(1)
        val pollCount = java.util.concurrent.atomic.AtomicInteger(0)

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(202)
                    .message("Accepted")
                    .body("""{"job_id":"job-stop-test","status":"queued","queue_depth":1,"elapsed_ms":50}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/jobs/job-stop-test") {
                pollCount.incrementAndGet()
                pollEntered.countDown()
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(202)
                    .message("Accepted")
                    .body("""{"job_id":"job-stop-test","status":"running","elapsed_ms":250}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            error("Unexpected URL in stop test: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ef".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = viewerId,
            authKeyHex = authHex,
            steamId = "76561198000000002",
            steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER,
            resVer = "10008795",
            provider = null,
            timing = TimingDna(store.timingSeedFile, disabled = true),
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "gm-stop-key", offlineHttp)
        val runner = CareerRunner(fastSleep = true, accountSalt = store.accountSalt(), runtimeDir = store.runtimeDir)
        val initialState = linkedMapOf<String, Any?>(
            "chara_info" to linkedMapOf("single_mode_chara_id" to 88888L, "scenario_id" to 5, "turn" to 10),
            "venus_data_set" to linkedMapOf<String, Any?>(),
            "unchecked_event_array" to emptyList<Any>(),
        )
        runner.start(umaClient, brain, scenarioId = 5, mode = "scoremaxxer", initialState = initialState, maxSteps = 10)
        assertTrue(pollEntered.await(3, java.util.concurrent.TimeUnit.SECONDS))
        val t0 = System.nanoTime()
        runner.stop()
        val stopMs = (System.nanoTime() - t0) / 1_000_000L
        assertTrue(stopMs < 1500L, "Expected immediate stop (<1500ms), took ${stopMs}ms")
        val snap = runner.snapshot()
        assertEquals("stopped", snap["status"])
        assertEquals(false, snap["running"])
        assertTrue(pollCount.get() < 5, "Should not loop 5 transient retries after close(), polls=${pollCount.get()}")
    }

    @Test
    fun `sparse and stale continue responses cannot restore a used clock`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val runner = CareerRunner(fastSleep = true, accountSalt = store.accountSalt(), runtimeDir = store.runtimeDir)
        val home = mapOf("available_continue_num" to 2, "available_free_continue_num" to 1)
        val state = linkedMapOf<String, Any?>("home_info" to home)
        runner.applyContinue(state, emptyMap(), 1)
        assertEquals(mapOf("available_continue_num" to 1, "available_free_continue_num" to 0), state["home_info"])
        runner.applyContinue(state, mapOf("home_info" to home), 2)
        assertEquals(mapOf("available_continue_num" to 0, "available_free_continue_num" to 0), state["home_info"])
    }

    @Test
    fun `red team GM initialState routes all RPCs to single_mode_venus handles rejections legacy pause and failed training`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "cd".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val viewerId = 987654321L
        val calledUmaEndpoints = mutableListOf<String>()
        val seenDeltas = mutableListOf<Map<String, Any?>>()
        var decideCalls = 0
        var gainSkillsCalls = 0
        var commandsSent = 0

        val baseChara = linkedMapOf<String, Any?>(
            "single_mode_chara_id" to 88888L,
            "scenario_id" to 5,
            "card_id" to 101401,
            "turn" to 34,
            "playing_state" to 1,
            "vital" to 30,
            "max_vital" to 100,
            "motivation" to 4,
            "speed" to 800,
            "stamina" to 500,
            "power" to 700,
            "guts" to 400,
            "wiz" to 600,
            "skill_point" to 200,
            "fans" to 45000,
        )

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                decideCalls++
                val buf = Buffer()
                req.body?.writeTo(buf)
                val bodyBytes = GZIPInputStream(ByteArrayInputStream(buf.readByteArray())).use { it.readBytes() }
                val bodyMap = JsonCodec.decodeMap(bodyBytes.toString(Charsets.UTF_8))
                seenDeltas.add(JsonCodec.asMap(bodyMap["delta"])!!)

                val (code, jsonOut) = when (decideCalls) {
                    1 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/spirit_use","payload":{"current_turn":34}}}"""
                    2 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/gain_skills","payload":{"gain_skill_info_array":[{"skill_id":1001,"level":1},{"skill_id":1002,"level":1}],"current_turn":34}}}"""
                    3 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/exec_command","payload":{"command_id":101,"current_turn":34}}}"""
                    4 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/exec_command","payload":{"command_id":0,"command_group_id":304,"current_turn":35}}}"""
                    5 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/factor_select","payload":{"skill_id_array":[55501],"current_turn":36}}}"""
                    6 -> 200 to """{"op":"rpc_step","params":{"endpoint":"single_mode_venus/finish","payload":{"current_turn":36,"factor_lottery_id":1}}}"""
                    else -> 409 to """{"detail":"Career finished","code":"career_complete"}"""
                }
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(code)
                    .message("OK")
                    .body(jsonOut.toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/close") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url.startsWith(UmaClient.BASE_URL)) {
                val ep = url.removePrefix(UmaClient.BASE_URL)
                calledUmaEndpoints.add(ep)
                assertTrue(ep.startsWith("single_mode_venus/"), "Expected single_mode_venus/* but got $ep")

                if (ep == "single_mode_venus/spirit_use") {
                    val rc205 = linkedMapOf<String, Any?>("response_code" to 205, "data_headers" to linkedMapOf("result_code" to 205), "data" to linkedMapOf<String, Any?>())
                    val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, rc205, udid)
                    return@Interceptor Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
                }
                if (ep == "single_mode_venus/gain_skills") {
                    gainSkillsCalls++
                    if (gainSkillsCalls == 1 || gainSkillsCalls == 2) {
                        val rc205 = linkedMapOf<String, Any?>("response_code" to 205, "data_headers" to linkedMapOf("result_code" to 205), "data" to linkedMapOf<String, Any?>())
                        val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, rc205, udid)
                        return@Interceptor Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
                    }
                }
                val outChara = LinkedHashMap(baseChara)
                if (ep == "single_mode_venus/exec_command") commandsSent++
                if (commandsSent > 0) {
                    outChara["turn"] = 34 + commandsSent
                    outChara["speed"] = 790
                }
                val respData = linkedMapOf<String, Any?>(
                    "response_code" to 1,
                    "data" to linkedMapOf(
                        "chara_info" to outChara,
                        "home_info" to linkedMapOf(
                            "available_continue_num" to 3,
                            "command_info_array" to listOf(
                                mapOf("command_id" to 101, "command_type" to 1, "training_partner_array" to listOf(1)),
                                mapOf("command_id" to 0, "command_group_id" to 302, "training_partner_array" to listOf(2)),
                                mapOf("command_id" to 0, "command_group_id" to 304, "training_partner_array" to listOf(3)),
                            ),
                        ),
                        "venus_data_set" to linkedMapOf<String, Any?>(),
                        "unchecked_event_array" to emptyList<Any>(),
                        "race_condition_array" to emptyList<Any>(),
                    ),
                )
                if (ep == "single_mode_venus/exec_command") {
                    val id = if (commandsSent == 1) 101 else 0
                    respData["data"] = mapOf("command_result" to mapOf("command_id" to id, "result_state" to 1))
                }
                val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, respData, udid)
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(packed.toResponseBody("application/x-msgpack".toMediaType()))
                    .build()
            }
            error("Unexpected URL: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ef".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = viewerId,
            authKeyHex = authHex,
            steamId = "76561198000000002",
            steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER,
            resVer = "10008795",
            provider = null,
            timing = TimingDna(store.timingSeedFile, disabled = true),
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "gm-rt-key", offlineHttp)
        val runner = CareerRunner(fastSleep = true, accountSalt = store.accountSalt(), runtimeDir = store.runtimeDir)
        val initialState = linkedMapOf<String, Any?>(
            "chara_info" to baseChara,
            "home_info" to linkedMapOf(
                "available_continue_num" to 3,
                "command_info_array" to listOf(mapOf("command_id" to 101, "command_type" to 1, "training_partner_array" to listOf(1))),
            ),
            "venus_data_set" to linkedMapOf<String, Any?>(),
            "unchecked_event_array" to listOf(
                linkedMapOf("event_id" to 205023, "story_id" to 400005105, "chara_id" to 0, "choice_array" to listOf(mapOf("select_index" to 1))),
            ),
        )

        val snap = runner.runSync(umaClient, brain, scenarioId = 5, mode = "scoremaxxer", initialState = initialState, maxSteps = 15)
        assertEquals(true, snap["finished"])
        assertEquals(1, snap["trainings_failed"])
        assertFalse("single_mode_venus/check_event" in calledUmaEndpoints, "LEGACY_EVENT_ID should pause instead of auto-draining")
        assertTrue("single_mode_venus/gain_skills" in calledUmaEndpoints)
        assertTrue("single_mode_venus/factor_select" in calledUmaEndpoints)
        assertTrue("single_mode_venus/finish" in calledUmaEndpoints)
        assertTrue(seenDeltas[0].containsKey("last_command"))
        assertEquals(true, seenDeltas[1]["rejected_wisdom"])
        assertEquals(listOf(1001L), seenDeltas[2]["rejected_skills"])
        val lastCommand = JsonCodec.asMap(seenDeltas[4]["last_command"])!!
        assertEquals(304L, lastCommand["command_id"])
        assertEquals(listOf(3L), lastCommand["partners"])

        val catalog = Catalog(createRepoAssetSource())
        val acct = catalog.formatAccountStatus(
            linkedMapOf("user_info" to linkedMapOf("name" to "TestTrainer"), "tp_info" to linkedMapOf("current_tp" to 70, "max_tp" to 100)),
            careerData = linkedMapOf(
                "data" to linkedMapOf(
                    "chara_info" to baseChara,
                    "venus_data_set" to linkedMapOf(
                        "venus_chara_info_array" to listOf(
                            linkedMapOf("chara_id" to 9040, "venus_level" to 5),
                            linkedMapOf("chara_id" to 9041, "venus_level" to 1),
                            linkedMapOf("chara_id" to 9042, "venus_level" to 3),
                        ),
                        "venus_spirit_active_effect_info_array" to listOf(linkedMapOf("chara_id" to 9040)),
                        "spirit_info_array" to listOf(linkedMapOf("spirit_num" to 1, "spirit_id" to 11, "effect_group_id" to 1)),
                        "venus_race_history_array" to listOf(linkedMapOf("result_rank" to 1)),
                    ),
                )
            ),
        )
        val career = JsonCodec.asMap(acct["career"])!!
        assertEquals("Grand Masters", career["scenario_label"])
        val gm = JsonCodec.asMap(career["gm"])!!
        assertEquals(listOf(5, 1, 3), gm["venus_levels"])
        assertEquals(9040, gm["active_goddess"])
        assertEquals(1, gm["gm_race_wins"])
        assertEquals(1, gm["gm_race_total"])
    }

    @Test
    fun `parent farmer forwards options and catalog metadata cleanly`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val catalog = Catalog(createRepoAssetSource())
        val parentMeta = catalog.parentMetadata()
        assertEquals(5, parentMeta["scenario_id"])
        val validMap = catalog.validParentTurnPrograms()
        assertTrue(validMap.containsKey(31))

        store.setParentConfig(
            mapOf(
                "race_schedule" to mapOf("31" to 163),
                "filter_masks" to listOf(1, 2, 1, 1, 1, 1, 1, 1, 1),
                "purchase_mode" to "whitelist",
                "skill_whitelist" to listOf(200014, 201601),
                "extra_skills" to 2,
                "running_style" to 3,
            ),
            validTurnPrograms = validMap,
        )
        val saved = RuntimeStore(tmp.resolve("rt")).loadSettings().parentConfig
        val parentOpts = buildParentBrainOptions(saved, validTurnPrograms = validMap)
        assertEquals(true, parentOpts["parent_mode"])
        val pids79 = JsonCodec.asList(parentOpts["parent_sched_pids79"])!!
        assertEquals(79, pids79.size)
        assertEquals(163L, JsonCodec.asLong(pids79[31]))

        val seenOptions = mutableListOf<Map<String, Any?>>()
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val authHex = "ab".repeat(48)
        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                val buf = okio.Buffer()
                req.body?.writeTo(buf)
                val rawBytes = buf.readByteArray()
                val jsonBytes = if (req.header("Content-Encoding")?.equals("gzip", ignoreCase = true) == true) {
                    GZIPInputStream(ByteArrayInputStream(rawBytes)).use { it.readBytes() }
                } else {
                    rawBytes
                }
                val body = JsonCodec.decodeMap(jsonBytes.toString(Charsets.UTF_8))
                JsonCodec.asMap(body["options"])?.let { seenOptions.add(it) }
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(409)
                    .message("Conflict")
                    .body("""{"detail":"Career finished","code":"career_complete"}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/close") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            error("Unexpected URL: $url")
        }
        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ef".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 123456789L,
            authKeyHex = authHex,
            steamId = "76561198000000002",
            steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER,
            resVer = "10008795",
            provider = null,
            timing = TimingDna(store.timingSeedFile, disabled = true),
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "gm-parent-key", offlineHttp)
        val runner = CareerRunner(fastSleep = true, accountSalt = store.accountSalt(), runtimeDir = store.runtimeDir)
        val initialState = linkedMapOf<String, Any?>(
            "chara_info" to linkedMapOf("single_mode_chara_id" to 9101L, "scenario_id" to 5, "card_id" to 100101, "turn" to 31, "playing_state" to 1),
            "home_info" to linkedMapOf("available_continue_num" to 3, "command_info_array" to emptyList<Any?>()),
            "venus_data_set" to linkedMapOf<String, Any?>(),
            "unchecked_event_array" to emptyList<Any?>(),
        )
        val snap = runner.runSync(
            umaClient,
            brain,
            scenarioId = 5,
            mode = "parent_farmer",
            parentOptions = parentOpts,
            initialState = initialState,
            maxSteps = 5,
        )
        assertEquals(true, snap["finished"])
        assertEquals(true, snap["parent_active"])
        assertEquals(1, snap["parent_scheduled_count"])
        assertEquals(1, seenOptions.size)
        assertEquals("parent_farmer", seenOptions[0]["mode"])
        assertEquals(true, seenOptions[0]["parent_mode"])
        assertEquals(true, seenOptions[0]["resume"])
        assertEquals("whitelist", seenOptions[0]["parent_purchase_mode"])
        assertEquals(listOf(200014L, 201601L), JsonCodec.asList(seenOptions[0]["parent_skill_whitelist"])!!.map { JsonCodec.asLong(it) })
        assertEquals(2L, JsonCodec.asLong(seenOptions[0]["parent_extra_skills"]))
        assertEquals(3L, JsonCodec.asLong(seenOptions[0]["parent_running_style"]))
        assertEquals(listOf(1L, 2L, 1L, 1L, 1L, 1L, 1L, 1L, 1L), JsonCodec.asList(seenOptions[0]["parent_filter_masks"])!!.map { JsonCodec.asLong(it) })
        assertEquals(163L, JsonCodec.asLong(JsonCodec.asMap(seenOptions[0]["parent_race_schedule"])!!["31"]))
    }

    @Test
    fun parentEventConfigNormalizationAndForwardingParityMatchesPython() {
        val rawLocks = linkedMapOf<String, Any?>()
        for (i in 300 downTo 1) rawLocks[(830000000 + i).toString()] = i % 3
        rawLocks["bad_key"] = 0
        rawLocks["830017001"] = 9
        val cfg = normalizeParentConfig(
            mapOf(
                "target_skills" to listOf(201601, 200462, 201601, -5, true),
                "event_locks" to rawLocks,
            )
        )
        assertEquals(listOf(201601, 200462), cfg["target_skills"])
        @Suppress("UNCHECKED_CAST")
        val locks = cfg["event_locks"] as Map<String, Int>
        assertEquals(256, locks.size)
        assertEquals(locks.keys.sorted(), locks.keys.toList())
        assertEquals(false, locks.containsKey("bad_key"))
        assertEquals(false, locks.containsKey("830017001"))

        val brainOpts = buildParentBrainOptions(
            mapOf(
                "target_skills" to listOf(201601, 200462),
                "event_locks" to mapOf("830080001:30080" to 1, "400005105" to 1),
            )
        )
        assertEquals(listOf(201601, 200462), brainOpts["parent_target_skills"])
        assertEquals(mapOf("400005105" to 1, "830080001:30080" to 1), brainOpts["parent_event_locks"])
    }

    @Test
    fun gmClawMachineWinsWithGreatSuccessAndDrainsOutcomeEvent(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val viewerId = 123456789L
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "ab".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)

        val calledEndpoints = mutableListOf<String>()
        var capturedMinigameReq: Map<String, Any?>? = null
        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url.startsWith(UmaClient.BASE_URL)) {
                val ep = url.removePrefix(UmaClient.BASE_URL)
                calledEndpoints.add(ep)
                val buf = okio.Buffer()
                req.body?.writeTo(buf)
                val unpackedReq = JsonCodec.asMap(UmaCrypto.unpack(buf.readByteArray(), udid).payload) ?: emptyMap()
                if (ep == "single_mode_venus/minigame_end") {
                    capturedMinigameReq = unpackedReq
                    val respData = linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data" to linkedMapOf(
                            "chara_info" to linkedMapOf(
                                "single_mode_chara_id" to 9102L,
                                "scenario_id" to 5,
                                "card_id" to 103201,
                                "turn" to 33,
                                "playing_state" to 5,
                            ),
                            "unchecked_event_array" to listOf(
                                linkedMapOf(
                                    "event_id" to 6003,
                                    "chara_id" to 1032,
                                    "story_id" to 501032727,
                                    "event_contents_info" to linkedMapOf(
                                        "choice_array" to listOf(linkedMapOf("select_index" to 1)),
                                    ),
                                    "minigame_result" to unpackedReq["result"],
                                ),
                            ),
                        ),
                    )
                    val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, respData, udid)
                    return@Interceptor Response.Builder()
                        .request(req)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .body(packed.toResponseBody("application/x-msgpack".toMediaType()))
                        .build()
                }
                if (ep == "single_mode_venus/check_event") {
                    val respData = linkedMapOf<String, Any?>(
                        "response_code" to 1,
                        "data" to linkedMapOf(
                            "chara_info" to linkedMapOf(
                                "single_mode_chara_id" to 9102L,
                                "scenario_id" to 5,
                                "card_id" to 103201,
                                "turn" to 34,
                                "playing_state" to 1,
                            ),
                            "unchecked_event_array" to emptyList<Any>(),
                        ),
                    )
                    val packed = UmaCrypto.pack(UmaCrypto.makeSid(viewerId.toString(), udid), udidRaw, authBytes, respData, udid)
                    return@Interceptor Response.Builder()
                        .request(req)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .body(packed.toResponseBody("application/x-msgpack".toMediaType()))
                        .build()
                }
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/decide") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(409)
                    .message("Conflict")
                    .body("""{"detail":"Career finished","code":"career_complete"}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (url == "https://brain.test.invalid/sweepy/v1/gm/close") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            error("Unexpected URL: $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp,
            udidStr = udid,
            deviceId = "ef".repeat(20),
            deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11",
            ipAddress = "127.0.0.1",
            platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = viewerId,
            authKeyHex = authHex,
            steamId = "76561198000000002",
            steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER,
            resVer = "10008795",
            provider = null,
            timing = TimingDna(store.timingSeedFile, disabled = true),
        )
        val brain = BrainClient("https://brain.test.invalid/sweepy", "gm-crane-key", offlineHttp)
        val runner = CareerRunner(fastSleep = true, accountSalt = store.accountSalt(), runtimeDir = store.runtimeDir)
        val initialState = linkedMapOf<String, Any?>(
            "chara_info" to linkedMapOf(
                "single_mode_chara_id" to 9102L,
                "scenario_id" to 5,
                "card_id" to 103201,
                "turn" to 33,
                "playing_state" to 6,
            ),
            "home_info" to linkedMapOf("available_continue_num" to 3, "command_info_array" to emptyList<Any?>()),
            "venus_data_set" to linkedMapOf<String, Any?>(),
            "unchecked_event_array" to emptyList<Any?>(),
        )
        val snap = runner.runSync(
            umaClient,
            brain,
            scenarioId = 5,
            mode = "scoremaxxer",
            initialState = initialState,
            maxSteps = 5,
        )
        assertEquals(true, snap["finished"])
        assertEquals(listOf("single_mode_venus/minigame_end", "single_mode_venus/check_event"), calledEndpoints)
        val reqMap = capturedMinigameReq!!
        assertEquals(33, JsonCodec.asInt(reqMap["current_turn"]))
        val resMap = JsonCodec.asMap(reqMap["result"])!!
        assertEquals(3, JsonCodec.asInt(resMap["result_state"]))
        val rv = JsonCodec.asInt(resMap["result_value"])
        assertTrue(rv in 6..13)
        val details = JsonCodec.asList(resMap["result_detail_array"])!!
        assertEquals(rv, details.size)
        val first = JsonCodec.asMap(details[0])!!
        assertEquals(1, JsonCodec.asInt(first["get_id"]))
        assertEquals(1032, JsonCodec.asInt(first["chara_id"]))
        assertEquals(2, JsonCodec.asInt(first["dress_id"]))
        assertEquals("Catch01", first["motion"])
        assertTrue(first["face"] in listOf("WaraiB", "WaraiC", "WaraiD"))
    }

    @Test
    fun httpHardeningAndEngineParitySummaryLongIdsRestoreAndDailies(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        val udid = "749cc182-4824-4f40-bbee-63639c60aaca"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "ab".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        var fail429 = false
        val umaCalls = mutableListOf<String>()

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (url.startsWith(UmaClient.BASE_URL)) {
                val ep = url.removePrefix(UmaClient.BASE_URL)
                umaCalls.add(ep)
                if (fail429) {
                    return@Interceptor Response.Builder()
                        .request(req).protocol(Protocol.HTTP_1_1).code(429).message("Too Many Requests")
                        .header("Retry-After", "42").body("busy".toResponseBody()).build()
                }
                val respData = linkedMapOf<String, Any?>(
                    "response_code" to 1,
                    "data" to linkedMapOf(
                        "user_info" to linkedMapOf("name" to "T", "viewer_id" to 1L),
                        "rp_info" to linkedMapOf("current_rp" to 3, "max_rp" to 5),
                        "item_list" to emptyList<Any>(),
                        "trained_chara_array" to listOf(
                            linkedMapOf(
                                "trained_chara_id" to 5_000_000_001L,
                                "card_id" to 100101,
                                "rank_score" to 12000,
                                "is_locked" to 0,
                                "use_type" to 0,
                                "is_saved" to 1,
                                "create_time" to "2026-01-01",
                            )
                        ),
                    ),
                )
                val packed = UmaCrypto.pack(UmaCrypto.makeSid("1", udid), udidRaw, authBytes, respData, udid)
                return@Interceptor Response.Builder()
                    .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
            }
            error("Unexpected URL $url")
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp, udidStr = udid, deviceId = "ef".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 1L, authKeyHex = authHex, steamId = "76561198000000002", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )

        store.setRotatedApiKey("rotated-live-key")
        SweepyEngine(store, createRepoAssetSource(), http = offlineHttp).use { engine ->
            val restoreRes = engine.restoreSession(mapOf("api_key" to "stale-key", "refresh_token" to ""))
            assertEquals(false, restoreRes["restored"])
            assertEquals("no_saved_token", restoreRes["reason"])
            assertEquals("rotated-live-key", store.loadSettings().apiKey)

            val clientField = engine.javaClass.getDeclaredField("client").apply { isAccessible = true }
            val rawField = engine.javaClass.getDeclaredField("rawAccountData").apply { isAccessible = true }
            val dashField = engine.javaClass.getDeclaredField("dashboard").apply { isAccessible = true }
            val authLockField = engine.javaClass.getDeclaredField("authLock").apply { isAccessible = true }
            val seedRaw = linkedMapOf<String, Any?>(
                "user_info" to linkedMapOf("name" to "T", "viewer_id" to 1L),
                "item_list" to emptyList<Any>(),
                "unread_presents" to 0,
                "team_class" to 0,
                "trained_chara_array" to listOf(
                    linkedMapOf(
                        "trained_chara_id" to 5_000_000_001L,
                        "card_id" to 100101,
                        "rank_score" to 12000,
                        "is_locked" to 0,
                        "use_type" to 0,
                        "is_saved" to 1,
                        "create_time" to "2026-01-01",
                    )
                ),
            )
            clientField.set(engine, umaClient)
            rawField.set(engine, seedRaw)
            dashField.set(engine, engine.catalog.formatAccountStatus(seedRaw))

            val sum = engine.accountSummary(refresh = true)
            assertTrue("veterans" in sum)
            assertEquals(listOf("load/index"), umaCalls)

            val authLock = authLockField.get(engine) as java.util.concurrent.locks.ReentrantLock
            authLock.lock()
            val cached = try {
                engine.veteranRoster(refresh = false)
            } finally {
                authLock.unlock()
            }
            val vets = JsonCodec.asList(cached["veterans"])!!
            assertEquals(5_000_000_001L, JsonCodec.asLong(JsonCodec.asMap(vets[0])!!["trained_chara_id"]))

            val badTasks = kotlin.runCatching {
                engine.startDailyRaces(mapOf("tasks" to emptyList<String>(), "config" to mapOf("daily_race_id" to 8)))
            }
            assertTrue(badTasks.isFailure)
            assertEquals(4, JsonCodec.asInt(store.loadSettings().dailyConfig["daily_race_id"]))

            val port = LocalHttpServer(engine, requestedPort = 0).use { srv ->
                java.net.Socket("127.0.0.1", srv.port).use { sock ->
                    val huge = "GET /api/session HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Pad: " + "A".repeat(33 * 1024) + "\r\n\r\n"
                    sock.getOutputStream().write(huge.toByteArray(Charsets.ISO_8859_1))
                    sock.getOutputStream().flush()
                    val statusLine = sock.getInputStream().bufferedReader().readLine()
                    assertTrue(statusLine.startsWith("HTTP/1.1 431"), statusLine)
                }
                java.net.Socket("127.0.0.1", srv.port).use { sock ->
                    val neg = "POST /api/logout HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: -5\r\n\r\n"
                    sock.getOutputStream().write(neg.toByteArray(Charsets.ISO_8859_1))
                    sock.getOutputStream().flush()
                    val statusLine = sock.getInputStream().bufferedReader().readLine()
                    assertTrue(statusLine.startsWith("HTTP/1.1 400"), statusLine)
                }
                java.net.Socket("127.0.0.1", srv.port).use { sock ->
                    val trunc = "POST /api/logout HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{\"a\":1"
                    sock.getOutputStream().write(trunc.toByteArray(Charsets.ISO_8859_1))
                    sock.getOutputStream().flush()
                    sock.shutdownOutput()
                    val statusLine = sock.getInputStream().bufferedReader().readLine()
                    assertTrue(statusLine.startsWith("HTTP/1.1 400"), statusLine)
                }
                fail429 = true
                java.net.Socket("127.0.0.1", srv.port).use { sock ->
                    val req = "GET /api/account/summary?fresh=1 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
                    sock.getOutputStream().write(req.toByteArray(Charsets.ISO_8859_1))
                    sock.getOutputStream().flush()
                    val statusLine = sock.getInputStream().bufferedReader().readLine()
                    assertTrue(statusLine.startsWith("HTTP/1.1 429"), statusLine)
                }
                srv.port
            }
            LocalHttpServer(engine, requestedPort = port).use { rebound ->
                assertEquals(port, rebound.port)
            }
        }
    }

    @Test
    fun uqlIsEnabledAndProxiesCleanly(@TempDir tmp: Path) {
        val seen = mutableListOf<Triple<String, String, Map<String, Any?>>>()
        val mockHttp = OkHttpClient.Builder().addInterceptor(Interceptor { chain ->
            val req = chain.request()
            val buf = Buffer()
            req.body?.writeTo(buf)
            val parsed = JsonCodec.decodeMap(buf.readUtf8())
            val auth = req.header("Authorization") ?: ""
            seen.add(Triple(req.url.encodedPath, auth, parsed))
            val prompt = (parsed["prompt"] ?: "").toString()
            if (prompt == "trigger_429") {
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(429)
                    .message("Too Many Requests")
                    .header("Retry-After", "7")
                    .body("""{"detail":"Slow down","retry_after":7}""".toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            if (req.url.encodedPath.endsWith("/v1/stream")) {
                val sse = "data: {\"type\":\"stage\",\"step\":\"db\",\"label\":\"Resolving DB\"}\n\n" +
                    "data: {\"type\":\"done\",\"response\":{\"ok\":true,\"mode\":\"uql\",\"valid\":true,\"uql\":\"Stamina >= 6\",\"explanation\":[\"Hidden verbose\"],\"latency_ms\":410}}\n\n"
                return@Interceptor Response.Builder()
                    .request(req)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(sse.toResponseBody("text/event-stream; charset=utf-8".toMediaType()))
                    .build()
            }
            val json = """{"ok":true,"mode":"uql","valid":true,"uql":"Speed = 9 and Mile >= 1","explanation":["Verbose"],"latency_ms":390}"""
            Response.Builder()
                .request(req)
                .protocol(Protocol.HTTP_1_1)
                .code(200)
                .message("OK")
                .body(json.toResponseBody("application/json; charset=utf-8".toMediaType()))
                .build()
        }).build()

        val store = RuntimeStore(tmp.resolve("rt"))
        SweepyEngine(store, createRepoAssetSource(), http = mockHttp, uqlUrl = "https://mayano.top/bourbongpt").use { engine ->
            LocalHttpServer(engine, requestedPort = 0).use { srv ->
                val base = srv.url
                testHttp.newCall(Request.Builder().url("$base/api/session").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["uql_enabled"])
                }

                testHttp.newCall(Request.Builder().url("$base/uql.js").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    assertTrue("createVeteranUql" in r.body.string())
                }

                testHttp.newCall(Request.Builder().url("$base/").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val html = r.body.string()
                    assertTrue("""src="uql.js"""" in html)
                    assertTrue("""id="vet-editor"""" in html)
                    assertFalse("""id="vet-editor" class="is-sealed"""" in html)
                    assertTrue("""id="vet-uql-bar"""" in html)
                    assertFalse("""id="vet-uql-explain"""" in html)
                }

                val jsonMedia = "application/json; charset=utf-8".toMediaType()
                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"   "}""".toRequestBody(jsonMedia)).build()
                ).execute().use { r ->
                    assertEquals(400, r.code)
                }

                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"9* speed mile"}""".toRequestBody(jsonMedia)).build()
                ).execute().use { r ->
                    assertEquals(401, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("api_key_required", m["error"])
                }

                store.setApiKey("android-key-alpha")
                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"9* speed mile","mode":"chat","previous_uql":"Speed = 9","feedback":"add mile","secret":"nope"}""".toRequestBody(jsonMedia))
                        .build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("Speed = 9 and Mile >= 1", m["uql"])
                    assertEquals(false, m["cached"])
                    assertFalse("explanation" in m)
                    assertEquals("/bourbongpt/v1/query", seen.last().first)
                    assertEquals("Bearer android-key-alpha", seen.last().second)
                    assertEquals(
                        mapOf("prompt" to "9* speed mile", "mode" to "uql", "previous_uql" to "Speed = 9", "feedback" to "add mile"),
                        seen.last().third,
                    )
                }

                val hitsBefore = seen.size
                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"9* speed mile","previous_uql":"Speed = 9","feedback":"add mile"}""".toRequestBody(jsonMedia))
                        .build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["cached"])
                    assertEquals(hitsBefore, seen.size)
                }

                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"another prompt immediately"}""".toRequestBody(jsonMedia)).build()
                ).execute().use { r ->
                    assertEquals(429, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("key_rate_limited", m["error"])
                }

                store.setApiKey("android-key-beta")
                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/translate")
                        .post("""{"prompt":"trigger_429"}""".toRequestBody(jsonMedia)).build()
                ).execute().use { r ->
                    assertEquals(429, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals("rate_limited", m["error"])
                    assertEquals(7, JsonCodec.asInt(m["retry_after"], 0))
                }

                store.setApiKey("android-key-gamma")
                testHttp.newCall(
                    Request.Builder().url("$base/api/uql/stream")
                        .post("""{"prompt":"6* stamina"}""".toRequestBody(jsonMedia)).build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    assertTrue((r.header("Content-Type") ?: "").contains("text/event-stream"))
                    val sse = r.body.string()
                    assertFalse("\"type\":\"stage\"" in sse)
                    assertFalse("Resolving DB" in sse)
                    assertTrue("\"type\":\"done\"" in sse)
                    assertFalse("Hidden verbose" in sse)
                    assertEquals("/bourbongpt/v1/stream", seen.last().first)
                    assertEquals("Bearer android-key-gamma", seen.last().second)
                    assertEquals("uql", seen.last().third["mode"])
                }
            }
        }
    }

    @Test
    fun `transferVeterans protects game-locked veterans chunks multi-delete and adopts remove response`() {
        val dir = Files.createTempDirectory("sweepy-vet-transfer-test").toFile()
        val store = RuntimeStore(dir)
        val udid = "00112233-4455-6677-8899-aabbccddeeff"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "cd".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val remainingVets = (1L..26L).map { tid ->
            linkedMapOf<String, Any?>(
                "trained_chara_id" to tid,
                "card_id" to 100101,
                "rank_score" to 12000,
                "is_locked" to 0,
                "use_type" to 0,
                "is_saved" to 1,
                "viewer_id" to 777L,
                "owner_viewer_id" to 0L,
                "create_time" to "2026-12-26",
            )
        }.toMutableList()
        val umaCalls = mutableListOf<Pair<String, List<Long>?>>()

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val url = req.url.toString()
            if (!url.startsWith(UmaClient.BASE_URL)) error("Unexpected URL $url")
            val ep = url.removePrefix(UmaClient.BASE_URL)
            val bodyBuf = okio.Buffer()
            req.body?.writeTo(bodyBuf)
            val unpacked = if (bodyBuf.size > 0L) {
                JsonCodec.asMap(UmaCrypto.unpack(bodyBuf.readByteArray(), udid).payload).orEmpty()
            } else emptyMap()
            val respPayload: Map<String, Any?> = when (ep) {
                "load/index" -> {
                    umaCalls.add(ep to null)
                    linkedMapOf(
                        "response_code" to 1,
                        "data" to linkedMapOf(
                            "user_info" to linkedMapOf("name" to "T", "viewer_id" to 777L, "partner_chara_id" to 1L),
                            "single_mode_chara_light" to linkedMapOf("succession_trained_chara_id_1" to 2L, "succession_trained_chara_id_2" to 0L),
                            "champions_info" to linkedMapOf("entry_trained_chara_id_array" to listOf(3L)),
                            "heroes_load_info" to linkedMapOf("team_trained_chara_id_array" to listOf(4L)),
                            "daily_race_playing_info" to linkedMapOf("state" to 1, "trained_chara_id" to 5L),
                            "daily_legend_race_playing_info" to linkedMapOf("state" to 0, "trained_chara_id" to 6L),
                            "trained_chara_array" to remainingVets.map { LinkedHashMap(it) },
                        ),
                    )
                }
                "trained_chara/load" -> {
                    umaCalls.add(ep to null)
                    linkedMapOf(
                        "response_code" to 1,
                        "data" to linkedMapOf(
                            "trained_chara_array" to remainingVets.map { LinkedHashMap(it) },
                            "trained_chara_favorite_array" to emptyList<Any>(),
                            "room_match_entry_chara_id_array" to emptyList<Any>(),
                        ),
                    )
                }
                "trained_chara/remove" -> {
                    val sent = JsonCodec.asList(unpacked["trained_chara_id_array"]).orEmpty().mapNotNull(JsonCodec::asLongOrNull)
                    umaCalls.add(ep to sent)
                    val sentSet = sent.toSet()
                    remainingVets.removeAll { JsonCodec.asLong(it["trained_chara_id"]) in sentSet }
                    linkedMapOf(
                        "response_code" to 1,
                        "data" to linkedMapOf(
                            "trained_chara_array" to remainingVets.map { LinkedHashMap(it) },
                        ),
                    )
                }
                else -> error("Unexpected endpoint $ep")
            }
            val packed = UmaCrypto.pack(UmaCrypto.makeSid("777", udid), udidRaw, authBytes, respPayload, udid)
            Response.Builder()
                .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp, udidStr = udid, deviceId = "ef".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 777L, authKeyHex = authHex, steamId = "76561198000000002", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )

        SweepyEngine(store, createRepoAssetSource(), http = offlineHttp).use { engine ->
            val clientField = engine.javaClass.getDeclaredField("client").apply { isAccessible = true }
            val rawField = engine.javaClass.getDeclaredField("rawAccountData").apply { isAccessible = true }
            val dashField = engine.javaClass.getDeclaredField("dashboard").apply { isAccessible = true }
            val seedRaw = linkedMapOf<String, Any?>(
                "user_info" to linkedMapOf("name" to "T", "viewer_id" to 777L, "partner_chara_id" to 1L),
                "trained_chara_array" to remainingVets.map { LinkedHashMap(it) },
            )
            clientField.set(engine, umaClient)
            rawField.set(engine, seedRaw)
            dashField.set(engine, engine.catalog.formatAccountStatus(seedRaw))

            val refreshed = engine.veteranRoster(refresh = true)
            val vets = JsonCodec.asList(refreshed["veterans"]).orEmpty().mapNotNull(JsonCodec::asMap)
            val byId = vets.associateBy { JsonCodec.asLong(it["trained_chara_id"]) }
            assertEquals("Star Uma", byId[1L]?.get("protected"))
            assertEquals("Active career", byId[2L]?.get("protected"))
            assertEquals("Champions", byId[3L]?.get("protected"))
            assertEquals("Heroes", byId[4L]?.get("protected"))
            assertEquals("Daily Race", byId[5L]?.get("protected"))
            assertNull(byId[6L]?.get("protected"))

            val rsession = refreshed["roster_session"].toString()
            assertFailsWith<IllegalStateException> {
                engine.transferVeterans(mapOf("confirmed" to true, "roster_session" to rsession, "veterans" to listOf(byId[1L])))
            }

            umaCalls.clear()
            val toDelete = (6L..26L).map { byId[it]!! }
            val result = engine.transferVeterans(mapOf("confirmed" to true, "roster_session" to rsession, "veterans" to toDelete))
            val removed = JsonCodec.asList(result["transferred"]).orEmpty().mapNotNull(JsonCodec::asLongOrNull)
            assertEquals(21, removed.size)
            assertEquals(
                listOf("load/index", "trained_chara/load", "trained_chara/remove", "trained_chara/remove"),
                umaCalls.map { it.first },
            )
            assertEquals(listOf(20, 1), umaCalls.filter { it.first == "trained_chara/remove" }.map { it.second!!.size })
        }
    }
}

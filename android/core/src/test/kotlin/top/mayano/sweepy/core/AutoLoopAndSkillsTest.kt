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
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path

class AutoLoopAndSkillsTest {
    private val testHttp = OkHttpClient()

    private fun syntheticShop(): SkillShop {
        val payload = mapOf(
            "innate" to emptyMap<String, Any?>(),
            "awakening" to emptyMap<String, Any?>(),
            "names" to mapOf(
                "1001" to "Turf Sprint A",
                "1002" to "Turf Sprint Gold",
                "2001" to "Dirt Mile A",
                "3001" to "Universal Cheap",
                "4001" to "Must Have Skill",
            ),
            "skills" to listOf(
                listOf(1001, 1, 10, 1, 217, 160, "ground_type==1&distance_type==1", ""),
                listOf(1002, 2, 10, 2, 508, 180, "ground_type==1&distance_type==1", ""),
                listOf(2001, 1, 20, 1, 217, 160, "ground_type==2&distance_type==2", ""),
                listOf(3001, 1, 30, 1, 240, 120, "", ""),
                listOf(4001, 1, 40, 1, 200, 180, "", ""),
            ),
        )
        return SkillShop(payload)
    }

    @Test
    fun `skill shop enforces priority tiers rank order blacklist and filter masks`() {
        val shop = syntheticShop()
        val chara = linkedMapOf<String, Any?>(
            "card_id" to 100101,
            "talent_level" to 5,
            "skill_point" to 300,
            "skill_array" to emptyList<Any?>(),
            "skill_tips_array" to listOf(
                mapOf("group_id" to 10, "rarity" to 1, "level" to 1),
                mapOf("group_id" to 20, "rarity" to 1, "level" to 1),
                mapOf("group_id" to 30, "rarity" to 1, "level" to 1),
                mapOf("group_id" to 40, "rarity" to 1, "level" to 1),
            ),
            "chara_effect_id_array" to emptyList<Int>(),
        )

        val prioBought = shop.planTerminalSkills(
            chara,
            purchaseMode = "whitelist",
            skillWhitelist = listOf(3001, 4001, 1001),
            skillPriorities = mapOf("3001" to 3, "4001" to 1, "1001" to 2),
            fallbackScoremax = false,
        )
        assertEquals(listOf(4001, 3001), prioBought)

        val fallbackBought = shop.planTerminalSkills(
            chara + ("skill_point" to 340),
            purchaseMode = "whitelist",
            skillWhitelist = listOf(4001),
            skillPriorities = mapOf("4001" to 1),
            skillBlacklist = listOf(3001),
            fallbackScoremax = true,
        )
        assertTrue(4001 in fallbackBought)
        assertFalse(3001 in fallbackBought)

        val dirtOnlyMasks = PARENT_FILTER_FULL_MASKS.toMutableList().apply { this[4] = 2 }
        val dirtOnly = shop.planTerminalSkills(
            chara + ("skill_point" to 1000),
            purchaseMode = "auto",
            filterMasks = dirtOnlyMasks,
            skillBlacklist = listOf(3001),
            fallbackScoremax = true,
        )
        assertTrue(2001 in dirtOnly)
        assertTrue(4001 in dirtOnly)
        assertFalse(1001 in dirtOnly)
        assertFalse(3001 in dirtOnly)

        val manual = shop.planTerminalSkills(
            chara,
            purchaseMode = "manual",
            skillWhitelist = listOf(4001),
            fallbackScoremax = true,
        )
        assertTrue(manual.isEmpty())
    }

    @Test
    fun `catalog loads skill evo table and skill meta map`() {
        val catalog = Catalog(createRepoAssetSource())
        val shop = catalog.skillShop ?: error("Missing skill_catalog.json")
        val meta = shop.skillMetaMap()
        assertTrue(meta.size > 100)
        val sample = meta.values.first()
        assertEquals(2, sample.size)
        assertNotNull(catalog.skillEvoTable)

        val evoTable = catalog.skillEvoTable!!
        val descMap = JsonCodec.asMap(evoTable["desc"])!!
        val condToDesc = JsonCodec.asMap(evoTable["cond_to_desc"])!!
        val baseMap = JsonCodec.asMap(evoTable["base_skill"])!!
        val groupsMap = JsonCodec.asMap(evoTable["groups"])!!

        var testedEvo = false
        for ((didStr, rawDesc) in descMap) {
            val dList = JsonCodec.asList(rawDesc) ?: continue
            if (dList.size < 3) continue
            val descRank = JsonCodec.asInt(dList[1], 0)
            val evoSid = JsonCodec.asInt(dList[2], 0)
            val matchingBase = baseMap.entries.firstOrNull { it.key.endsWith(":$descRank") } ?: continue
            val cardId = matchingBase.key.substringBefore(':').toIntOrNull() ?: continue
            val baseSid = JsonCodec.asInt(matchingBase.value, 0)
            val groupsObj = JsonCodec.asMap(groupsMap[didStr])
            val condIds = if (!groupsObj.isNullOrEmpty()) {
                groupsObj.values.mapNotNull { JsonCodec.asList(it)?.firstOrNull()?.let { c -> JsonCodec.asInt(c, 0) } }
            } else {
                condToDesc.entries.filter { JsonCodec.asInt(it.value, -1).toString() == didStr }
                    .mapNotNull { it.key.toIntOrNull() }
            }
            if (condIds.isEmpty()) continue
            val chara = mapOf(
                "card_id" to cardId,
                "talent_level" to maxOf(5, descRank),
                "skill_array" to listOf(mapOf("skill_id" to baseSid, "level" to 1)),
                "skill_upgrade_info_array" to condIds.map {
                    mapOf("condition_id" to it, "current_count" to 1, "total_count" to 1)
                },
            )
            val resolved = catalog.resolveTerminalEvolutions(chara)
            assertTrue(evoSid in resolved, "Expected evolution $evoSid to unlock for card $cardId")
            testedEvo = true
            break
        }
        assertTrue(testedEvo)
    }

    @Test
    fun `runtime store and http server persist score config loop config and serve skill meta`(@TempDir tmp: Path) {
        val store = RuntimeStore(tmp.resolve("rt"))
        SweepyEngine(store, createRepoAssetSource(), http = testHttp).use { engine ->
            LocalHttpServer(engine, requestedPort = 0).use { srv ->
                val base = srv.url

                testHttp.newCall(Request.Builder().url("$base/api/skills/meta").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    val meta = JsonCodec.asMap(m["meta"])!!
                    assertTrue(meta.size > 100)
                }

                testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/score")
                        .post(
                            """{"purchase_mode":"whitelist","skill_whitelist":[200011,200021],"skill_priorities":{"200021":1,"200011":3,"999999":1},"skill_blacklist":[200011,200031],"fallback_scoremax":false}"""
                                .toRequestBody("application/json".toMediaType())
                        )
                        .build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    val sc = JsonCodec.asMap(m["score_config"])!!
                    assertEquals("whitelist", sc["purchase_mode"])
                    assertEquals(false, sc["fallback_scoremax"])
                    val prios = JsonCodec.asMap(sc["skill_priorities"])!!
                    assertEquals(3L, JsonCodec.asLong(prios["200011"]))
                    assertEquals(1L, JsonCodec.asLong(prios["200021"]))
                    assertFalse(prios.containsKey("999999"))
                    val bl = JsonCodec.asList(sc["skill_blacklist"])!!.map { JsonCodec.asLong(it) }
                    assertEquals(listOf(200031L), bl)
                }

                testHttp.newCall(
                    Request.Builder()
                        .url("$base/api/settings/loop")
                        .post(
                            """{"enabled":true,"rest_min_minutes":1.5,"rest_max_minutes":4.0,"tp_refill":"bottles_carats"}"""
                                .toRequestBody("application/json".toMediaType())
                        )
                        .build()
                ).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertEquals(true, m["ok"])
                    val lc = JsonCodec.asMap(m["loop_config"])!!
                    assertEquals(true, lc["enabled"])
                    assertEquals(1.5, JsonCodec.asDouble(lc["rest_min_minutes"]))
                    assertEquals(4.0, JsonCodec.asDouble(lc["rest_max_minutes"]))
                    assertEquals("bottles_carats", lc["tp_refill"])
                    val runnerSnap = JsonCodec.asMap(m["runner"])!!
                    assertEquals(true, runnerSnap["loop_enabled"])
                }

                testHttp.newCall(Request.Builder().url("$base/api/session").get().build()).execute().use { r ->
                    assertEquals(200, r.code)
                    val m = JsonCodec.decodeMap(r.body.string())
                    assertNotNull(JsonCodec.asMap(m["score_config"]))
                    val lc = JsonCodec.asMap(m["loop_config"])!!
                    assertEquals(true, lc["enabled"])
                    assertEquals("bottles_carats", lc["tp_refill"])
                }

                val parentBrain = buildParentBrainOptions(
                    mapOf(
                        "purchase_mode" to "whitelist",
                        "skill_whitelist" to listOf(200011, 200021, 200031),
                        "skill_priorities" to mapOf("200031" to 1, "200011" to 3, "200021" to 2),
                    )
                )
                assertEquals(listOf(200031, 200021, 200011), parentBrain["parent_skill_whitelist"])
            }
        }
    }

    @Test
    fun `uma client useTpBottles sends Toughness 30 item id 32 only and never chocolates`() {
        val udid = "00000000-0000-4000-8000-000000000032"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "33".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val captured = mutableListOf<Pair<String, Map<String, Any?>>>()

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val ep = req.url.encodedPath.removePrefix("/umamusume/")
            val buf = Buffer()
            req.body!!.writeTo(buf)
            val bodyBytes = buf.readByteArray()
            val unpacked = JsonCodec.asMap(UmaCrypto.unpack(bodyBytes, udid).payload) ?: emptyMap()
            captured.add(ep to unpacked)
            val respPayload = linkedMapOf<String, Any?>(
                "response_code" to 1,
                "data" to linkedMapOf(
                    "tp_info" to linkedMapOf("current_tp" to 40, "max_tp" to 100, "max_recovery_time" to 0),
                ),
            )
            val packed = UmaCrypto.pack(UmaCrypto.makeSid("999", udid), udidRaw, authBytes, respPayload, udid)
            Response.Builder()
                .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
        }

        val http = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val client = UmaClient(
            http = http, udidStr = udid, deviceId = "aa".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 999L, authKeyHex = authHex, steamId = "76561198000000099", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )
        client.itemMap[UmaClient.TOUGHNESS_30_ITEM_ID] = 5
        client.useTpBottles(count = 1)
        assertEquals(1, captured.size)
        assertEquals("item/use_recovery_item", captured[0].first)
        assertEquals(32L, JsonCodec.asLong(captured[0].second["item_id"]))
        assertEquals(5L, JsonCodec.asLong(captured[0].second["client_own_num"]))
        assertEquals(1L, JsonCodec.asLong(captured[0].second["item_num"]))
        assertEquals(4, client.itemMap[UmaClient.TOUGHNESS_30_ITEM_ID])
    }

    @Test
    fun `career runner auto loop buys skills finishes refills Toughness 30 and starts next career`() {
        val udid = "00000000-0000-4000-8000-000000000099"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "55".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)

        val umaCalls = mutableListOf<Pair<String, Map<String, Any?>>>()
        var currentRun = 1
        var currentTp = 10
        var bottlesLeft = 3
        var activeCareer = true

        fun terminalChara(smCid: Long, sp: Int): LinkedHashMap<String, Any?> = linkedMapOf(
            "single_mode_chara_id" to smCid,
            "card_id" to 100101,
            "scenario_id" to 5,
            "turn" to 78,
            "playing_state" to 5,
            "state" to 3,
            "skill_point" to sp,
            "talent_level" to 5,
            "race_running_style" to 2,
            "succession_trained_chara_id_1" to 5001L,
            "succession_trained_chara_id_2" to 5002L,
            "support_card_array" to listOf(
                mapOf("position" to 1, "support_card_id" to 30001),
                mapOf("position" to 2, "support_card_id" to 30002),
                mapOf("position" to 3, "support_card_id" to 30003),
                mapOf("position" to 4, "support_card_id" to 30004),
                mapOf("position" to 5, "support_card_id" to 30005),
                mapOf("position" to 6, "support_card_id" to 30006, "owner_viewer_id" to 888000000001L, "limit_break_count" to 4),
            ),
            "skill_array" to emptyList<Any?>(),
            "skill_tips_array" to listOf(
                mapOf("group_id" to 20013, "rarity" to 1, "level" to 3),
            ),
        )

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            val urlStr = req.url.toString()
            if (urlStr.startsWith("http://127.0.0.1:9999")) {
                return@Interceptor Response.Builder()
                    .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json".toMediaType())).build()
            }
            val ep = req.url.encodedPath.removePrefix("/umamusume/")
            val buf = Buffer()
            req.body!!.writeTo(buf)
            val unpacked = JsonCodec.asMap(UmaCrypto.unpack(buf.readByteArray(), udid).payload) ?: emptyMap()
            umaCalls.add(ep to unpacked)

            val respData: LinkedHashMap<String, Any?> = when (ep) {
                "single_mode_venus/gain_skills" -> linkedMapOf(
                    "chara_info" to terminalChara(if (currentRun == 1) 101L else 102L, 0),
                )
                "single_mode_venus/load" -> linkedMapOf(
                    "chara_info" to terminalChara(if (currentRun == 1) 101L else 102L, 0),
                )
                "single_mode_venus/factor_select" -> linkedMapOf(
                    "chara_info" to terminalChara(if (currentRun == 1) 101L else 102L, 0),
                    "single_mode_factor_select_common" to linkedMapOf("select_lottery_id" to 1),
                )
                "single_mode_venus/finish" -> {
                    activeCareer = false
                    linkedMapOf(
                        "chara_info" to terminalChara(if (currentRun == 1) 101L else 102L, 0).apply { put("state", 2) },
                        "single_mode_finish_common" to linkedMapOf("trained_chara" to linkedMapOf("rank_score" to 25000)),
                    )
                }
                "load/index" -> linkedMapOf(
                    "user_info" to linkedMapOf("viewer_id" to 777L, "name" to "LoopTest"),
                    "tp_info" to linkedMapOf("current_tp" to currentTp, "max_tp" to 100, "max_recovery_time" to 0),
                    "coin_info" to linkedMapOf("fcoin" to 1000, "coin" to 0),
                    "item_list" to listOf(
                        mapOf("item_id" to 32, "number" to bottlesLeft),
                        mapOf("item_id" to 59, "number" to 50000),
                    ),
                    "trained_chara_array" to listOf(
                        mapOf("trained_chara_id" to 5001L, "rank" to 13),
                        mapOf("trained_chara_id" to 5002L, "rank" to 13),
                    ),
                )
                "pre_single_mode/index" -> linkedMapOf(
                    "tp_info" to linkedMapOf("current_tp" to currentTp, "max_tp" to 100, "max_recovery_time" to 0),
                    "friend_support_card_data" to linkedMapOf(
                        "summary_user_info_array" to listOf(
                            mapOf("viewer_id" to 888000000001L, "support_card_id" to 30006, "friend_state" to 1),
                        ),
                        "support_card_data_array" to listOf(
                            mapOf("viewer_id" to 888000000001L, "support_card_id" to 30006, "limit_break_count" to 4, "exp" to 99999),
                        ),
                    ),
                )
                "item/use_recovery_item" -> {
                    val useNum = JsonCodec.asInt(unpacked["item_num"], 1)
                    bottlesLeft -= useNum
                    currentTp += 30 * useNum
                    linkedMapOf(
                        "tp_info" to linkedMapOf("current_tp" to currentTp, "max_tp" to 100, "max_recovery_time" to 0),
                        "user_item_array" to listOf(mapOf("item_id" to 32, "number" to bottlesLeft)),
                    )
                }
                "single_mode_venus/start" -> {
                    currentRun = 2
                    currentTp -= 30
                    activeCareer = true
                    linkedMapOf(
                        "single_mode_start_common" to linkedMapOf(
                            "chara_info" to terminalChara(102L, 0),
                        ),
                        "tp_info" to linkedMapOf("current_tp" to currentTp, "max_tp" to 100, "max_recovery_time" to 0),
                    )
                }
                else -> error("Unexpected endpoint $ep")
            }
            val packed = UmaCrypto.pack(
                UmaCrypto.makeSid("777", udid),
                udidRaw,
                authBytes,
                linkedMapOf("response_code" to 1, "data" to respData),
                udid,
            )
            Response.Builder()
                .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
        }

        val offlineHttp = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = offlineHttp, udidStr = udid, deviceId = "ab".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 777L, authKeyHex = authHex, steamId = "76561198000000003", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )
        val brain = BrainClient("http://127.0.0.1:9999", "test-key", offlineHttp)
        val runner = CareerRunner(fastSleep = true, catalog = Catalog(createRepoAssetSource()))

        val snap = runner.runSync(
            client = umaClient,
            brain = brain,
            skillOptions = mapOf(
                "purchase_mode" to "auto",
                "fallback_scoremax" to true,
            ),
            loopConfig = mapOf(
                "enabled" to true,
                "rest_min_minutes" to 0.0,
                "rest_max_minutes" to 0.0,
                "tp_refill" to "bottles",
            ),
            scenarioId = 5,
            mode = "scoremaxxer",
            initialState = linkedMapOf("chara_info" to terminalChara(101L, 0)),
            accountData = linkedMapOf(
                "tp_info" to linkedMapOf("current_tp" to 10, "max_tp" to 100),
                "item_list" to listOf(mapOf("item_id" to 32, "number" to 3)),
            ),
            maxSteps = 40,
        )

        val eps = umaCalls.map { it.first }
        assertTrue("item/use_recovery_item" in eps, "Expected Toughness 30 bottle usage in $eps")
        assertTrue("single_mode_venus/start" in eps, "Expected start_career in $eps")
        assertFalse("user/recovery_trainer_point" in eps, "Should not burn carats in bottles-only mode")
        val bottleCall = umaCalls.first { it.first == "item/use_recovery_item" }.second
        assertEquals(32L, JsonCodec.asLong(bottleCall["item_id"]))
        val startCall = umaCalls.first { it.first == "single_mode_venus/start" }.second
        assertEquals("", startCall["button_info"]?.toString() ?: "")
        assertEquals(0, bottlesLeft)
        assertEquals(true, snap["finished"])
        assertEquals(4, JsonCodec.asInt(snap["loop_runs_completed"]))
    }

    @Test
    fun `catalog calcSuccessionRankPoint matches Global CalcRelationPoint formula`() {
        val catalog = Catalog(createRepoAssetSource())
        val p1 = linkedMapOf<String, Any?>(
            "trained_chara_id" to 9400L,
            "card_id" to 101401,
            "win_saddle_id_array" to listOf(10, 11, 1),
            "succession_chara_array" to listOf(
                mapOf("position_id" to 10, "card_id" to 100101, "win_saddle_id_array" to listOf(10, 1)),
                mapOf("position_id" to 20, "card_id" to 101001, "win_saddle_id_array" to listOf(11)),
            ),
        )
        val p2 = linkedMapOf<String, Any?>(
            "trained_chara_id" to 1620L,
            "card_id" to 100401,
            "win_saddle_id_array" to listOf(10, 12, 1),
            "succession_chara_array" to listOf(
                mapOf("position_id" to 10, "card_id" to 100201, "win_saddle_id_array" to listOf(12)),
                mapOf("position_id" to 20, "card_id" to 100701, "win_saddle_id_array" to listOf(13)),
            ),
        )
        assertEquals(117, catalog.calcSuccessionRankPoint(101001, p1, p2))
        assertEquals(100, catalog.calcSuccessionRankPoint(101001, p1, p1))
    }

    @Test
    fun `career runner auto loop pauses cleanly when friend card is not offered instead of sending unoffered viewer`() {
        val udid = "00000000-0000-4000-8000-000000000104"
        val udidRaw = UmaCrypto.getRawUdid(udid)
        val authHex = "66".repeat(48)
        val authBytes = UmaCrypto.hexToBytes(authHex)
        val eps = mutableListOf<String>()
        var reloadCount = 0

        val chara = linkedMapOf<String, Any?>(
            "single_mode_chara_id" to 301L,
            "card_id" to 101001,
            "scenario_id" to 5,
            "turn" to 78,
            "playing_state" to 5,
            "state" to 3,
            "skill_point" to 0,
            "talent_level" to 5,
            "race_running_style" to 2,
            "succession_trained_chara_id_1" to 9400L,
            "succession_trained_chara_id_2" to 1620L,
            "support_card_array" to listOf(
                mapOf("position" to 1, "support_card_id" to 30137),
                mapOf("position" to 2, "support_card_id" to 30134),
                mapOf("position" to 3, "support_card_id" to 30101),
                mapOf("position" to 4, "support_card_id" to 30010),
                mapOf("position" to 5, "support_card_id" to 30078),
                mapOf("position" to 6, "support_card_id" to 30126, "owner_viewer_id" to 495107810176L, "limit_break_count" to 4),
            ),
            "skill_array" to emptyList<Any?>(),
            "skill_tips_array" to emptyList<Any?>(),
        )

        val interceptor = Interceptor { chain ->
            val req = chain.request()
            if (req.url.toString().startsWith("http://127.0.0.1:9997")) {
                return@Interceptor Response.Builder()
                    .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json".toMediaType())).build()
            }
            val ep = req.url.encodedPath.removePrefix("/umamusume/")
            eps.add(ep)
            val respData: LinkedHashMap<String, Any?> = when (ep) {
                "single_mode_venus/factor_select" -> linkedMapOf(
                    "chara_info" to chara,
                    "single_mode_factor_select_common" to linkedMapOf("select_lottery_id" to 1),
                )
                "single_mode_venus/finish" -> linkedMapOf(
                    "chara_info" to chara + ("state" to 2),
                    "single_mode_finish_common" to linkedMapOf("trained_chara" to linkedMapOf("rank_score" to 20000)),
                )
                "load/index" -> linkedMapOf(
                    "user_info" to linkedMapOf("viewer_id" to 779L, "name" to "NoFriend"),
                    "tp_info" to linkedMapOf("current_tp" to 60, "max_tp" to 100, "max_recovery_time" to 0),
                    "item_list" to listOf(mapOf("item_id" to 59, "number" to 50000)),
                    "trained_chara_array" to listOf(
                        mapOf("trained_chara_id" to 9400L, "card_id" to 101401),
                        mapOf("trained_chara_id" to 1620L, "card_id" to 100401),
                    ),
                )
                "pre_single_mode/index" -> linkedMapOf(
                    "friend_support_card_data" to linkedMapOf(
                        "summary_user_info_array" to listOf(mapOf("viewer_id" to 10001L, "support_card_id" to 30001, "friend_state" to 0)),
                        "support_card_data_array" to listOf(mapOf("viewer_id" to 10001L, "support_card_id" to 30001, "limit_break_count" to 4, "exp" to 100)),
                    ),
                )
                "pre_single_mode/friend_support_card_reload" -> {
                    reloadCount += 1
                    linkedMapOf(
                        "summary_user_info_array" to listOf(mapOf("viewer_id" to (20000L + reloadCount), "support_card_id" to 30002, "friend_state" to 0)),
                        "support_card_data_array" to listOf(mapOf("viewer_id" to (20000L + reloadCount), "support_card_id" to 30002, "limit_break_count" to 4, "exp" to 100)),
                    )
                }
                else -> error("Unexpected endpoint $ep")
            }
            val packed = UmaCrypto.pack(
                UmaCrypto.makeSid("779", udid),
                udidRaw,
                authBytes,
                linkedMapOf("response_code" to 1, "data" to respData),
                udid,
            )
            Response.Builder()
                .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(packed.toResponseBody("application/x-msgpack".toMediaType())).build()
        }

        val http = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = http, udidStr = udid, deviceId = "ef".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 779L, authKeyHex = authHex, steamId = "76561198000000004", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )
        val brain = BrainClient("http://127.0.0.1:9997", "test-key", http)
        val runner = CareerRunner(fastSleep = true, catalog = Catalog(createRepoAssetSource()))
        val snap = runner.runSync(
            client = umaClient,
            brain = brain,
            skillOptions = mapOf("purchase_mode" to "auto"),
            loopConfig = mapOf("enabled" to true, "rest_min_minutes" to 0.0, "rest_max_minutes" to 0.0, "tp_refill" to "stop"),
            scenarioId = 5,
            mode = "parent_farmer",
            initialState = linkedMapOf("chara_info" to chara),
            maxSteps = 20,
        )
        assertEquals(5, reloadCount)
        assertFalse("single_mode_venus/start" in eps)
        assertEquals(true, snap["finished"])
        val res = JsonCodec.asMap(snap["result"])!!
        assertEquals("loop_paused", res["reason"])
    }

    @Test
    fun `career runner manual mode pauses cleanly at turn 78 without buying skills or finishing`() {
        val udid = "00000000-0000-4000-8000-000000000078"
        val authHex = "77".repeat(48)
        val umaCalls = mutableListOf<String>()
        val interceptor = Interceptor { chain ->
            val req = chain.request()
            if (req.url.toString().startsWith("http://127.0.0.1:9998")) {
                return@Interceptor Response.Builder()
                    .request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body("""{"ok":true}""".toResponseBody("application/json".toMediaType())).build()
            }
            umaCalls.add(req.url.encodedPath)
            error("Unexpected game call ${req.url.encodedPath}")
        }
        val http = OkHttpClient.Builder().addInterceptor(interceptor).build()
        val umaClient = UmaClient(
            http = http, udidStr = udid, deviceId = "cd".repeat(20), deviceName = "Windows PC",
            graphicsDevice = "Direct3D 11", ipAddress = "127.0.0.1", platformOs = DeviceIdentity.PORTABLE_WINDOWS_OS,
            viewerId = 778L, authKeyHex = authHex, steamId = "76561198000000078", steamTicket = "",
            appVer = UmaClient.DEFAULT_APP_VER, resVer = "10008795", provider = null, timing = null,
        )
        val brain = BrainClient("http://127.0.0.1:9998", "test-key", http)
        val runner = CareerRunner(fastSleep = true, catalog = Catalog(createRepoAssetSource()))
        val snap = runner.runSync(
            client = umaClient,
            brain = brain,
            skillOptions = mapOf("purchase_mode" to "manual"),
            loopConfig = mapOf("enabled" to true, "tp_refill" to "bottles"),
            scenarioId = 5,
            mode = "scoremaxxer",
            initialState = linkedMapOf(
                "chara_info" to linkedMapOf(
                    "single_mode_chara_id" to 201L,
                    "card_id" to 100101,
                    "scenario_id" to 5,
                    "turn" to 78,
                    "playing_state" to 5,
                    "state" to 3,
                    "skill_point" to 500,
                )
            ),
            maxSteps = 10,
        )
        assertTrue(umaCalls.isEmpty())
        assertEquals(true, snap["finished"])
        val res = JsonCodec.asMap(snap["result"])!!
        assertEquals("manual_skills_ready", res["reason"])
    }
}

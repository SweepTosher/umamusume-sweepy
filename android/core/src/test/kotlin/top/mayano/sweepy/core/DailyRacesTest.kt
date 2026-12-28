package top.mayano.sweepy.core

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.test.assertTrue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DailyRacesTest {
    @Test fun trialsRecoverOnceAndRespectRemainingRp() {
        val id = "11223344-5566-7788-99aa-bbccddeeff00"
        val index = "team_stadium/index"
        val end = "team_stadium/all_race_end"
        val load = "load/index"
        val session = "tool/start_session"
        for (case in listOf("once", "expired", "pending", "timeout", "partial", "missing", "replay")) {
            val sent = mutableListOf<String>()
            val http = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val path = chain.request().url.pathSegments.takeLast(2).joinToString("/")
                sent.add(path)
                var code = 1
                val data = when (path) {
                    index -> {
                        if (case == "expired" || (case == "once" && sent.size == 1)) code = 201
                        val pending = case in listOf("pending", "timeout") || (case == "replay" && session in sent)
                        mapOf("rp_info" to mapOf("current_rp" to 2), "race_status" to if (pending) 2 else 0)
                    }
                    "team_stadium/opponent_list" -> mapOf("opponent_info_array" to listOf(mapOf("strength" to 2)))
                    "team_stadium/start" -> mapOf(
                        "rp_info" to if (case == "missing") null else mapOf("current_rp" to 0),
                        "last_checked_round" to 1,
                        "race_result_array" to listOf(1, 2, 2, 4, 7).map { mapOf("round" to it) },
                    )
                    "team_stadium/replay_check" -> {
                        if (case == "replay") code = 201
                        emptyMap()
                    }
                    end -> {
                        if (case == "timeout") throw java.net.SocketTimeoutException("lost settlement")
                        if (case == "replay") mapOf("rp_info" to mapOf("current_rp" to 0), "final_win_type" to 1)
                        else mapOf("rp_info" to mapOf("max_rp" to 5))
                    }
                    load -> {
                        if (case == "pending") code = 201
                        mapOf("rp_info" to mapOf("current_rp" to 0))
                    }
                    else -> emptyMap()
                }
                val body = UmaCrypto.pack(UmaCrypto.makeSid("1", id), UmaCrypto.getRawUdid(id), ByteArray(48),
                    mapOf("response_code" to code, "data" to data), id)
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("offline").body(body.toResponseBody()).build()
            }.build()
            UmaClient(http, id, "test", "test", "test", "192.0.2.5", "test", 1L, "00".repeat(48),
                "1", "", "1.36.0", "1", null, null).use { client ->
                val done = CountDownLatch(1)
                val runner = DailyRaces(object : AssetSource {
                    override fun readBytes(relativePath: String): ByteArray? = null
                }) { if (!it) done.countDown() }
                runner.start(client, mapOf("user_item" to emptyList<Int>()), mapOf("humanize_timings" to false),
                    listOf("team_stadium")) {}
                assertTrue(done.await(15, TimeUnit.SECONDS), case)
                val success = case in listOf("once", "partial", "missing", "replay")
                val state = runner.snapshot()
                assertEquals(if (success) "finished" else "error", state["status"], case)
                val results = JsonCodec.asMap(state["results"])!!
                assertEquals(success, JsonCodec.asMap(results["team_stadium"])!!["ok"], case)
                val expected = when (case) {
                    "expired" -> listOf(index, session, load, index)
                    "pending" -> listOf(index, end, load, session, load)
                    "timeout" -> listOf(index, end)
                    "replay" -> {
                        assertEquals("Played 1 · 1 win", JsonCodec.asMap(results["team_stadium"])!!["summary"])
                        listOf(index, "team_stadium/opponent_list", "team_stadium/decide_frame_order",
                            "team_stadium/start", "team_stadium/replay_check", session, load, index, end, load)
                    }
                    else -> (if (case == "once") listOf(index, session, load) else emptyList()) +
                        listOf(index, "team_stadium/opponent_list", "team_stadium/decide_frame_order",
                            "team_stadium/start", "team_stadium/replay_check", "team_stadium/replay_check", end, load)
                }
                assertEquals(expected, sent, case)
            }
        }
    }

    @Test fun legendUsesNextBestAcrossOutfits() {
        val agnes = mapOf("trained_chara_id" to 1, "card_id" to 101901, "rank_score" to 31000,
            "proper_ground_turf" to 8, "proper_distance_middle" to 7)
        val alternate = agnes + mapOf("trained_chara_id" to 2, "card_id" to 101902)
        val oguri = agnes + mapOf("trained_chara_id" to 3, "card_id" to 100601, "rank_score" to 28000)
        assertEquals(oguri, pickRacer(listOf(agnes, alternate, oguri), "turf", 2000, 1019))
        assertNull(pickRacer(listOf(agnes, alternate), "turf", 2000, 1019))
    }

    @Test fun highestScoreRequiresBothAptitudes() {
        val mile = mapOf("trained_chara_id" to 1, "rank_score" to 20000, "proper_ground_turf" to 7,
            "proper_distance_mile" to 8, "proper_distance_middle" to 6)
        val medium = mile + mapOf("trained_chara_id" to 2, "rank_score" to 19000, "proper_distance_middle" to 7)
        val dirt = mile + mapOf("trained_chara_id" to 3, "rank_score" to 30000, "proper_ground_turf" to 6)
        val roster = listOf(dirt, medium, mile)
        assertEquals(mile, pickRacer(roster, "turf", 1600))
        assertEquals(medium, pickRacer(roster, "turf", 2400))
        assertNull(pickRacer(roster, "turf", 2500))
    }

    @Test fun parityMaintenanceClubGatingTallyAndStyleClamp() {
        val id = "11223344-5566-7788-99aa-bbccddeeff00"
        fun pack(code: Int, data: Map<String, Any?>) =
            UmaCrypto.pack(UmaCrypto.makeSid("1", id), UmaCrypto.getRawUdid(id), ByteArray(48),
                mapOf("response_code" to code, "data" to data), id)

        val sent102 = mutableListOf<String>()
        val http102 = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.pathSegments.takeLast(2).joinToString("/")
            sent102.add(path)
            val (code, data) = when (path) {
                "daily_race/index" -> 1 to mapOf("daily_race_record_array" to listOf(mapOf("daily_race_id" to 4, "is_cleared" to 1)))
                "daily_race_skip/race_skip" -> 102 to emptyMap()
                "load/index" -> 1 to mapOf("item_list" to listOf(mapOf("item_id" to 96, "number" to 0)))
                else -> 1 to emptyMap()
            }
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(pack(code, data).toResponseBody()).build()
        }.build()
        UmaClient(http102, id, "test", "test", "test", "127.0.0.1", "test", 1L, "00".repeat(48),
            "1", "", "1.36.0", "1", null, null).use { client ->
            client.itemMap[96] = 3
            val done = CountDownLatch(1)
            val runner = DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                if (!it) done.countDown()
            }
            val acct = mapOf("trained_chara_array" to listOf(mapOf(
                "trained_chara_id" to 10L, "card_id" to 100101, "rank_score" to 25000,
                "proper_ground_turf" to 8, "proper_distance_mile" to 8, "running_style" to 5,
            )))
            runner.start(client, acct, mapOf("humanize_timings" to false, "daily_race_id" to 4), listOf("daily_races")) {}
            assertTrue(done.await(10, TimeUnit.SECONDS))
            val res = JsonCodec.asMap(JsonCodec.asMap(runner.snapshot()["results"])!!["daily_races"])!!
            assertEquals(true, res["ok"])
            assertEquals(0, client.itemMap[96])
        }

        for (maintCode in listOf(920, 101)) {
            val paths = mutableListOf<String>()
            val httpM = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val path = chain.request().url.pathSegments.takeLast(2).joinToString("/")
                paths.add(path)
                val (code, data) = when (path) {
                    "daily_race/index" -> maintCode to emptyMap()
                    "circle/room_enter" -> 1 to mapOf("circle_item_request_array" to emptyList<Any>())
                    "load/index" -> 1 to mapOf("item_list" to emptyList<Any>())
                    else -> 1 to emptyMap()
                }
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(200).message("OK").body(pack(code, data).toResponseBody()).build()
            }.build()
            UmaClient(httpM, id, "test", "test", "test", "127.0.0.1", "test", 1L, "00".repeat(48),
                "1", "", "1.36.0", "1", null, null).use { client ->
                val done = CountDownLatch(1)
                val runner = DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                    if (!it) done.countDown()
                }
                val clubAcct = mapOf("user_info" to mapOf("viewer_id" to 1L), "circle_data" to mapOf("circle_info" to mapOf("circle_id" to 77)))
                runner.start(client, clubAcct,
                    mapOf("humanize_timings" to false), listOf("daily_races", "club")) {}
                assertTrue(done.await(10, TimeUnit.SECONDS))
                if (maintCode == 920) {
                    assertTrue("circle/room_enter" in paths)
                    assertEquals("finished", runner.snapshot()["status"])
                } else {
                    assertTrue("circle/room_enter" !in paths)
                    assertEquals("error", runner.snapshot()["status"])
                }
            }
        }

        val clubPaths = mutableListOf<String>()
        var clubDone = false
        val httpClub = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.pathSegments.takeLast(2).joinToString("/")
            clubPaths.add(path)
            val rows = if (!clubDone) {
                listOf(mapOf("id" to 1, "viewer_id" to 1L, "item_id" to 1, "state" to 1, "received" to 0, "end_time" to "2099-01-01 00:00:00"))
            } else {
                listOf(mapOf("id" to 2, "viewer_id" to 1L, "item_id" to 1, "state" to 1, "received" to 0, "end_time" to "2099-01-01 00:00:00"))
            }
            val donates = if (!clubDone) {
                listOf(mapOf("request_id" to 1, "viewer_id" to 200L, "item_num" to 3))
            } else {
                listOf(mapOf("request_id" to 2, "viewer_id" to 200L, "item_num" to 10))
            }
            val users = if (!clubDone) emptyList() else listOf(mapOf("viewer_id" to 1L, "item_request_end_time" to "2099-01-01 00:00:00"))
            val data = if (path == "circle/room_enter") {
                mapOf("circle_item_request_array" to rows, "circle_item_donate_array" to donates, "circle_user_array" to users)
            } else {
                emptyMap()
            }
            okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(pack(1, data).toResponseBody()).build()
        }.build()
        val clubAcct2 = mapOf("user_info" to mapOf("viewer_id" to 1L), "circle_data" to mapOf("circle_info" to mapOf("circle_id" to 9)))
        UmaClient(httpClub, id, "test", "test", "test", "127.0.0.1", "test", 1L, "00".repeat(48),
            "1", "", "1.36.0", "1", null, null).use { client ->
            val d1 = CountDownLatch(1)
            DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                if (!it) d1.countDown()
            }.start(client, clubAcct2, mapOf("humanize_timings" to false, "club_shoe_id" to 1), listOf("club")) {}
            assertTrue(d1.await(10, TimeUnit.SECONDS))
            assertTrue("circle_item_request/receive" !in clubPaths)
            assertTrue("circle_chat/send_item_request" !in clubPaths)

            clubPaths.clear()
            clubDone = true
            val d2 = CountDownLatch(1)
            DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                if (!it) d2.countDown()
            }.start(client, clubAcct2, mapOf("humanize_timings" to false, "club_shoe_id" to 1), listOf("club")) {}
            assertTrue(d2.await(10, TimeUnit.SECONDS))
            assertTrue("circle_item_request/receive" in clubPaths)
            assertTrue("circle_chat/send_item_request" !in clubPaths)
        }

        val tallyPaths = mutableListOf<String>()
        var ttMode = "tally_pending"
        var capturedDecideOpp: Map<String, Any?>? = null
        val httpTt = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val path = req.url.pathSegments.takeLast(2).joinToString("/")
            tallyPaths.add(path)
            if (path == "team_stadium/decide_frame_order") {
                val buf = okio.Buffer()
                req.body?.writeTo(buf)
                val unpacked = JsonCodec.asMap(UmaCrypto.unpack(buf.readByteArray(), id).payload)
                capturedDecideOpp = JsonCodec.asMap(unpacked?.get("opponent_info"))
            }
            val data = when (path) {
                "team_stadium/index" -> when (ttMode) {
                    "tally_pending" -> mapOf("term_state" to 2, "race_status" to 2, "rp_info" to mapOf("current_rp" to 1))
                    else -> mapOf("term_state" to 1, "race_status" to 1, "rp_info" to mapOf("current_rp" to 1))
                }
                "team_stadium/start" -> mapOf("race_result_array" to listOf(mapOf("round" to null), mapOf("round" to 2)), "rp_info" to mapOf("current_rp" to 0))
                "team_stadium/all_race_end" -> mapOf("final_win_type" to 1, "rp_info" to mapOf("current_rp" to 0))
                else -> emptyMap()
            }
            okhttp3.Response.Builder().request(req).protocol(okhttp3.Protocol.HTTP_1_1)
                .code(200).message("OK").body(pack(1, data).toResponseBody()).build()
        }.build()
        UmaClient(httpTt, id, "test", "test", "test", "127.0.0.1", "test", 1L, "00".repeat(48),
            "1", "", "1.36.0", "1", null, null).use { client ->
            val dt1 = CountDownLatch(1)
            DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                if (!it) dt1.countDown()
            }.start(client, mapOf("user_item" to emptyList<Any>()), mapOf("humanize_timings" to false), listOf("team_stadium")) {}
            assertTrue(dt1.await(10, TimeUnit.SECONDS))
            assertTrue("team_stadium/opponent_list" !in tallyPaths)
            assertTrue("team_stadium/all_race_end" in tallyPaths)

            tallyPaths.clear()
            ttMode = "rs1"
            val dt2 = CountDownLatch(1)
            DailyRaces(object : AssetSource { override fun readBytes(relativePath: String): ByteArray? = null }) {
                if (!it) dt2.countDown()
            }.start(client, mapOf("user_item" to emptyList<Any>()), mapOf("humanize_timings" to false), listOf("team_stadium"), accountStale = true) {}
            assertTrue(dt2.await(10, TimeUnit.SECONDS))
            assertEquals("load/index", tallyPaths.first())
            assertTrue("team_stadium/opponent_list" !in tallyPaths)
            assertTrue("team_stadium/replay_check" in tallyPaths)
            assertEquals(
                setOf("strength", "opponent_viewer_id", "evaluation_point", "user_info", "team_data_array", "trained_chara_array", "winning_reward_guarantee_status"),
                capturedDecideOpp?.keys,
            )
        }
    }
}

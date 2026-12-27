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
}

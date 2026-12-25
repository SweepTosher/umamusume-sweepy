package top.mayano.sweepy.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DailyRacesTest {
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

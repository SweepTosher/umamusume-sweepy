package top.mayano.sweepy.core

import java.nio.file.Files
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.math.ln
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class TimingDnaTest {
    @Test fun rateLimitStopsRefreshAndSubsequentLogin() {
        for (truncated in listOf(false, true)) {
            var sends = 0
            val http = okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                sends++
                check(sends == 1)
                val date = ZonedDateTime.now(java.time.ZoneOffset.UTC).plusSeconds(120)
                val header = if (truncated) date.format(DateTimeFormatter.RFC_1123_DATE_TIME) else "120"
                val body = if (truncated) object : okhttp3.ResponseBody() {
                    private val bytes = okio.Buffer().writeUtf8("busy")
                    override fun contentLength() = 100L
                    override fun contentType() = null
                    override fun source() = bytes
                } else "busy".toResponseBody()
                okhttp3.Response.Builder().request(chain.request()).protocol(okhttp3.Protocol.HTTP_1_1)
                    .code(429).message("Too many requests").header("Retry-After", header)
                    .body(body).build()
            }.build()
            UmaClient(
                http, "11223344-5566-7788-99aa-bbccddeeff00", "device", "test", "gpu",
                "192.0.2.5", "test", 1L, "11".repeat(48), "1", "", "1.36.0", "1", null, null,
            ).use { client ->
                val failure = assertFailsWith<StateRecoveryException> { client.refreshAccount() }
                assertEquals(429, failure.code)
                assertEquals("abort", failure.recovery)
                assertTrue(failure.message.orEmpty().contains("120s") || failure.message.orEmpty().contains("119s"))
                assertFailsWith<StateRecoveryException> { client.login() }
                assertFailsWith<StateRecoveryException> { client.call("team_stadium/index") }
                assertEquals(1, sends)
            }
        }
    }

    private fun lag1Autocorr(xs: List<Double>): Double {
        if (xs.size < 3) return 0.0
        val mean = xs.average()
        var num = 0.0
        var den = 0.0
        for (i in xs.indices) {
            val d = xs[i] - mean
            den += d * d
            if (i > 0) num += d * (xs[i - 1] - mean)
        }
        return if (den > 1e-12) num / den else 0.0
    }

    @Test
    fun tier1AndTier2UniqueAcrossUsersAndSessions() {
        val dir = Files.createTempDirectory("sweepy-timing-dna")
        try {
            val f1 = dir.resolve("u1.timing_dna")
            val f2 = dir.resolve("u2.timing_dna")
            Files.writeString(f1, "2345678\n")
            Files.writeString(f2, "8765432\n")

            val u1 = TimingDna(f1)
            val u2 = TimingDna(f2)
            assertNotEquals(u1.seed, u2.seed)

            val s1 = TimingDna(f1)
            val s2 = TimingDna(f1)
            assertEquals(s1.seed, s2.seed)
            assertNotEquals(s1.sessionSeed, s2.sessionSeed)

            val seq1 = List(12) { s1.sampleEndpointDelay("single_mode_venus/exec_command", allowDistraction = false) }
            val seq2 = List(12) { s2.sampleEndpointDelay("single_mode_venus/exec_command", allowDistraction = false) }
            assertNotEquals(seq1, seq2)

            val tasks = listOf("daily_races", "daily_legend_race", "club", "team_stadium")
            val distinctOrders = (1..20).map { TimingDna(f1).orderTasks(tasks, humanize = true) }.toSet()
            assertTrue(distinctOrders.size > 1, "Expected varied task orders across sessions")
        } finally {
            dir.toFile().deleteRecursively()
        }
    }

    @Test
    fun tier3AndTier4RunsFlowContextAndDecoupling() {
        val dir = Files.createTempDirectory("sweepy-timing-t34")
        try {
            val f = dir.resolve(".timing_dna")
            Files.writeString(f, "4433221\n")
            val dna = TimingDna(f, turnMin = 1.6, turnMax = 3.7)

            val runSeqs = (1..8).map {
                dna.beginRun("career")
                List(6) { dna.sampleEndpointDelay("single_mode_venus/check_event", allowDistraction = false) }
            }.toSet()
            assertEquals(8, runSeqs.size)

            dna.beginRun("career")
            val series = List(1500) {
                ln(dna.sampleEndpointDelay("single_mode_venus/exec_command", allowDistraction = false))
            }
            val r1 = lag1Autocorr(series)
            assertTrue(r1 > 0.05, "Expected positive AR(1) lag-1 autocorrelation, got $r1")

            val evFirst = List(400) {
                dna.sampleEndpointDelay("single_mode_venus/check_event", streak = 0, allowDistraction = false)
            }.average()
            val evStreak = List(400) {
                dna.sampleEndpointDelay("single_mode_venus/check_event", streak = 4, allowDistraction = false)
            }.average()
            assertTrue(evStreak < evFirst * 0.85, "Expected streak speedup: first=$evFirst streak=$evStreak")

            val sk1 = List(300) {
                dna.sampleEndpointDelay("single_mode_venus/gain_skills", itemCount = 1, allowDistraction = false)
            }.average()
            val sk8 = List(300) {
                dna.sampleEndpointDelay("single_mode_venus/gain_skills", itemCount = 8, allowDistraction = false)
            }.average()
            assertTrue(sk8 > sk1 * 1.9, "Expected skill-count scaling: sk1=$sk1 sk8=$sk8")

            val craneAvg = List(120) {
                dna.sampleEndpointDelay("single_mode_venus/minigame_end", itemCount = 9, allowDistraction = false)
            }.average()
            assertTrue(craneAvg in 14.0..48.0, "Expected realistic crane delay band, got $craneAvg")

            val earlyTurn = List(350) {
                dna.sampleTurnDelay(turn = 8, lowEnergy = false, afterFailure = false)
            }.average()
            val lateFailTurn = List(350) {
                dna.sampleTurnDelay(turn = 62, lowEnergy = true, afterFailure = true)
            }.average()
            assertTrue(lateFailTurn > earlyTurn + 1.0, "Expected context turn slowdown: early=$earlyTurn lateFail=$lateFailTurn")

            val nowMs = System.nanoTime() / 1_000_000L
            val remPartial = dna.remainingWaitSeconds(4.0, nowMs - 1500L, minMicroSeconds = 0.14)
            assertTrue(remPartial in 2.0..2.8, "Expected elapsed-subtracted wait, got $remPartial")
            val remMicro = dna.remainingWaitSeconds(1.2, nowMs - 3500L, minMicroSeconds = 0.14)
            assertTrue(remMicro in (0.14 * 0.65)..(0.14 * 1.45), "Expected micro wait, got $remMicro")

            dna.disabled = true
            assertEquals(0.0, dna.sampleEndpointDelay("single_mode_venus/exec_command"))
            assertEquals(0.0, dna.sampleTurnDelay(turn = 20))
            assertTrue(dna.sampleEndpointDelay("daily_race/index", ignoreDisabled = true) > 0.2)
            assertTrue(dna.sampleBrowsePause(1.0, 2.5, ignoreDisabled = true) > 0.15)
        } finally {
            dir.toFile().deleteRecursively()
        }
    }

    @Test
    fun errorRetryEscalationAndPolicyParity() {
        val dir = Files.createTempDirectory("sweepy-timing-retry")
        try {
            val f = dir.resolve(".timing_dna")
            Files.writeString(f, "5544332\n")
            val dna = TimingDna(f, disabled = false)

            val cool0 = List(150) { dna.sampleErrorRetryDelayMs("cooltime", 0) }
            val cool2 = List(150) { dna.sampleErrorRetryDelayMs("cooltime", 2) }
            assertTrue(cool0.min() >= 1000L, "Expected cooltime >= 1000ms, got ${cool0.min()}")
            assertTrue(cool2.average() > cool0.average() * 1.5)

            val dlg0 = List(150) { dna.sampleErrorRetryDelayMs("dialog", 0) }
            val dlg1 = List(150) { dna.sampleErrorRetryDelayMs("dialog", 1) }
            val dlg2 = List(150) { dna.sampleErrorRetryDelayMs("dialog", 2) }
            assertTrue(dlg0.min() >= 1500L)
            assertTrue(dlg0.average() < dlg1.average())
            assertTrue(dlg1.average() < dlg2.average())

            val dc0 = List(100) { dna.sampleErrorRetryDelayMs("day_change", 0) }
            assertTrue(dc0.min() >= 1800L)

            val ra = dna.sampleErrorRetryDelayMs("dialog", 0, retryAfterSec = 5.0)
            assertTrue(ra >= 5500L)
            for (disabled in listOf(true, false)) {
                dna.disabled = disabled
                assertTrue(dna.sampleErrorRetryDelayMs("dialog", 0, retryAfterSec = 120.0) >= 120_000L)
            }

            assertEquals("rebootstrap_and_reconcile", UmaClient.RECOVERY_POLICIES[1503]?.recovery)
            assertEquals("abort", UmaClient.RECOVERY_POLICIES[101]?.recovery)
            assertEquals("abort", UmaClient.RECOVERY_POLICIES[203]?.recovery)
            assertEquals("abort", UmaClient.RECOVERY_POLICIES[212]?.recovery)
            assertEquals("abort", UmaClient.RECOVERY_POLICIES[2512]?.recovery)
            assertTrue("daily_race/index" in UmaClient.READ_ONLY_RETRY_ENDPOINTS)
            assertTrue("trained_chara/load" in UmaClient.READ_ONLY_RETRY_ENDPOINTS)

            val client = UmaClient(
                http = okhttp3.OkHttpClient(),
                udidStr = "11223344-5566-7788-99aa-bbccddeeff00",
                deviceId = "22".repeat(16),
                deviceName = "TestPC",
                graphicsDevice = "TestGPU",
                ipAddress = "192.0.2.5",
                platformOs = "Windows 11",
                viewerId = 123456789L,
                authKeyHex = "11".repeat(48),
                steamId = "76561198000000001",
                steamTicket = "AA".repeat(64),
                appVer = "1.36.0",
                resVer = "10008200",
                provider = null,
                timing = dna,
            )
            client.refreshCachedAccountState(mapOf("user_item" to mapOf("item_id" to 95, "number" to 0)))
            assertEquals(0, client.itemMap[95])
        } finally {
            dir.toFile().deleteRecursively()
        }
    }
}

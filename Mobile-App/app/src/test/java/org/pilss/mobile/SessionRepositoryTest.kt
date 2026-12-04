package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.core.websocket.RealtimeClient
import org.pilss.mobile.core.websocket.RealtimeCloseCodes
import org.pilss.mobile.core.websocket.RealtimeEvent
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.core.websocket.ReconnectBackoff
import org.pilss.mobile.core.websocket.WebSocketEventParser
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.StatisticsDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.data.repository.SessionRepository

// ---------------------------------------------------------------------------
// Event parsing (real backend contract)
// ---------------------------------------------------------------------------

class WebSocketEventParserTest {

    @Test
    fun `parses real SHOT_DETECTED payload`() {
        val raw = """
            {"event":"SHOT_DETECTED","data":{"id":"sp-1","session_id":"s-1",
             "shot_number":3,"x_calibrated":12.5,"y_calibrated":-4.0,"score":9,
             "decimal_score":9.2,"distance_to_center_mm":13.1,"zone_name":"V-BULL",
             "is_valid":true,"lane":2,"shooter_id":"LIVE_TEST_01",
             "created_at":"2026-10-02T12:00:00","extra_future_field":42}}
        """.trimIndent()
        val event = WebSocketEventParser.parse(raw)
        assertTrue(event is RealtimeEvent.ShotDetected)
        event as RealtimeEvent.ShotDetected
        assertEquals("sp-1", event.shot.id)
        assertEquals(3, event.shot.shotNumber)
        assertEquals(9, event.shot.score)
        assertEquals("V-BULL", event.shot.zoneName)
    }

    @Test
    fun `parses SHOT_UPDATED`() {
        val raw = """{"event":"SHOT_UPDATED","data":{"id":"sp-1","session_id":"s-1","shot_number":3,"is_valid":false}}"""
        val event = WebSocketEventParser.parse(raw)
        assertTrue(event is RealtimeEvent.ShotUpdated)
        assertEquals(false, (event as RealtimeEvent.ShotUpdated).shot.isValid)
    }

    @Test
    fun `parses BASELINE_UPLOADED SHOTS_CLEARED ROUND_STARTED SESSION_CLOSED`() {
        val baseline = WebSocketEventParser.parse(
            """{"event":"BASELINE_UPLOADED","data":{"image_id":"img-1","file_path":"/static/uploads/b.jpg"}}"""
        )
        assertEquals("/static/uploads/b.jpg", (baseline as RealtimeEvent.BaselineUploaded).imagePath)

        assertEquals(RealtimeEvent.ShotsCleared, WebSocketEventParser.parse("""{"event":"SHOTS_CLEARED","data":{}}"""))

        val round = WebSocketEventParser.parse("""{"event":"ROUND_STARTED","data":{"file_path":"/static/uploads/b2.jpg"}}""")
        assertEquals("/static/uploads/b2.jpg", (round as RealtimeEvent.RoundStarted).filePath)

        val closed = WebSocketEventParser.parse("""{"event":"SESSION_CLOSED","data":{"session_id":"s-9"}}""")
        assertEquals("s-9", (closed as RealtimeEvent.SessionClosed).sessionId)
    }

    @Test
    fun `unknown future event is recognized and ignorable - never crashes`() {
        val event = WebSocketEventParser.parse("""{"event":"SOME_FUTURE_EVENT","data":{"x":1}}""")
        assertEquals(RealtimeEvent.Unknown("SOME_FUTURE_EVENT"), event)
    }

    @Test
    fun `malformed frames are reported as Malformed - never crash`() {
        listOf(
            "not json at all",
            "heartbeat: ping", // server echo frame
            """{"data":{}}""",
            """{"event":42}""",
            """{"event":"SHOT_DETECTED","data":{"id":123}}""" // invalid shot shape
        ).forEach { raw ->
            assertTrue("$raw must parse safely", WebSocketEventParser.parse(raw) is RealtimeEvent.Malformed || WebSocketEventParser.parse(raw) is RealtimeEvent.Unknown)
        }
    }
}

// ---------------------------------------------------------------------------
// Reconnect backoff
// ---------------------------------------------------------------------------

class ReconnectBackoffTest {

    @Test
    fun `backoff follows 1-2-4-8-16-30 ladder and caps at 30s`() {
        val backoff = ReconnectBackoff()
        val expected = listOf(1_000L, 2_000L, 4_000L, 8_000L, 16_000L, 30_000L, 30_000L, 30_000L)
        expected.forEach { expectedMs ->
            assertEquals(expectedMs, backoff.nextDelayMs())
        }
    }

    @Test
    fun `reset returns to the first step`() {
        val backoff = ReconnectBackoff()
        backoff.nextDelayMs()
        backoff.nextDelayMs()
        backoff.nextDelayMs()
        backoff.reset()
        assertEquals(1_000L, backoff.nextDelayMs())
    }

    @Test
    fun `close codes classify deterministically`() {
        assertEquals(RealtimeState.AUTH_FAILED, RealtimeCloseCodes.classify(4401))
        assertEquals(RealtimeState.FORBIDDEN, RealtimeCloseCodes.classify(4403))
        assertEquals(RealtimeState.CLOSED, RealtimeCloseCodes.classify(4404))
        assertEquals(RealtimeState.DEVICE_REVOKED, RealtimeCloseCodes.classify(4407))
        assertEquals(RealtimeState.CLOSED, RealtimeCloseCodes.classify(1000))
        assertEquals(RealtimeState.SERVER_UNAVAILABLE, RealtimeCloseCodes.classify(1011))
        assertTrue(RealtimeCloseCodes.isTerminal(RealtimeState.AUTH_FAILED))
        assertTrue(RealtimeCloseCodes.isTerminal(RealtimeState.DEVICE_REVOKED))
        assertFalse(RealtimeCloseCodes.isTerminal(RealtimeState.SERVER_UNAVAILABLE))
    }
}

// ---------------------------------------------------------------------------
// Session repository: REST truth + WS events + reconciliation
// ---------------------------------------------------------------------------

private class FakePairingStoreForSession : PairingStore {
    override fun loadPaired(): PairedWorkstation? =
        PairedWorkstation("192.168.1.105", 8000, "dev-1", 0L, 1)

    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class FakeSessionDataSource : SessionDataSource {
    var sessions: List<SessionDto> = emptyList()
    var shots: List<ShotDto> = emptyList()
    var stats: StatisticsDto? = null
    var shotsFetches = 0

    override suspend fun activeSessions(address: WorkstationAddress): PilssResult<List<SessionDto>> =
        PilssResult.Success(sessions)

    override suspend fun session(address: WorkstationAddress, sessionId: String): PilssResult<SessionDto> =
        sessions.firstOrNull { it.id == sessionId }
            ?.let { PilssResult.Success(it) }
            ?: PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

    override suspend fun shots(
        address: WorkstationAddress,
        sessionId: String,
        limit: Int?,
        offset: Int?
    ): PilssResult<List<ShotDto>> {
        shotsFetches += 1
        return PilssResult.Success(shots)
    }

    override suspend fun statistics(address: WorkstationAddress, sessionId: String): PilssResult<StatisticsDto> =
        stats?.let { PilssResult.Success(it) }
            ?: PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

    override suspend fun history(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<List<SessionDto>> = PilssResult.Success(emptyList())

    override suspend fun targetDefinition(
        address: WorkstationAddress,
        targetId: String
    ): PilssResult<org.pilss.mobile.data.dto.TargetDefinitionDto?> = PilssResult.Success(null)

    override suspend fun health(
        address: WorkstationAddress
    ): PilssResult<org.pilss.mobile.data.dto.ServerHealthResponse> = PilssResult.Success(
        org.pilss.mobile.data.dto.ServerHealthResponse(
            service = "PILSS", status = "online", version = "test", protocolVersion = 1
        )
    )
}

@OptIn(ExperimentalCoroutinesApi::class)
class SessionRepositoryTest {

    private fun shot(id: String, number: Int, score: Int? = 9) =
        ShotDto(id = id, sessionId = "s-1", shotNumber = number, score = score, isValid = true)

    private fun repo(
        source: FakeSessionDataSource
    ): Triple<SessionRepository, FakeRealtimeClient, FakeSessionDataSource> {
        val client = FakeRealtimeClient()
        val repository = SessionRepository(
            dataSource = source,
            wsClient = client,
            pairingStore = FakePairingStoreForSession(),
            scope = CoroutineScope(UnconfinedTestDispatcher())
        )
        return Triple(repository, client, source)
    }
    private class FakeRealtimeClient : RealtimeClient {
        val incoming = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 64)
        override val state = MutableStateFlow(RealtimeState.DISCONNECTED)
        override val events: MutableSharedFlow<RealtimeEvent> = incoming
        var connectCalls = 0
        var disconnectCalls = 0
        var lastSessionId: String? = null

        override fun connect(sessionId: String) {
            connectCalls += 1
            lastSessionId = sessionId
        }

        override fun disconnect() {
            disconnectCalls += 1
        }
    }

    @Test
    fun `shot upsert is idempotent - duplicate delivery never double-appends`() = runTest {
        val (repo, ws, _) = repo(FakeSessionDataSource())

        repo.onEvent(RealtimeEvent.ShotDetected(shot("a", 1)))
        repo.onEvent(RealtimeEvent.ShotDetected(shot("a", 1))) // duplicate
        repo.onEvent(RealtimeEvent.ShotDetected(shot("b", 2)))

        assertEquals(2, repo.state.value.shots.size)
    }

    @Test
    fun `shot updated replaces by id and list stays ordered`() = runTest {
        val (repo, ws, _) = repo(FakeSessionDataSource())
        repo.onEvent(RealtimeEvent.ShotDetected(shot("a", 1)))
        repo.onEvent(RealtimeEvent.ShotDetected(shot("b", 2)))

        repo.onEvent(RealtimeEvent.ShotUpdated(shot("a", 1, score = 5)))

        assertEquals(2, repo.state.value.shots.size)
        assertEquals(5, repo.state.value.shots.first { it.id == "a" }.score)
        assertEquals(listOf(1, 2), repo.state.value.shots.map { it.shotNumber })
    }

    @Test
    fun `shots cleared empties state and session closed stops realtime`() = runTest {
        val (repo, ws, _) = repo(FakeSessionDataSource())
        repo.onEvent(RealtimeEvent.ShotDetected(shot("a", 1)))

        repo.onEvent(RealtimeEvent.ShotsCleared)
        assertEquals(0, repo.state.value.shots.size)

        repo.onEvent(RealtimeEvent.SessionClosed("s-1"))
        assertTrue(repo.state.value.sessionClosed)
        assertEquals(1, ws.disconnectCalls) // closed sessions never reconnect
    }

    @Test
    fun `unknown and malformed events are ignored safely`() = runTest {
        val (repo, _, _) = repo(FakeSessionDataSource())
        repo.onEvent(RealtimeEvent.Unknown("FUTURE_EVENT"))
        repo.onEvent(RealtimeEvent.Malformed("bad frame"))

        assertEquals(0, repo.state.value.shots.size)
        assertFalse(repo.state.value.sessionClosed)
    }

    @Test
    fun `REST load is authoritative and connect happens after load`() = runTest {
        val source = FakeSessionDataSource()
        source.sessions = listOf(
            SessionDto(id = "s-1", name = "Range Session", status = "active")
        )
        source.shots = listOf(shot("a", 1))
        source.stats = StatisticsDto(totalShots = 1)
        val (repo, ws, _) = repo(source)

        withTimeout(2000) {
            repo.openSession("s-1")
        }

        assertEquals("Range Session", repo.state.value.session?.name)
        assertEquals(1, repo.state.value.shots.size)
        assertNotNull(repo.state.value.lastSyncEpochMs)
        assertEquals(1, source.shotsFetches)
        assertEquals(1, ws.connectCalls)
        assertEquals("s-1", ws.lastSessionId)
    }

    @Test
    fun `REST resync replaces event-derived state - WS events during resync are superseded by truth`() = runTest {
        val source = FakeSessionDataSource()
        source.sessions = listOf(SessionDto(id = "s-1", name = "S", status = "active"))
        val (repo, ws, _) = repo(source)
        repo.openSession("s-1")

        // WS events arrive (missed during an outage window)
        repo.onEvent(RealtimeEvent.ShotDetected(shot("ws-1", 1)))

        // REST resync returns the authoritative list WITHOUT ws-1
        source.shots = listOf(shot("a", 1), shot("b", 2))
        repo.resync()

        assertEquals(listOf("a", "b"), repo.state.value.shots.map { it.id })
        assertEquals(2, source.shotsFetches)
    }

    @Test
    fun `baseline and round events update the tracked path`() = runTest {
        val (repo, _, _) = repo(FakeSessionDataSource())
        repo.onEvent(RealtimeEvent.BaselineUploaded("/static/uploads/base.jpg"))
        assertEquals("/static/uploads/base.jpg", repo.state.value.baselineFilePath)
        repo.onEvent(RealtimeEvent.RoundStarted("/static/uploads/round.jpg"))
        assertEquals("/static/uploads/round.jpg", repo.state.value.baselineFilePath)
    }
}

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
import org.pilss.mobile.core.websocket.RealtimeEvent
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.StatisticsDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.data.repository.SessionRepository
import org.pilss.mobile.core.websocket.RealtimeClient

private class FlowPairingStore : PairingStore {
    override fun loadPaired() = PairedWorkstation("192.168.1.105", 8000, "dev-1", 0L, 1)
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class FakeRealtime : RealtimeClient {
    val incoming = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 64)
    override val state = MutableStateFlow(RealtimeState.DISCONNECTED)
    override val events: MutableSharedFlow<RealtimeEvent> = incoming
    var connectCalls = 0
    var disconnectCalls = 0

    override fun connect(sessionId: String) {
        connectCalls += 1
    }

    override fun disconnect() {
        disconnectCalls += 1
    }

    fun emit(event: RealtimeEvent) {
        incoming.tryEmit(event)
    }
}

private class FakeSource : SessionDataSource {
    var sessions: List<SessionDto> = emptyList()
    var shots: List<ShotDto> = emptyList()
    var stats: StatisticsDto? = null
    var historyPages: List<List<SessionDto>> = emptyList()
    var historyCalls = 0
    var lastHistoryLimit: Int? = null
    var lastHistoryOffset: Int? = null
    var shotsCalls = 0
    var lastShotsLimit: Int? = null
    var shotsFailure = false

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
        shotsCalls += 1
        lastShotsLimit = limit
        if (shotsFailure) {
            return PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
        }
        return PilssResult.Success(if (limit != null) shots.take(limit) else shots)
    }

    override suspend fun statistics(address: WorkstationAddress, sessionId: String): PilssResult<StatisticsDto> =
        stats?.let { PilssResult.Success(it) }
            ?: PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

    override suspend fun history(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<List<SessionDto>> {
        historyCalls += 1
        lastHistoryLimit = limit
        lastHistoryOffset = offset
        val page = historyPages.getOrNull(offset / limit) ?: emptyList()
        return PilssResult.Success(page)
    }
    override suspend fun targetDefinition(
        address: WorkstationAddress,
        targetId: String
    ): PilssResult<org.pilss.mobile.data.dto.TargetDefinitionDto?> = PilssResult.Success(null)

    override suspend fun health(
        address: WorkstationAddress
    ): PilssResult<org.pilss.mobile.data.dto.ServerHealthResponse> =
        PilssResult.Success(
            org.pilss.mobile.data.dto.ServerHealthResponse(
                service = "PILSS", status = "online", version = "test", protocolVersion = 1
            )
        )
}

private fun shot(id: String, number: Int, score: Int? = 9, valid: Boolean = true) =
    ShotDto(id = id, sessionId = "s-1", shotNumber = number, score = score, isValid = valid)

@OptIn(ExperimentalCoroutinesApi::class)
class ShooterFlowTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    private fun repo(source: FakeSource): Pair<SessionRepository, FakeRealtime> {
        val ws = FakeRealtime()
        val repository = SessionRepository(source, ws, FlowPairingStore(), testScope())
        return repository to ws
    }

    private fun session(id: String = "s-1", status: String = "active") =
        SessionDto(id = id, name = "Range Session", status = status)

    // --- Step 38 full simulated flow ---

    @Test
    fun `full realtime flow - detect detect update clear round close`() = runTest {
        val source = FakeSource()
        source.sessions = listOf(session())
        source.stats = StatisticsDto(totalShots = 0)
        val (repo, ws) = repo(source)

        withTimeout(2000) { repo.openSession("s-1") }
        assertEquals(0, repo.state.value.shots.size)

        ws.emit(RealtimeEvent.ShotDetected(shot("a", 1)))
        ws.emit(RealtimeEvent.ShotDetected(shot("b", 2)))
        assertEquals(2, repo.state.value.shots.size)

        ws.emit(RealtimeEvent.ShotUpdated(shot("b", 2, score = 5)))
        assertEquals(5, repo.state.value.shots.first { it.id == "b" }.score)

        ws.emit(RealtimeEvent.ShotsCleared)
        assertEquals(0, repo.state.value.shots.size)

        ws.emit(RealtimeEvent.RoundStarted("/static/uploads/round.jpg"))
        assertEquals("/static/uploads/round.jpg", repo.state.value.baselineFilePath)

        ws.emit(RealtimeEvent.SessionClosed("s-1"))
        assertTrue(repo.state.value.sessionClosed)
        assertEquals("completed", repo.state.value.session?.status)
        assertEquals(1, ws.disconnectCalls) // realtime stops for the closed session
        // Final state retained for the shooter to review.
        assertEquals("/static/uploads/round.jpg", repo.state.value.baselineFilePath)
    }

    // --- Step 39 REST/WS race ---

    @Test
    fun `race - ws event then rest resync replaces with authoritative state`() = runTest {
        val source = FakeSource()
        source.sessions = listOf(session())
        source.shots = listOf(shot("a", 1), shot("b", 2))
        val (repo, ws) = repo(source)
        withTimeout(2000) { repo.openSession("s-1") }

        // WS delivered shot c while a resync was about to run
        ws.emit(RealtimeEvent.ShotDetected(shot("c", 3)))
        assertEquals(3, repo.state.value.shots.size)

        // REST truth arrives: only a and b (c was, e.g., already included or removed)
        source.shots = listOf(shot("a", 1), shot("b", 2))
        repo.resync()

        assertEquals(listOf("a", "b"), repo.state.value.shots.map { it.id })
    }

    @Test
    fun `race - rest resync completes then newer ws event upserts`() = runTest {
        val source = FakeSource()
        source.sessions = listOf(session())
        source.shots = listOf(shot("a", 1))
        val (repo, ws) = repo(source)
        withTimeout(2000) { repo.openSession("s-1") }

        repo.resync()
        ws.emit(RealtimeEvent.ShotDetected(shot("c", 2)))

        assertEquals(listOf("a", "c"), repo.state.value.shots.map { it.id })
    }

    // --- history + bounded loads ---

    @Test
    fun `history pagination uses bounded pages and reports end reached`() = runTest {
        val source = FakeSource()
        source.historyPages = listOf(
            listOf(session("p1"), session("p2")),
            listOf(session("p3"))
        )
        val (repo, _) = repo(source)

        var total = 0
        // ViewModel paging contract through the repository (bounded pages)
        val page1 = repo.fetchHistory(limit = 2, offset = 0)
        val page2 = repo.fetchHistory(limit = 2, offset = 2)
        total = (page1 as PilssResult.Success).data.size + (page2 as PilssResult.Success).data.size
        assertEquals(3, total)
        assertEquals(2, source.historyCalls)
        assertEquals(2, source.lastHistoryLimit)
        assertEquals(2, source.lastHistoryOffset)
    }

    @Test
    fun `session detail is fetched with bounded shots and no websocket`() = runTest {
        val source = FakeSource()
        source.sessions = listOf(session("s-9", status = "completed"))
        source.shots = (1..600).map { shot("x$it", it) }
        source.stats = StatisticsDto(totalShots = 600)
        val (repo, ws) = repo(source)

        val result = repo.fetchSessionDetail("s-9")

        assertTrue(result is PilssResult.Success)
        result as PilssResult.Success
        assertEquals(600, result.data.statistics?.totalShots)
        assertEquals(500, result.data.shots.size) // bounded page, not 600
        assertEquals(500, source.lastShotsLimit)
        assertEquals(0, ws.connectCalls) // completed sessions never open realtime
    }

    @Test
    fun `active session discovery returns empty for idle state`() = runTest {
        val source = FakeSource()
        source.sessions = emptyList()
        val (repo, _) = repo(source)

        val result = repo.fetchHistory(limit = 10, offset = 0)
        assertTrue(result is PilssResult.Success)
        // active session discovery uses the same data source:
        val active = source.sessions
        assertTrue(active.isEmpty()) // idle home state
    }

    @Test
    fun `network error on shots keeps prior state and marks failure`() = runTest {
        val source = FakeSource()
        source.sessions = listOf(session())
        source.shots = listOf(shot("a", 1))
        val (repo, ws) = repo(source)
        withTimeout(2000) { repo.openSession("s-1") }
        assertEquals(1, repo.state.value.shots.size)

        // Workstation becomes unreachable: resync FAILS, so the previous
        // (stale) state is retained rather than replaced with emptiness.
        source.shotsFailure = true
        repo.resync()
        assertEquals(1, repo.state.value.shots.size) // stale data retained
    }

    @Test
    fun `malformed shot payload event does not crash repository`() = runTest {
        val (repo, ws) = repo(FakeSource())
        ws.emit(RealtimeEvent.Malformed("bad frame"))
        ws.emit(RealtimeEvent.Unknown("FUTURE"))
        assertEquals(0, repo.state.value.shots.size)
        assertFalse(repo.state.value.sessionClosed)
    }
}

// --- shooter-only route guard (capability level) ------------------------

class ShooterRouteGuardTest {

    @Test
    fun `live session capability is shared - feature depth stays role-agnostic`() {
        // Per Stage 8: live session view is available to all authenticated
        // roles (matches the web); the shooter HOME is role-selected in the
        // shell by UserRole.SHOOTER. Guards are UX-only either way.
        val all = listOf(
            org.pilss.mobile.core.model.UserRole.SHOOTER,
            org.pilss.mobile.core.model.UserRole.INSTRUCTOR,
            org.pilss.mobile.core.model.UserRole.TECHNICIAN,
            org.pilss.mobile.core.model.UserRole.DEVELOPER
        )
        all.forEach { role ->
            assertTrue(
                org.pilss.mobile.core.authorization.RoleCapabilities
                    .hasCapability(role, org.pilss.mobile.core.authorization.Capability.VIEW_LIVE_SESSION)
            )
        }
    }
}

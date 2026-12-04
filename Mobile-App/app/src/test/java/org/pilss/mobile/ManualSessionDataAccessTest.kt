/**
 * Stage 4-R regression: MANUAL (device-unbound) sessions must be able to
 * read authenticated data without a QR pairing.
 *
 * Every screen used to early-return unless a paired workstation existed,
 * so a valid manual login could not load sessions, the device registry,
 * the audit log, diagnostics, or authoritative session state. The active
 * endpoint is now: paired installation first, otherwise the explicit
 * manual configuration — exactly the AuthManager login policy. The
 * backend bearer/authorship checks remain the security boundary.
 */

package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.core.websocket.RealtimeClient
import org.pilss.mobile.core.websocket.RealtimeEvent
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.CameraPingDto
import org.pilss.mobile.data.dto.AiVerifierDto
import org.pilss.mobile.data.dto.MobileDeviceListDto
import org.pilss.mobile.data.dto.MobileDeviceDto
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.StatisticsDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.data.repository.SessionRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.developer.AuditDataSource
import org.pilss.mobile.domain.developer.DevicesDataSource
import org.pilss.mobile.domain.technician.DiagnosticsDataSource
import org.pilss.mobile.ui.screens.AuditViewModel
import org.pilss.mobile.ui.screens.DevicesViewModel
import org.pilss.mobile.ui.screens.DiagnosticsViewModel
import org.pilss.mobile.ui.screens.LiveSessionViewModel
import org.pilss.mobile.ui.screens.ShooterHomeViewModel

private val MANUAL = WorkstationAddress("10.0.2.2", 8000)
private val PAIRED = PairedWorkstation("192.168.1.105", 8000, "device-1", 0L, 1)

private class UnpairedStore : PairingStore {
    override fun loadPaired(): PairedWorkstation? = null
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class PairedStore : PairingStore {
    override fun loadPaired(): PairedWorkstation = PAIRED
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class ManualConfig(var address: WorkstationAddress? = MANUAL) : WorkstationConfigStore {
    override fun load(): WorkstationAddress? = address
    override fun save(address: WorkstationAddress) {
        this.address = address
    }

    override fun clear() {
        address = null
    }
}

private class RecordingSessionSource : SessionDataSource {
    var lastActiveAddress: WorkstationAddress? = null
    val dialed = mutableListOf<Pair<String, WorkstationAddress>>()

    private fun session() = SessionDto(id = "s-1", name = "Range Session", status = "active")

    override suspend fun activeSessions(address: WorkstationAddress): PilssResult<List<SessionDto>> {
        lastActiveAddress = address
        dialed += "activeSessions" to address
        return PilssResult.Success(listOf(session()))
    }

    override suspend fun session(address: WorkstationAddress, sessionId: String): PilssResult<SessionDto> {
        dialed += "session" to address
        return PilssResult.Success(session())
    }

    override suspend fun shots(
        address: WorkstationAddress,
        sessionId: String,
        limit: Int?,
        offset: Int?
    ): PilssResult<List<ShotDto>> {
        dialed += "shots" to address
        return PilssResult.Success(emptyList())
    }

    override suspend fun statistics(address: WorkstationAddress, sessionId: String): PilssResult<StatisticsDto> {
        dialed += "statistics" to address
        return PilssResult.Success(StatisticsDto(totalShots = 0))
    }

    override suspend fun history(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<List<SessionDto>> = PilssResult.Success(emptyList())

    override suspend fun targetDefinition(
        address: WorkstationAddress,
        targetId: String
    ): PilssResult<TargetDefinitionDto?> = PilssResult.Success(null)

    override suspend fun health(address: WorkstationAddress): PilssResult<ServerHealthResponse> {
        dialed += "health" to address
        return PilssResult.Success(
            ServerHealthResponse(service = "PILSS", status = "online", version = "test", protocolVersion = 1)
        )
    }
}

private class RecordingDevicesSource : DevicesDataSource {
    var lastAddress: WorkstationAddress? = null
    var lastRevokeAddress: WorkstationAddress? = null

    override suspend fun devices(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<MobileDeviceListDto> {
        lastAddress = address
        return PilssResult.Success(
            MobileDeviceListDto(
                devices = emptyList<MobileDeviceDto>(),
                total = 0,
                limit = 200,
                offset = 0,
                staleAfterMinutes = 2,
                maxActiveDevices = 0
            )
        )
    }

    override suspend fun revoke(address: WorkstationAddress, deviceId: String): PilssResult<Unit> {
        lastRevokeAddress = address
        return PilssResult.Success(Unit)
    }
}

private class RecordingAuditSource : AuditDataSource {
    var lastAddress: WorkstationAddress? = null

    override suspend fun auditLogs(
        address: WorkstationAddress,
        limit: Int
    ): PilssResult<List<org.pilss.mobile.data.dto.AuditLogDto>> {
        lastAddress = address
        return PilssResult.Success(emptyList())
    }
}

private class RecordingDiagnosticsSource : DiagnosticsDataSource {
    var lastPingAddress: WorkstationAddress? = null
    var lastAiAddress: WorkstationAddress? = null

    override suspend fun cameraPing(address: WorkstationAddress): PilssResult<CameraPingDto> {
        lastPingAddress = address
        return PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
    }

    override suspend fun aiVerifier(address: WorkstationAddress): PilssResult<AiVerifierDto> {
        lastAiAddress = address
        return PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
    }
}

private class FakeWs : RealtimeClient {
    override val state: StateFlow<RealtimeState> = MutableStateFlow(RealtimeState.DISCONNECTED)
    override val events: SharedFlow<RealtimeEvent> = MutableSharedFlow()
    override fun connect(sessionId: String) = Unit
    override fun disconnect() = Unit
}

private class StubAuthRepository : AuthRepository {
    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
        PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
        PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
}

private class StubSessionStore : SecureSessionStore {
    private var token: String? = null
    override fun saveToken(token: String) {
        this.token = token
    }

    override fun loadToken(): String? = token
    override fun clearToken() {
        token = null
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class ManualSessionDataAccessTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `live sessions load through the manual workstation when unpaired`() = runTest {
        val source = RecordingSessionSource()
        val vm = LiveSessionViewModel(source, UnpairedStore(), SessionRepository(source, FakeWs(), UnpairedStore()), ManualConfig())

        vm.loadActiveSessions()
        advanceUntilIdle()

        assertEquals(MANUAL, source.lastActiveAddress)
        assertEquals(1, vm.uiState.value.activeSessions.size)
        assertFalse(vm.uiState.value.sessionsError)
    }

    @Test
    fun `live sessions make no request when neither paired nor configured`() = runTest {
        val source = RecordingSessionSource()
        val vm = LiveSessionViewModel(source, UnpairedStore(), SessionRepository(source, FakeWs(), UnpairedStore()), ManualConfig(address = null))

        vm.loadActiveSessions()
        advanceUntilIdle()

        assertEquals(null, source.lastActiveAddress)
        assertFalse(vm.uiState.value.sessionsError)
    }

    @Test
    fun `a paired installation still wins over the manual configuration`() = runTest {
        val source = RecordingSessionSource()
        val vm = LiveSessionViewModel(source, PairedStore(), SessionRepository(source, FakeWs(), PairedStore()), ManualConfig())

        vm.loadActiveSessions()
        advanceUntilIdle()

        assertEquals(WorkstationAddress(PAIRED.host, PAIRED.port), source.lastActiveAddress)
    }

    @Test
    fun `device registry loads and revokes through the manual workstation when unpaired`() = runTest {
        val source = RecordingDevicesSource()
        val vm = DevicesViewModel(source, UnpairedStore(), ManualConfig())

        vm.load()
        advanceUntilIdle()
        assertEquals(MANUAL, source.lastAddress)

        vm.revoke("dev-a")
        advanceUntilIdle()
        assertEquals(MANUAL, source.lastRevokeAddress)
    }

    @Test
    fun `audit log loads through the manual workstation when unpaired`() = runTest {
        val source = RecordingAuditSource()
        val vm = AuditViewModel(source, UnpairedStore(), ManualConfig())

        vm.load()
        advanceUntilIdle()

        assertEquals(MANUAL, source.lastAddress)
    }

    @Test
    fun `technician diagnostics dial the manual workstation when unpaired`() = runTest {
        val sessionSource = RecordingSessionSource()
        val repository = SessionRepository(sessionSource, FakeWs(), UnpairedStore(), configStore = ManualConfig())
        val diagnostics = RecordingDiagnosticsSource()
        val vm = DiagnosticsViewModel(repository, diagnostics, UnpairedStore(), ManualConfig())

        advanceUntilIdle()

        assertEquals(MANUAL, diagnostics.lastPingAddress)
        assertEquals(MANUAL, diagnostics.lastAiAddress)
        assertTrue(sessionSource.dialed.any { it.first == "health" && it.second == MANUAL })
    }

    @Test
    fun `session repository reads authoritative state through the manual workstation`() = runTest {
        val source = RecordingSessionSource()
        val repository = SessionRepository(
            source,
            FakeWs(),
            UnpairedStore(),
            CoroutineScope(UnconfinedTestDispatcher(testScheduler)),
            ManualConfig()
        )

        repository.openSession("s-1")
        advanceUntilIdle()

        val dialed = source.dialed.map { it.first to it.second }
        assertTrue(dialed.contains("session" to MANUAL))
        assertTrue(dialed.contains("shots" to MANUAL))
        assertTrue(dialed.contains("statistics" to MANUAL))
        repository.closeRealtime()
    }

    @Test
    fun `shooter home refresh uses the manual workstation when unpaired`() = runTest {
        val source = RecordingSessionSource()
        val authManager = AuthManager(
            StubAuthRepository(),
            StubSessionStore(),
            UnpairedStore(),
            CoroutineScope(UnconfinedTestDispatcher(testScheduler)),
            ManualConfig()
        )
        val vm = ShooterHomeViewModel(source, UnpairedStore(), authManager, ManualConfig())

        advanceUntilIdle()

        assertEquals(MANUAL, source.lastActiveAddress)
        assertEquals("10.0.2.2:8000", vm.uiState.value.workstation)
    }
}

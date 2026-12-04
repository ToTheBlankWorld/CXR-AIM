package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.dto.PairingCompleteResponse
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.ConnectionRepository
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.navigation.PilssDestinations
import org.pilss.mobile.ui.screens.ConnectViewModel
import org.pilss.mobile.ui.screens.LoginViewModel
import org.pilss.mobile.ui.screens.StartupViewModel
import org.pilss.mobile.ui.screens.WorkstationStatus
import org.pilss.mobile.ui.screens.parseManualInputs
import org.pilss.mobile.ui.screens.ConnectInputs

private val ADDR_A = WorkstationAddress("192.168.1.105", 8000)
private val ADDR_B = WorkstationAddress("192.168.1.106", 8000)
private const val INSTALLATION_ID = "123e4567-e89b-12d3-a456-426614174000"
private const val PAIRED_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"

private fun healthy() = PilssResult.Success(
    ServerHealthResponse(
        service = "PILSS",
        status = "online",
        version = "0.1.0",
        protocolVersion = 1
    )
)

/** Fake health repository with a scripted outcome. */
private class FakeHealthRepository(
    var outcome: PilssResult<ServerHealthResponse> = PilssResult.Success(
        ServerHealthResponse("PILSS", "online", "0.1.0", 1)
    )
) : ConnectionRepository {
    var calls = 0
    var lastAddress: WorkstationAddress? = null

    override suspend fun checkHealth(address: WorkstationAddress): PilssResult<ServerHealthResponse> {
        calls += 1
        lastAddress = address
        return outcome
    }
}

private class FakeConfigStore(var saved: WorkstationAddress? = null) : WorkstationConfigStore {
    override fun load(): WorkstationAddress? = saved
    override fun save(address: WorkstationAddress) {
        saved = address
    }

    override fun clear() {
        saved = null
    }
}

private class FakePairingStore2(var paired: PairedWorkstation? = null) : PairingStore {
    override fun loadPaired(): PairedWorkstation? = paired
    override fun savePaired(paired: PairedWorkstation) {
        this.paired = paired
    }

    override fun clearPaired() {
        paired = null
    }

    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class FakeIdentity(var id: String = INSTALLATION_ID) : DeviceIdentityStore {
    var resetCount = 0
    override fun getOrCreateDeviceId(): String = id
    override fun reset() {
        resetCount += 1
    }
}

private class FakeSecureStore(var token: String? = null) : SecureSessionStore {
    override fun saveToken(token: String) {
        this.token = token
    }

    override fun loadToken(): String? = token
    override fun clearToken() {
        token = null
    }
}

private class FakeAuthRepository(
    var loginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    ),
    var meOutcome: PilssResult<AuthUserResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    )
) : AuthRepository {
    var lastLoginAddress: WorkstationAddress? = null
    var lastLoginRequest: MobileLoginRequest? = null
    var logoutCalls = 0
    var lastManualAddress: WorkstationAddress? = null
    var lastManualRequest: MobileManualLoginRequest? = null
    var manualLoginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    )

    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> {
        lastLoginAddress = address
        lastLoginRequest = request
        return loginOutcome
    }

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> {
        lastManualAddress = address
        lastManualRequest = request
        return manualLoginOutcome
    }

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
        meOutcome

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> {
        logoutCalls += 1
        return PilssResult.Success(Unit)
    }

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> =
        PilssResult.Failure(PilssError(PilssErrorKind.UNKNOWN))
}

private class StubPairingRepository : PairingRepository {
    override suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse> =
        PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "unused"))
}

private fun pairedA() = PairedWorkstation(
    host = ADDR_A.host,
    port = ADDR_A.port,
    deviceId = PAIRED_ID,
    pairedAtEpochMs = 0L,
    protocolVersion = 1
)

private fun ioScope() = CoroutineScope(UnconfinedTestDispatcher())

@OptIn(ExperimentalCoroutinesApi::class)
class ManualConnectionTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private class Fixture(
        val health: FakeHealthRepository = FakeHealthRepository(),
        val config: FakeConfigStore = FakeConfigStore(),
        val pairing: FakePairingStore2 = FakePairingStore2(),
        val identity: FakeIdentity = FakeIdentity(),
        val secure: FakeSecureStore = FakeSecureStore(),
        val authRepo: FakeAuthRepository = FakeAuthRepository()
    ) {
        val connectionManager = ConnectionManager(health, ioScope())
        val pairingManager = PairingManager(StubPairingRepository(), pairing, identity, ioScope())
        val authManager = AuthManager(
            authRepository = authRepo,
            sessionStore = secure,
            pairingStore = pairing,
            scope = ioScope(),
            configStore = config
        )

        fun connectViewModel() = ConnectViewModel(
            connectionManager = connectionManager,
            pairingManager = pairingManager,
            configStore = config,
            authManager = authManager
        )

        fun startupViewModel() = StartupViewModel(
            pairingManager = pairingManager,
            connectionManager = connectionManager,
            authManager = authManager,
            configStore = config
        )

        fun loginViewModel() = LoginViewModel(
            authManager = authManager,
            pairingManager = pairingManager,
            configStore = config,
            connectionManager = connectionManager
        )

        fun enterAddress(vm: ConnectViewModel, address: WorkstationAddress) {
            vm.onHostChange(address.host)
            vm.onPortChange(address.port.toString())
        }
    }

    // --- input parsing ---

    @Test
    fun `valid inputs parse to an address`() {
        val parsed = parseManualInputs(ConnectInputs(hostInput = "192.168.1.105", portInput = "8000"))
        assertEquals(ADDR_A, parsed)
    }

    @Test
    fun `blank or malformed inputs do not parse`() {
        assertNull(parseManualInputs(ConnectInputs(hostInput = "", portInput = "8000")))
        assertNull(parseManualInputs(ConnectInputs(hostInput = "bad host!", portInput = "8000")))
        assertNull(parseManualInputs(ConnectInputs(hostInput = "192.168.1.105", portInput = "abc")))
        assertNull(parseManualInputs(ConnectInputs(hostInput = "192.168.1.105", portInput = "99999")))
    }

    // --- TEST is a probe only ---

    @Test
    fun `test connection does not persist the probe`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)
        vm.testConnection()
        advanceUntilIdle()

        assertEquals(ConnectionState.CONNECTED, vm.uiState.value.connectionState)
        assertNull("probe must not persist", f.config.load())
    }

    @Test
    fun `invalid inputs never reach the network`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        vm.onHostChange("not a host!!")
        vm.testConnection()
        advanceUntilIdle()

        assertEquals(0, f.health.calls)
        assertNull(f.config.load())
        assertNotNull(vm.uiState.value.hostError)
    }

    // --- CONNECT persists and navigates ---

    @Test
    fun `connect saves the verified endpoint and navigates`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)
        vm.testConnection()
        advanceUntilIdle()
        assertTrue(vm.uiState.value.canConnect)

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }

        assertEquals(ADDR_A, f.config.load())
        assertEquals(1, navigated)
        assertEquals(1, f.health.calls)
    }

    @Test
    fun `connect without a fresh test probes first instead of navigating`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }

        assertEquals(1, f.health.calls)
        assertEquals(0, navigated)
        assertNull(f.config.load())
    }

    @Test
    fun `failed health keeps the prior valid configuration`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_A))
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_B)
        f.health.outcome = PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
        vm.testConnection()
        advanceUntilIdle()

        assertEquals(ConnectionState.UNREACHABLE, vm.uiState.value.connectionState)
        assertEquals(ADDR_A, f.config.load())

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }
        assertEquals(0, navigated)
        assertEquals(ADDR_A, f.config.load())
    }

    @Test
    fun `editing inputs after a test disables connect until retest`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)
        vm.testConnection()
        advanceUntilIdle()
        assertTrue(vm.uiState.value.canConnect)

        vm.onHostChange(ADDR_B.host)
        advanceUntilIdle()

        assertTrue(!vm.uiState.value.canConnect)
    }

    @Test
    fun `repeat connect navigates without extra network operations`() = runTest {
        val f = Fixture()
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)
        vm.testConnection()
        advanceUntilIdle()

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }
        vm.connectToWorkstation { navigated += 1 }

        // Explicit taps navigate; persist/switch stay idempotent and no new
        // probes are issued.
        assertEquals(2, navigated)
        assertEquals(1, f.health.calls)
        assertEquals(ADDR_A, f.config.load())
    }

    // --- workstation switching isolates old state ---

    @Test
    fun `switching workstations clears pairing and token`() = runTest {
        val f = Fixture(
            pairing = FakePairingStore2(paired = pairedA()),
            secure = FakeSecureStore(token = "old-token")
        )
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_B)
        vm.testConnection()
        advanceUntilIdle()

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }

        assertNull("obsolete pairing must be dropped", f.pairing.paired)
        assertNull("old session must be isolated", f.secure.token)
        assertEquals(ADDR_B, f.config.load())
        assertEquals(1, navigated)
    }

    @Test
    fun `reconfirming the same workstation keeps pairing and token`() = runTest {
        val f = Fixture(
            pairing = FakePairingStore2(paired = pairedA()),
            secure = FakeSecureStore(token = "live-token")
        )
        val vm = f.connectViewModel()
        f.enterAddress(vm, ADDR_A)
        vm.testConnection()
        advanceUntilIdle()

        var navigated = 0
        vm.connectToWorkstation { navigated += 1 }

        assertNotNull(f.pairing.paired)
        assertEquals("live-token", f.secure.token)
        assertEquals(1, navigated)
    }

    // --- AuthManager manual fallback ---

    @Test
    fun `login uses the manual endpoint with the configured workstation when unpaired`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        f.authManager.login("cxrjhaan", "secret")
        advanceUntilIdle()

        assertEquals(ADDR_B, f.authRepo.lastManualAddress)
        assertEquals("cxrjhaan", f.authRepo.lastManualRequest?.username)
        assertNull(f.authRepo.lastLoginAddress)
    }

    @Test
    fun `paired workstation takes precedence over manual config`() = runTest {
        val f = Fixture(
            pairing = FakePairingStore2(paired = pairedA()),
            config = FakeConfigStore(saved = ADDR_B)
        )
        f.authManager.login("cxrjhaan", "secret")
        advanceUntilIdle()

        assertEquals(ADDR_A, f.authRepo.lastLoginAddress)
        assertEquals(PAIRED_ID, f.authRepo.lastLoginRequest?.deviceId)
    }

    // --- startup restoration ---

    @Test
    fun `startup with config but no pairing and no session goes to login`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        val startup = f.startupViewModel()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.LOGIN, startup.destination.value)
    }

    @Test
    fun `startup restores a live session on the configured workstation`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        f.secure.saveToken("live-token")
        f.authRepo.meOutcome = PilssResult.Success(
            AuthUserResponse(id = "u1", username = "cxrjhaan", role = "developer", isActive = true)
        )
        val startup = f.startupViewModel()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.SHELL, startup.destination.value)
    }

    @Test
    fun `startup with neither pairing nor config goes to welcome`() = runTest {
        val f = Fixture()
        val startup = f.startupViewModel()
        startup.start()

        assertEquals(PilssDestinations.WELCOME, startup.destination.value)
    }

    @Test
    fun `saved config restores inputs on a fresh connect screen`() = runTest {
        val store = FakeConfigStore(saved = ADDR_B)
        val first = Fixture(config = store)
        first.connectViewModel()

        val second = Fixture(config = store)
        val vm = second.connectViewModel()
        advanceUntilIdle()

        assertEquals(ADDR_B.host, vm.uiState.value.hostInput)
        assertEquals("8000", vm.uiState.value.portInput)
        assertEquals(ADDR_B, vm.uiState.value.savedAddress)
    }

    @Test
    fun `retry clears the previous login error`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        f.authManager.login("cxrjhaan", "wrong")
        advanceUntilIdle()
        assertEquals(AuthState.AUTH_ERROR, f.authManager.state.value)
        assertEquals(
            PilssErrorKind.UNAUTHORIZED,
            f.authManager.lastErrorKind.value
        )

        f.authRepo.manualLoginOutcome = PilssResult.Success(
            MobileLoginResponse(
                authenticated = true,
                accessToken = "token-1",
                user = AuthUserResponse(
                    id = "u1",
                    username = "cxrjhaan",
                    role = "developer",
                    isActive = true
                )
            )
        )
        f.authManager.login("cxrjhaan", "right")
        advanceUntilIdle()

        assertEquals(AuthState.AUTHENTICATED, f.authManager.state.value)
        assertNull(f.authManager.lastErrorKind.value)
    }

    @Test
    fun `login shows paired workstation preferred over config`() = runTest {
        val f = Fixture(
            pairing = FakePairingStore2(paired = pairedA()),
            config = FakeConfigStore(saved = ADDR_B)
        )
        val loginVm = org.pilss.mobile.ui.screens.LoginViewModel(
            f.authManager,
            f.pairingManager,
            f.config
        )
        advanceUntilIdle()

        assertEquals("192.168.1.105:8000", loginVm.uiState.value.workstation)
        assertEquals("192.168.1.105:8000", loginVm.uiState.value.pairedWorkstation)
    }

    @Test
    fun `login shows configured workstation when unpaired`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        val loginVm = org.pilss.mobile.ui.screens.LoginViewModel(
            f.authManager,
            f.pairingManager,
            f.config
        )
        advanceUntilIdle()

        assertEquals("192.168.1.106:8000", loginVm.uiState.value.workstation)
        assertNull(loginVm.uiState.value.pairedWorkstation)
    }

    @Test
    fun `login shows no workstation when nothing configured`() = runTest {
        val f = Fixture()
        val loginVm = org.pilss.mobile.ui.screens.LoginViewModel(
            f.authManager,
            f.pairingManager,
            f.config
        )
        advanceUntilIdle()

        assertNull(loginVm.uiState.value.workstation)
        assertNull(loginVm.uiState.value.pairedWorkstation)
    }

    // --- status honesty: configuration is not reachability ---

    @Test
    fun `login workstation is unknown until an actual health probe succeeds`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        val loginVm = f.loginViewModel()
        advanceUntilIdle()

        assertEquals(WorkstationStatus.UNKNOWN, loginVm.uiState.value.workstationStatus)
        assertEquals(0, f.health.calls)

        loginVm.verifyWorkstation()
        advanceUntilIdle()

        assertEquals(WorkstationStatus.ONLINE, loginVm.uiState.value.workstationStatus)
        assertEquals(1, f.health.calls)
        assertEquals(ADDR_B, f.health.lastAddress)
    }

    @Test
    fun `login workstation reports offline on timeout and malformed response`() = runTest {
        val f = Fixture(config = FakeConfigStore(saved = ADDR_B))
        f.health.outcome = PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        val loginVm = f.loginViewModel()
        loginVm.verifyWorkstation()
        advanceUntilIdle()
        assertEquals(WorkstationStatus.OFFLINE, loginVm.uiState.value.workstationStatus)

        f.health.outcome = PilssResult.Failure(PilssError(PilssErrorKind.MALFORMED_RESPONSE))
        loginVm.verifyWorkstation()
        advanceUntilIdle()
        assertEquals(WorkstationStatus.OFFLINE, loginVm.uiState.value.workstationStatus)
    }

    @Test
    fun `login probes the paired workstation rather than stale manual config`() = runTest {
        val f = Fixture(
            pairing = FakePairingStore2(paired = pairedA()),
            config = FakeConfigStore(saved = ADDR_B)
        )
        val loginVm = f.loginViewModel()
        loginVm.verifyWorkstation()
        advanceUntilIdle()

        assertEquals(ADDR_A, f.health.lastAddress)
        assertEquals(WorkstationStatus.ONLINE, loginVm.uiState.value.workstationStatus)
    }

    @Test
    fun `login without a workstation is not configured and never probes`() = runTest {
        val f = Fixture()
        val loginVm = f.loginViewModel()
        loginVm.verifyWorkstation()
        advanceUntilIdle()

        assertEquals(WorkstationStatus.NOT_CONFIGURED, loginVm.uiState.value.workstationStatus)
        assertEquals(0, f.health.calls)
    }
}

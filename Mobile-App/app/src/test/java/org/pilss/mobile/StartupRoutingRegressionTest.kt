package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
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
import org.pilss.mobile.domain.auth.LoginMode
import org.pilss.mobile.domain.auth.RestoreResult
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.navigation.PilssDestinations
import org.pilss.mobile.ui.screens.StartupViewModel
import org.pilss.mobile.ui.screens.shell.shellShouldLeaveForUnpaired

/**
 * Regression tests for the manual-login startup trap: a configured but
 * unpaired workstation with a signed-out (or manual) session must land on
 * LOGIN — never bounce through SHELL back to Welcome — and an unpaired
 * MANUAL session must be sustainable in the shell.
 */
private val ROUTE_ADDR = WorkstationAddress("192.168.1.106", 8000)

private class RouteFakePairingStore(var paired: PairedWorkstation? = null) : PairingStore {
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

private class RouteFakeConfig(var saved: WorkstationAddress? = null) : WorkstationConfigStore {
    override fun load(): WorkstationAddress? = saved
    override fun save(address: WorkstationAddress) {
        saved = address
    }

    override fun clear() {
        saved = null
    }
}

private class RouteFakeSecure(var token: String? = null) : SecureSessionStore {
    override fun saveToken(token: String) {
        this.token = token
    }

    override fun loadToken(): String? = token
    override fun clearToken() {
        token = null
    }
}

private class RouteFakeIdentity : DeviceIdentityStore {
    override fun getOrCreateDeviceId(): String = "route-installation-id"
    override fun reset() = Unit
}

private class RouteStubPairingRepository : PairingRepository {
    override suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse> =
        PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "unused"))
}

private class RouteFakeHealth(
    var outcome: PilssResult<ServerHealthResponse> = PilssResult.Success(
        ServerHealthResponse("PILSS", "online", "0.1.0", 1)
    )
) : ConnectionRepository {
    override suspend fun checkHealth(address: WorkstationAddress): PilssResult<ServerHealthResponse> =
        outcome
}

private fun routeUser(name: String = "cxrjhaan") =
    AuthUserResponse("u1", name, "developer", true)

private fun routeLoginResponse(token: String = "route-token-1") =
    MobileLoginResponse(true, token, "Bearer", null, routeUser())

private class RouteFakeAuth(
    var loginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    ),
    var manualOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    ),
    var meOutcome: PilssResult<AuthUserResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    )
) : AuthRepository {
    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> = loginOutcome

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> = manualOutcome

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> = meOutcome

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
        PilssResult.Success(Unit)

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> =
        PilssResult.Failure(PilssError(PilssErrorKind.UNKNOWN))
}

@OptIn(ExperimentalCoroutinesApi::class)
class StartupRoutingRegressionTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun ioScope() = CoroutineScope(UnconfinedTestDispatcher())

    private class Fixture(
        val pairing: RouteFakePairingStore = RouteFakePairingStore(),
        val config: RouteFakeConfig = RouteFakeConfig(),
        val secure: RouteFakeSecure = RouteFakeSecure(),
        val authRepo: RouteFakeAuth = RouteFakeAuth(),
        val health: RouteFakeHealth = RouteFakeHealth()
    ) {
        val connectionManager = ConnectionManager(health, CoroutineScope(UnconfinedTestDispatcher()))
        val pairingManager = PairingManager(
            RouteStubPairingRepository(), pairing, RouteFakeIdentity(),
            CoroutineScope(UnconfinedTestDispatcher())
        )
        val authManager = AuthManager(
            authRepository = authRepo,
            sessionStore = secure,
            pairingStore = pairing,
            scope = CoroutineScope(UnconfinedTestDispatcher()),
            configStore = config
        )

        fun startup() = StartupViewModel(pairingManager, connectionManager, authManager, config)
    }

    // --- startup router: configured + unpaired + signed out -> LOGIN ---

    @Test
    fun `manual configured unpaired signed-out selects LOGIN not splash`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        val startup = f.startup()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.LOGIN, startup.destination.value)
    }

    @Test
    fun `expired manual session selects LOGIN`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.secure.token = "expired-token"
        f.authRepo.meOutcome = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
        val startup = f.startup()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.LOGIN, startup.destination.value)
        assertEquals(AuthState.SESSION_EXPIRED, f.authManager.state.value)
    }

    @Test
    fun `unreachable workstation keeps the connect hub`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.secure.token = "kept-token"
        f.authRepo.meOutcome =
            PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
        val startup = f.startup()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.CONNECT, startup.destination.value)
        // A timeout never deletes the token — the workstation may be back.
        assertEquals("kept-token", f.secure.token)
    }

    @Test
    fun `live manual session restores straight to shell`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.secure.token = "live-token"
        f.authRepo.meOutcome = PilssResult.Success(routeUser())
        val startup = f.startup()
        startup.start()
        advanceUntilIdle()

        assertEquals(PilssDestinations.SHELL, startup.destination.value)
        assertEquals(AuthState.AUTHENTICATED, f.authManager.state.value)
    }

    // --- restore marks the session context (drives the shell guard) ---

    @Test
    fun `restore marks unpaired sessions MANUAL`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.secure.token = "live-token"
        f.authRepo.meOutcome = PilssResult.Success(routeUser())
        var result: RestoreResult? = null
        f.authManager.restoreSession { result = it }
        advanceUntilIdle()

        assertEquals(RestoreResult.AUTHENTICATED, result)
        assertEquals(LoginMode.MANUAL, f.authManager.loginMode.value)
    }

    @Test
    fun `restore marks paired sessions QR_PAIRED`() = runTest {
        val pairing = RouteFakePairingStore(
            PairedWorkstation(ROUTE_ADDR.host, ROUTE_ADDR.port, "dev-1", 0L, 1)
        )
        val f = Fixture(pairing = pairing)
        f.secure.token = "live-token"
        f.authRepo.meOutcome = PilssResult.Success(routeUser())
        var result: RestoreResult? = null
        f.authManager.restoreSession { result = it }
        advanceUntilIdle()

        assertEquals(RestoreResult.AUTHENTICATED, result)
        assertEquals(LoginMode.QR_PAIRED, f.authManager.loginMode.value)
    }

    // --- shell pairing rule ---

    @Test
    fun `shell keeps unpaired manual sessions`() {
        assertFalse(
            shellShouldLeaveForUnpaired(AuthState.AUTHENTICATED, hasPaired = false, LoginMode.MANUAL)
        )
    }

    @Test
    fun `shell still bounces unpaired qr-bound and unknown sessions`() {
        assertTrue(
            shellShouldLeaveForUnpaired(AuthState.AUTHENTICATED, hasPaired = false, LoginMode.QR_PAIRED)
        )
        assertTrue(
            shellShouldLeaveForUnpaired(AuthState.AUTHENTICATED, hasPaired = false, null)
        )
    }

    @Test
    fun `shell never bounces signed-out sessions for missing pairing`() {
        // Logout clears the mode (null): the signed-out guard owns routing
        // to Login — the unpaired guard must not hijack it to Welcome.
        assertFalse(
            shellShouldLeaveForUnpaired(AuthState.LOGGED_OUT, hasPaired = false, null)
        )
        assertFalse(
            shellShouldLeaveForUnpaired(AuthState.SESSION_EXPIRED, hasPaired = false, null)
        )
        assertFalse(
            shellShouldLeaveForUnpaired(AuthState.AUTHENTICATING, hasPaired = false, LoginMode.MANUAL)
        )
    }

    // --- login stays usable ---

    @Test
    fun `invalid manual login stays failed on login`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.authRepo.manualOutcome = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
        f.authManager.login("cxrjhaan", "wrong")
        advanceUntilIdle()

        assertEquals(AuthState.AUTH_ERROR, f.authManager.state.value)
        assertNull(f.secure.token)
    }

    @Test
    fun `valid manual login authenticates in manual mode`() = runTest {
        val f = Fixture(config = RouteFakeConfig(saved = ROUTE_ADDR))
        f.authRepo.manualOutcome = PilssResult.Success(routeLoginResponse())
        f.authManager.login("cxrjhaan", "right")
        advanceUntilIdle()

        assertEquals(AuthState.AUTHENTICATED, f.authManager.state.value)
        assertEquals(LoginMode.MANUAL, f.authManager.loginMode.value)
        assertEquals("route-token-1", f.secure.token)
    }
}

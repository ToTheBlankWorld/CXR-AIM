package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.RetrofitPairingRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.auth.RestoreResult
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.domain.pairing.parsePairingQr

// ---------------------------------------------------------------------------
// AuthManager state machine (fake repository + stores)
// ---------------------------------------------------------------------------

private class AuthFakePairingStore : PairingStore {
    var saved: PairedWorkstation? = PairedWorkstation(
        host = "192.168.1.105",
        port = 8000,
        deviceId = "device-identity-0001",
        pairedAtEpochMs = 0L,
        protocolVersion = 1
    )

    override fun loadPaired(): PairedWorkstation? = saved
    override fun savePaired(paired: PairedWorkstation) {
        saved = paired
    }

    override fun clearPaired() {
        saved = null
    }

    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

/** Contract-level secure store fake: records ONLY tokens (the interface
 *  has no password API at all — that is the no-password-persistence
 *  guarantee at the architecture level). */
private class AuthFakeSecureStore : SecureSessionStore {
    val savedTokens = mutableListOf<String>()
    var token: String? = null

    override fun saveToken(token: String) {
        savedTokens.add(token)
        this.token = token
    }

    override fun loadToken(): String? = token

    override fun clearToken() {
        token = null
    }
}

private class AuthFakeAuthRepository : AuthRepository {
    var loginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Success(
        MobileLoginResponse(
            authenticated = true,
            accessToken = "opaque-token-0123456789abcdef",
            tokenType = "Bearer",
            expiresAt = "2099-01-01T00:00:00Z",
            user = AuthUserResponse(
                id = "user-1",
                username = "shooter_one",
                role = "shooter",
                isActive = true
            )
        )
    )
    var meOutcome: PilssResult<AuthUserResponse> = PilssResult.Success(
        AuthUserResponse(id = "user-1", username = "shooter_one", role = "shooter", isActive = true)
    )
    var logoutOutcome: PilssResult<Unit> = PilssResult.Success(Unit)
    var loginCalls = 0
    var logoutCalls = 0
    var lastRequest: MobileLoginRequest? = null

    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> {
        loginCalls += 1
        lastRequest = request
        return loginOutcome
    }

    var manualLoginCalls = 0
    var lastManualRequest: org.pilss.mobile.data.dto.MobileManualLoginRequest? = null
    var manualLoginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
        PilssError(PilssErrorKind.UNAUTHORIZED)
    )

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: org.pilss.mobile.data.dto.MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> {
        manualLoginCalls += 1
        lastManualRequest = request
        return manualLoginOutcome
    }

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> = meOutcome

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> {
        logoutCalls += 1
        return logoutOutcome
    }

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: org.pilss.mobile.data.dto.MobileHeartbeatRequest
    ): PilssResult<org.pilss.mobile.data.dto.MobileHeartbeatResponse> =
        PilssResult.Success(org.pilss.mobile.data.dto.MobileHeartbeatResponse(status = "ok"))
}

@OptIn(ExperimentalCoroutinesApi::class)
class AuthManagerTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    private fun manager(
        repo: AuthFakeAuthRepository = AuthFakeAuthRepository(),
        store: AuthFakeSecureStore = AuthFakeSecureStore(),
        pairing: AuthFakePairingStore = AuthFakePairingStore()
    ): AuthManager = AuthManager(repo, store, pairing, testScope())

    private fun failure(kind: PilssErrorKind): PilssResult<MobileLoginResponse> =
        PilssResult.Failure(PilssError(kind))

    // --- login ---

    @Test
    fun `successful login stores token and enters AUTHENTICATED`() = runTest {
        val repo = AuthFakeAuthRepository()
        val store = AuthFakeSecureStore()
        val manager = manager(repo, store)

        manager.login("shooter_one", "pw123456")

        assertEquals(AuthState.AUTHENTICATED, manager.state.value)
        assertEquals("shooter_one", manager.user.value?.username)
        assertEquals("opaque-token-0123456789abcdef", store.token)
        assertEquals(1, store.savedTokens.size)
        assertEquals("shooter_one", repo.lastRequest?.username)
        assertEquals("pw123456", repo.lastRequest?.password)
        assertEquals("device-identity-0001", repo.lastRequest?.deviceId)
    }

    @Test
    fun `invalid credentials yield AUTH_ERROR with no token stored`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.loginOutcome = failure(PilssErrorKind.UNAUTHORIZED)
        val store = AuthFakeSecureStore()
        val manager = manager(repo, store)

        manager.login("shooter_one", "wrong")

        assertEquals(AuthState.AUTH_ERROR, manager.state.value)
        assertEquals(PilssErrorKind.UNAUTHORIZED, manager.lastErrorKind.value)
        assertNull(store.token)
        assertNull(manager.user.value)
    }

    @Test
    fun `rate limited login maps to SERVER_UNAVAILABLE state`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.loginOutcome = failure(PilssErrorKind.SERVER_UNAVAILABLE)
        val manager = manager(repo)

        manager.login("shooter_one", "pw123456")

        assertEquals(AuthState.AUTH_ERROR, manager.state.value)
        assertEquals(PilssErrorKind.SERVER_UNAVAILABLE, manager.lastErrorKind.value)
    }

    @Test
    fun `workstation unavailable keeps error kind but stores no token`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.loginOutcome = failure(PilssErrorKind.NETWORK_UNREACHABLE)
        val store = AuthFakeSecureStore()
        val manager = manager(repo, store)

        manager.login("shooter_one", "pw123456")

        assertEquals(AuthState.AUTH_ERROR, manager.state.value)
        assertEquals(PilssErrorKind.NETWORK_UNREACHABLE, manager.lastErrorKind.value)
        assertNull(store.token)
    }

    // --- restoration ---

    @Test
    fun `restore with no stored token reports NO_SESSION`() = runTest {
        val manager = manager()
        var result: RestoreResult? = null
        manager.restoreSession { result = it }

        assertEquals(RestoreResult.NO_SESSION, result)
        assertEquals(AuthState.LOGGED_OUT, manager.state.value)
    }

    @Test
    fun `restore with valid token enters AUTHENTICATED with role`() = runTest {
        val repo = AuthFakeAuthRepository()
        val store = AuthFakeSecureStore()
        store.saveToken("existing-token-0001")
        val manager = manager(repo, store)

        var result: RestoreResult? = null
        manager.restoreSession { result = it }

        assertEquals(RestoreResult.AUTHENTICATED, result)
        assertEquals(AuthState.AUTHENTICATED, manager.state.value)
        assertEquals(org.pilss.mobile.core.model.UserRole.SHOOTER, manager.user.value?.role)
    }

    @Test
    fun `restore on 401 clears token but keeps pairing`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.meOutcome = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
        val store = AuthFakeSecureStore()
        store.saveToken("stale-token-0002")
        val pairing = AuthFakePairingStore()
        val manager = manager(repo, store, pairing)

        var result: RestoreResult? = null
        manager.restoreSession { result = it }

        assertEquals(RestoreResult.SESSION_EXPIRED, result)
        assertEquals(AuthState.SESSION_EXPIRED, manager.state.value)
        assertNull(store.token)
        assertNotNull(pairing.saved) // pairing untouched by 401
    }

    @Test
    fun `restore on network failure keeps token and reports unreachable`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.meOutcome = PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        val store = AuthFakeSecureStore()
        store.saveToken("keepme-token-0003")
        val manager = manager(repo, store)

        var result: RestoreResult? = null
        manager.restoreSession { result = it }

        assertEquals(RestoreResult.WORKSTATION_UNREACHABLE, result)
        assertEquals("keepme-token-0003", store.token) // NOT deleted on timeout
        assertEquals(AuthState.AUTH_ERROR, manager.state.value)
    }

    // --- logout ---

    @Test
    fun `logout clears token and keeps device paired`() = runTest {
        val repo = AuthFakeAuthRepository()
        val store = AuthFakeSecureStore()
        val pairing = AuthFakePairingStore()
        val manager = manager(repo, store, pairing)
        manager.login("shooter_one", "pw123456")
        assertEquals(AuthState.AUTHENTICATED, manager.state.value)

        manager.logout()

        assertEquals(AuthState.LOGGED_OUT, manager.state.value)
        assertNull(store.token)
        assertEquals(1, repo.logoutCalls) // server revocation attempted
        assertNotNull(pairing.saved)      // pairing survives logout
    }

    // --- role parsing ---

    @Test
    fun `unknown backend role yields null role, never an invented role`() = runTest {
        val repo = AuthFakeAuthRepository()
        repo.meOutcome = PilssResult.Success(
            AuthUserResponse(id = "u", username = "x", role = "superadmin", isActive = true)
        )
        val store = AuthFakeSecureStore()
        store.saveToken("role-test-token-0001")
        val manager = manager(repo, store)

        var result: RestoreResult? = null
        manager.restoreSession { result = it }

        assertEquals(RestoreResult.AUTHENTICATED, result)
        assertNull(manager.user.value?.role)
    }
}

// ---------------------------------------------------------------------------
// Login error message mapping (user-safe messages only)
// ---------------------------------------------------------------------------

class LoginErrorMessageTest {

    @Test
    fun `each failure class maps to its fixed message`() {
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.UNAUTHORIZED)
                .contains("Invalid username or password")
        )
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.FORBIDDEN)
                .contains("not paired")
        )
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.SERVER_UNAVAILABLE)
                .contains("temporarily unavailable")
        )
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.CONNECTION_TIMEOUT)
                .contains("Unable to reach")
        )
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.NETWORK_UNREACHABLE)
                .contains("Unable to reach")
        )
        assertTrue(
            org.pilss.mobile.ui.screens.loginErrorMessage(PilssErrorKind.UNKNOWN)
                .contains("temporarily unavailable")
        )
    }
}

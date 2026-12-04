package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.auth.LoginMode
import org.pilss.mobile.ui.notify.AppNotice
import org.pilss.mobile.ui.notify.NoticeSeverity

private val DUAL_ADDR = WorkstationAddress("192.168.1.105", 8000)

private fun devUser() = AuthUserResponse(
    id = "u9", username = "cxrjhaan", role = "developer", isActive = true
)

private fun loginOk() = PilssResult.Success(
    MobileLoginResponse(
        authenticated = true,
        accessToken = "opaque-token-dual",
        user = devUser()
    )
)

private class DualFakeAuthRepository(
    var loginOutcome: PilssResult<MobileLoginResponse> = loginOk(),
    var manualOutcome: PilssResult<MobileLoginResponse> = loginOk()
) : AuthRepository {
    var loginCalls = 0
    var manualCalls = 0
    var lastDeviceId: String? = null

    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> {
        loginCalls += 1
        lastDeviceId = request.deviceId
        return loginOutcome
    }

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> {
        manualCalls += 1
        return manualOutcome
    }

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
        PilssResult.Success(devUser())

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
        PilssResult.Success(Unit)

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> =
        PilssResult.Success(MobileHeartbeatResponse(status = "ok"))
}

private class DualFakeSecureStore(var token: String? = null) : SecureSessionStore {
    override fun saveToken(token: String) {
        this.token = token
    }

    override fun loadToken(): String? = token
    override fun clearToken() {
        token = null
    }
}

private class DualFakePairingStore(var paired: PairedWorkstation? = null) : PairingStore {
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

private class DualFakeConfig(var saved: WorkstationAddress? = null) : WorkstationConfigStore {
    override fun load(): WorkstationAddress? = saved
    override fun save(address: WorkstationAddress) {
        saved = address
    }

    override fun clear() {
        saved = null
    }
}

private class DualFakeIdentity : DeviceIdentityStore {
    override fun getOrCreateDeviceId(): String = "install-id-0001"
    override fun reset() = Unit
}

private fun pairedDevice() = PairedWorkstation(
    host = DUAL_ADDR.host,
    port = DUAL_ADDR.port,
    deviceId = "registered-device-1",
    pairedAtEpochMs = 0L,
    protocolVersion = 1
)

@OptIn(ExperimentalCoroutinesApi::class)
class DualLoginTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    private fun manager(
        repo: DualFakeAuthRepository = DualFakeAuthRepository(),
        pairing: DualFakePairingStore = DualFakePairingStore(),
        notices: MutableList<AppNotice> = mutableListOf()
    ): Triple<AuthManager, DualFakeAuthRepository, MutableList<AppNotice>> {
        val authManager = AuthManager(
            authRepository = repo,
            sessionStore = DualFakeSecureStore(),
            pairingStore = pairing,
            scope = testScope(),
            configStore = DualFakeConfig(saved = DUAL_ADDR),
            onNotice = { notices.add(it) }
        )
        return Triple(authManager, repo, notices)
    }

    @Test
    fun `unpaired login uses the manual endpoint with QR-free request`() = runTest {
        val (authManager, repo, _) = manager()
        authManager.login("cxrjhaan", "secret")

        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
        assertEquals(0, repo.loginCalls)
        assertEquals(1, repo.manualCalls)
        assertEquals(LoginMode.MANUAL, authManager.loginMode.value)
    }

    @Test
    fun `paired login uses the registered-device endpoint`() = runTest {
        val (authManager, repo, _) = manager(pairing = DualFakePairingStore(pairedDevice()))
        authManager.login("cxrjhaan", "secret")

        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
        assertEquals(1, repo.loginCalls)
        assertEquals(0, repo.manualCalls)
        assertEquals("registered-device-1", repo.lastDeviceId)
        assertEquals(LoginMode.QR_PAIRED, authManager.loginMode.value)
    }

    @Test
    fun `manual login success emits a welcome notice`() = runTest {
        val (authManager, _, notices) = manager()
        authManager.login("cxrjhaan", "secret")

        assertEquals(1, notices.size)
        assertEquals(NoticeSeverity.SUCCESS, notices[0].severity)
        assertTrue(notices[0].message.contains("cxrjhaan"))
    }

    @Test
    fun `manual login failure emits an error notice and keeps no token`() = runTest {
        val repo = DualFakeAuthRepository(
            manualOutcome = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
        )
        val store = DualFakeSecureStore()
        val seen = mutableListOf<AppNotice>()
        val authManager = AuthManager(
            authRepository = repo,
            sessionStore = store,
            pairingStore = DualFakePairingStore(),
            scope = testScope(),
            configStore = DualFakeConfig(saved = DUAL_ADDR),
            onNotice = { seen.add(it) }
        )
        authManager.login("cxrjhaan", "wrong")

        assertEquals(AuthState.AUTH_ERROR, authManager.state.value)
        assertNull(store.token)
        assertEquals(1, seen.size)
        assertEquals(NoticeSeverity.ERROR, seen[0].severity)
    }

    @Test
    fun `logout clears the login mode`() = runTest {
        val (authManager, _, _) = manager(pairing = DualFakePairingStore(pairedDevice()))
        authManager.login("cxrjhaan", "secret")
        assertEquals(LoginMode.QR_PAIRED, authManager.loginMode.value)

        authManager.logout()

        assertEquals(AuthState.LOGGED_OUT, authManager.state.value)
        assertNull(authManager.loginMode.value)
    }

    @Test
    fun `revoked device emits a revocation notice`() = runTest {
        val seen = mutableListOf<AppNotice>()
        val authManager = AuthManager(
            authRepository = DualFakeAuthRepository(),
            sessionStore = DualFakeSecureStore(),
            pairingStore = DualFakePairingStore(),
            scope = testScope(),
            onNotice = { seen.add(it) }
        )
        authManager.onDeviceRevoked()

        assertEquals(AuthState.DEVICE_REVOKED, authManager.state.value)
        assertEquals(1, seen.size)
        assertEquals(NoticeSeverity.ERROR, seen[0].severity)
    }
}

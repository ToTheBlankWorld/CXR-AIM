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
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.auth.HeartbeatManager

/** Shared fakes for Stage 5 heartbeat/revocation tests. */
private class HeartbeatFakePairingStore : PairingStore {
    var saved: PairedWorkstation? = PairedWorkstation("192.168.1.105", 8000, "device-identity-0001", 0L, 1)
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

private class HeartbeatFakeSecureStore : SecureSessionStore {
    var token: String? = null
    override fun saveToken(token: String) {
        this.token = token
    }

    override fun loadToken(): String? = token
    override fun clearToken() {
        token = null
    }
}

private class HeartbeatFakeIdentity : DeviceIdentityStore {
    var resetCount = 0
    private var current = "device-identity-0001"
    override fun getOrCreateDeviceId(): String = current
    override fun reset() {
        resetCount += 1
        current = "device-identity-$resetCount-regenerated"
    }
}

private class HeartbeatFakeAuthRepository : AuthRepository {
    var heartbeatOutcome: PilssResult<MobileHeartbeatResponse> = PilssResult.Success(
        MobileHeartbeatResponse(status = "ok", lastSeenAt = null, staleAfterMinutes = 2)
    )
    var meOutcome: PilssResult<AuthUserResponse> = PilssResult.Success(
        AuthUserResponse("u1", "shooter_one", "shooter", true)
    )
    var heartbeatCalls = 0
    var lastHeartbeat: MobileHeartbeatRequest? = null

    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> = PilssResult.Success(
        MobileLoginResponse(
            authenticated = true,
            accessToken = "opaque-token-0123456789abcdef",
            tokenType = "Bearer",
            expiresAt = "2099-01-01T00:00:00Z",
            user = AuthUserResponse("u1", "shooter_one", "shooter", true)
        )
    )

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> = meOutcome

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> = PilssResult.Success(
        MobileLoginResponse(
            authenticated = true,
            accessToken = "opaque-token-0123456789abcdef",
            tokenType = "Bearer",
            expiresAt = "2099-01-01T00:00:00Z",
            user = AuthUserResponse("u1", "shooter_one", "shooter", true)
        )
    )

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
        PilssResult.Success(Unit)

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> {
        heartbeatCalls += 1
        lastHeartbeat = request
        return heartbeatOutcome
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class HeartbeatManagerTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    private fun authenticatedManager(
        repo: HeartbeatFakeAuthRepository = HeartbeatFakeAuthRepository(),
        store: HeartbeatFakeSecureStore = HeartbeatFakeSecureStore()
    ): Triple<AuthManager, HeartbeatFakeAuthRepository, HeartbeatFakeSecureStore> {
        val authManager = AuthManager(repo, store, HeartbeatFakePairingStore(), testScope())
        authManager.login("shooter_one", "pw123456")
        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
        return Triple(authManager, repo, store)
    }

    private fun heartbeat(
        authManager: AuthManager,
        repo: HeartbeatFakeAuthRepository
    ): HeartbeatManager = HeartbeatManager(
        authRepository = repo,
        authManager = authManager,
        pairingStore = HeartbeatFakePairingStore(),
        appVersionProvider = { "0.5.0-stage5" },
        scope = testScope()
    )

    @Test
    fun `heartbeat sends app version when authenticated`() = runTest {
        val (authManager, repo, _) = authenticatedManager()
        val hb = heartbeat(authManager, repo)

        hb.send()

        assertEquals(1, repo.heartbeatCalls)
        assertEquals("0.5.0-stage5", repo.lastHeartbeat?.appVersion)
        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
    }

    @Test
    fun `no heartbeat when logged out`() = runTest {
        val repo = HeartbeatFakeAuthRepository()
        val authManager = AuthManager(repo, HeartbeatFakeSecureStore(), HeartbeatFakePairingStore(), testScope())
        val hb = heartbeat(authManager, repo)

        hb.send()

        assertEquals(0, repo.heartbeatCalls)
    }

    @Test
    fun `403 device revoked clears token, enters DEVICE_REVOKED, keeps pairing`() = runTest {
        val pairing = HeartbeatFakePairingStore()
        val (authManager, repo, store) = authenticatedManager()
        val hb = HeartbeatManager(
            repo, authManager, pairing, { "0.5.0-stage5" }, testScope()
        )
        repo.heartbeatOutcome = PilssResult.Failure(PilssError(PilssErrorKind.DEVICE_REVOKED))

        hb.send()

        assertEquals(AuthState.DEVICE_REVOKED, authManager.state.value)
        assertNull(store.token) // auth gone...
        assertNotNull(pairing.saved) // ...pairing preserved until explicit return-to-connect
        assertEquals(1, repo.heartbeatCalls) // never retried automatically
    }

    @Test
    fun `401 during heartbeat is session expiry, not revocation`() = runTest {
        val (authManager, repo, store) = authenticatedManager()
        val hb = heartbeat(authManager, repo)
        repo.heartbeatOutcome = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

        hb.send()

        assertEquals(AuthState.SESSION_EXPIRED, authManager.state.value)
        assertNull(store.token)
    }

    @Test
    fun `network failure during heartbeat keeps session alive`() = runTest {
        val (authManager, repo, store) = authenticatedManager()
        val hb = heartbeat(authManager, repo)
        repo.heartbeatOutcome = PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))

        hb.send()

        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
        assertNotNull(store.token) // timeout never deletes the session
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class RevocationPairingPolicyTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    @Test
    fun `unpair with resetIdentity regenerates the installation identity`() = runTest {
        val pairingStore = HeartbeatFakePairingStore()
        val identity = HeartbeatFakeIdentity()
        val pairingManager = org.pilss.mobile.domain.pairing.PairingManager(
            pairingRepository = org.pilss.mobile.data.repository.RetrofitPairingRepository(
                okhttp3.OkHttpClient()
            ),
            pairingStore = pairingStore,
            deviceIdentityStore = identity,
            scope = testScope()
        )
        assertNotNull(pairingManager.paired.value)

        pairingManager.unpair(resetIdentity = true)

        assertNull(pairingManager.paired.value)
        assertNull(pairingStore.saved)
        assertEquals(1, identity.resetCount) // fresh identity for the new QR
    }

    @Test
    fun `plain unpair keeps the installation identity`() = runTest {
        val pairingStore = HeartbeatFakePairingStore()
        val identity = HeartbeatFakeIdentity()
        val pairingManager = org.pilss.mobile.domain.pairing.PairingManager(
            pairingRepository = org.pilss.mobile.data.repository.RetrofitPairingRepository(
                okhttp3.OkHttpClient()
            ),
            pairingStore = pairingStore,
            deviceIdentityStore = identity,
            scope = testScope()
        )

        pairingManager.unpair()

        assertEquals(0, identity.resetCount)
    }

    @Test
    fun `startup after revocation reaches DEVICE_REVOKED via restore`() = runTest {
        val repo = HeartbeatFakeAuthRepository()
        repo.meOutcome = PilssResult.Failure(PilssError(PilssErrorKind.DEVICE_REVOKED))
        val store = HeartbeatFakeSecureStore()
        store.saveToken("revoked-session-token")
        val authManager = AuthManager(repo, store, HeartbeatFakePairingStore(), testScope())

        var result: org.pilss.mobile.domain.auth.RestoreResult? = null
        authManager.restoreSession { result = it }

        // The server's revocation is authoritative; the app must NOT
        // automatically re-authenticate or re-pair.
        assertEquals(AuthState.DEVICE_REVOKED, authManager.state.value)
        assertNull(store.token)
        assertTrue(result != org.pilss.mobile.domain.auth.RestoreResult.AUTHENTICATED)
    }
}

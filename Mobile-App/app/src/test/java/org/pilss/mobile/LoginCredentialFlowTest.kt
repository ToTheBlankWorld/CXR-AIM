package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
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
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.RememberMeStore
import org.pilss.mobile.data.local.RememberedLoginMode
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.ui.screens.LoginViewModel

/**
 * Credential-flow regressions for the login/autofill contract:
 *
 * - the password reaches the authentication request in flight,
 * - it is retained while the attempt is in flight (the system password
 *   manager needs the values present to offer "Save password?" after a
 *   successful SIGN IN + autofill commit),
 * - it is cleared from UI state on every terminal outcome,
 * - Remember Me persists username/workstation/mode — never a password
 *   (its save API has no password parameter by construction),
 * - the stored session holds an opaque token, never the password.
 *
 * No test here depends on Google's proprietary save UI; that half is
 * verified on a real device with an active autofill service.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LoginCredentialFlowTest {

    private class FakeConfig(var saved: WorkstationAddress? = null) : WorkstationConfigStore {
        override fun load(): WorkstationAddress? = saved
        override fun save(address: WorkstationAddress) {
            saved = address
        }

        override fun clear() {
            saved = null
        }
    }

    private class FakePairing(var paired: PairedWorkstation? = null) : PairingStore {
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

    private class FakeIdentity : DeviceIdentityStore {
        override fun getOrCreateDeviceId(): String = "credential-flow-id"
        override fun reset() = Unit
    }

    private class FakeSecure(var token: String? = null) : SecureSessionStore {
        override fun saveToken(token: String) {
            this.token = token
        }

        override fun loadToken(): String? = token
        override fun clearToken() {
            token = null
        }
    }

    private class FakeRemember : RememberMeStore {
        private val _rememberMe = MutableStateFlow(true)
        override val rememberMe: StateFlow<Boolean> = _rememberMe
        private val _lastUsername = MutableStateFlow<String?>(null)
        override val lastUsername: StateFlow<String?> = _lastUsername
        override val lastWorkstation: StateFlow<WorkstationAddress?> = MutableStateFlow(null)
        override val lastMode: StateFlow<RememberedLoginMode?> = MutableStateFlow(null)
        var savedUsername: String? = null

        override fun saveRemembered(
            username: String,
            workstation: WorkstationAddress?,
            mode: RememberedLoginMode?
        ) {
            savedUsername = username
            _lastUsername.value = username
        }

        override fun clearRemembered() {
            _lastUsername.value = null
        }

        override fun setRememberMe(enabled: Boolean) {
            _rememberMe.value = enabled
        }
    }

    private class FakeAuth(
        var manualOutcome: PilssResult<MobileLoginResponse> = PilssResult.Failure(
            PilssError(PilssErrorKind.UNAUTHORIZED)
        )
    ) : AuthRepository {
        var lastManualPassword: String? = null

        override suspend fun login(
            address: WorkstationAddress,
            request: MobileLoginRequest
        ): PilssResult<MobileLoginResponse> =
            PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

        override suspend fun manualLogin(
            address: WorkstationAddress,
            request: MobileManualLoginRequest
        ): PilssResult<MobileLoginResponse> {
            lastManualPassword = request.password
            return manualOutcome
        }

        override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
            PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

        override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
            PilssResult.Success(Unit)

        override suspend fun heartbeat(
            address: WorkstationAddress,
            request: MobileHeartbeatRequest
        ): PilssResult<MobileHeartbeatResponse> =
            PilssResult.Failure(PilssError(PilssErrorKind.UNKNOWN))
    }

    private class FakePairingRepo : PairingRepository {
        override suspend fun complete(
            address: WorkstationAddress,
            request: PairingCompleteRequest
        ): PilssResult<PairingCompleteResponse> =
            PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "unused"))
    }

    private val manualAddress = WorkstationAddress("10.37.132.219", 8000)

    private fun env(auth: FakeAuth = FakeAuth()): Quad {
        val scope = CoroutineScope(UnconfinedTestDispatcher())
        val config = FakeConfig(manualAddress)
        val pairingStore = FakePairing()
        val secure = FakeSecure()
        val remember = FakeRemember()
        val authManager = AuthManager(auth, secure, pairingStore, scope, config)
        val pairingManager = PairingManager(FakePairingRepo(), pairingStore, FakeIdentity(), scope)
        val vm = LoginViewModel(authManager, pairingManager, config, remember)
        return Quad(auth, secure, remember, vm)
    }

    private data class Quad(
        val auth: FakeAuth,
        val secure: FakeSecure,
        val remember: FakeRemember,
        val vm: LoginViewModel
    )

    private fun loginResponse() = MobileLoginResponse(
        true, "token-shooter1", "Bearer", null,
        AuthUserResponse("u1", "shooter1", "shooter", true)
    )

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `failed login clears the password but preserves it in flight`() = runTest {
        val (auth, _, _, vm) = env()
        vm.onUsernameChange("shooter1")
        vm.onPasswordChange("super-secret-pw")
        vm.submit()

        // In flight the credential reached the request (never stored)...
        assertEquals("super-secret-pw", auth.lastManualPassword)
        // ...and the terminal failure cleared it from UI state.
        assertEquals("", vm.uiState.value.password)
        assertEquals("shooter1", vm.uiState.value.username)
    }

    @Test
    fun `password survives until the post-commit clear on success`() = runTest {
        val (auth, secure, remember, vm) = env(FakeAuth(manualOutcome = PilssResult.Success(loginResponse())))
        vm.onUsernameChange("shooter1")
        vm.onPasswordChange("super-secret-pw")
        vm.submit()

        // Authenticated: values still present for the autofill commit...
        assertEquals(AuthState.AUTHENTICATED, vm.uiState.value.authState)
        assertEquals("super-secret-pw", vm.uiState.value.password)
        // ...then the screen commits and explicitly clears.
        vm.clearPassword()
        assertEquals("", vm.uiState.value.password)
        // Remember-me keeps the username only (no password parameter exists)...
        assertEquals("shooter1", remember.savedUsername)
        // ...and the stored session holds a token, never the password.
        assertEquals("token-shooter1", secure.token)
    }

    @Test
    fun `remember me contract has no password surface`() = runTest {
        // Compile-time contract: RememberMeStore.saveRemembered takes
        // (username, workstation, mode). This test pins the runtime half:
        // after a successful login only the username is remembered.
        val (_, _, remember, vm) = env(FakeAuth(manualOutcome = PilssResult.Success(loginResponse())))
        vm.onUsernameChange("shooter1")
        vm.onPasswordChange("pw-never-stored-anywhere")
        vm.submit()

        assertEquals("shooter1", remember.savedUsername)
        assertEquals("shooter1", remember.lastUsername.value)
    }
}

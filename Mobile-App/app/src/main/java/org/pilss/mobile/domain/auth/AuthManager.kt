/**
 * Domain — authentication use cases (Stage 4).
 *
 * AuthManager owns the AUTHENTICATION state machine, strictly separate
 * from pairing state (PairingManager). PAIRING proves the installation is
 * associated with the workstation; AUTHENTICATION proves the user has
 * valid credentials. Logout and 401 never touch pairing state.
 */
package org.pilss.mobile.domain.auth

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.ui.notify.AppNotice
import org.pilss.mobile.ui.notify.NoticeCategory
import org.pilss.mobile.ui.notify.NoticeSeverity
import org.pilss.mobile.data.repository.AuthRepository

/**
 * Authentication state. Independent from pairing state by design:
 *  - LOGGED_OUT / SESSION_EXPIRED keep the device PAIRED.
 *  - Only a confirmed 401 clears the token; network problems never do.
 *  - DEVICE_REVOKED means the server disabled this device (403): the token
 *    is cleared, pairing is kept until the user explicitly returns to the
 *    connect flow — the device is never silently re-paired.
 */
enum class AuthState {
    LOGGED_OUT,
    AUTHENTICATING,
    AUTHENTICATED,
    SESSION_EXPIRED,
    AUTH_ERROR,
    DEVICE_REVOKED
}

/** Which authentication context established the current session. */
enum class LoginMode { MANUAL, QR_PAIRED }

/** The authenticated user as reported by the backend (/auth/me). */
data class AuthenticatedUser(
    val id: String,
    val username: String,
    val role: UserRole?,
    val isActive: Boolean
)

sealed interface RestoreResult {
    data object AUTHENTICATED : RestoreResult
    data object NO_SESSION : RestoreResult
    data object SESSION_EXPIRED : RestoreResult
    data object WORKSTATION_UNREACHABLE : RestoreResult
    data object DEVICE_REVOKED : RestoreResult
    data object AUTH_ERROR : RestoreResult
}

class AuthManager(
    private val authRepository: AuthRepository,
    private val sessionStore: SecureSessionStore,
    private val pairingStore: PairingStore,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    /**
     * Manual workstation selection (null in unit tests). With no QR
     * pairing, login/restore target the explicitly configured workstation
     * instead of failing outright. Pairing itself is never fabricated —
     * the backend still enforces its device requirement.
     */
    private val configStore: WorkstationConfigStore? = null,
    /**
     * Fired exactly once per authentication transition (success, failure,
     * revocation). Null in unit tests; the container wires the app
     * notification center.
     */
    private val onNotice: ((AppNotice) -> Unit)? = null
) {
    private val _state = MutableStateFlow(AuthState.LOGGED_OUT)
    val state: StateFlow<AuthState> = _state.asStateFlow()

    private val _user = MutableStateFlow<AuthenticatedUser?>(null)
    val user: StateFlow<AuthenticatedUser?> = _user.asStateFlow()

    private val _loginMode = MutableStateFlow<LoginMode?>(null)

    /** Context of the current session (null when signed out). */
    val loginMode: StateFlow<LoginMode?> = _loginMode.asStateFlow()

    private val _lastErrorKind = MutableStateFlow<PilssErrorKind?>(null)
    val lastErrorKind: StateFlow<PilssErrorKind?> = _lastErrorKind.asStateFlow()

    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { paired ->
            return WorkstationAddress(paired.host, paired.port)
        }
        // Manual connection fallback: the explicitly selected workstation.
        return configStore?.load()
    }

    /**
     * Login against the active workstation (paired preferred, else the
     * manually configured one). The endpoint — and therefore the security
     * context — follows the device state, never a client flag:
     * a registered pairing uses the paired-device endpoint, otherwise the
     * explicit manual endpoint. The password lives only inside the request
     * object — never persisted, never logged.
     */
    fun login(username: String, password: String) {
        val address = workstationAddress()
        if (address == null) {
            _lastErrorKind.value = PilssErrorKind.INVALID_SERVER
            _state.value = AuthState.AUTH_ERROR
            return
        }
        // A fresh attempt clears any previous (possibly stale) error — the
        // UI must never show a dead-network message for a live retry.
        _lastErrorKind.value = null
        _state.value = AuthState.AUTHENTICATING
        val paired = pairingStore.loadPaired()
        scope.launch {
            if (paired != null) {
                val request = MobileLoginRequest(
                    username = username,
                    password = password,
                    deviceId = paired.deviceId,
                    platform = "android"
                )
                when (val result = authRepository.login(address, request)) {
                    is PilssResult.Success ->
                        onLoginSuccess(result.data, LoginMode.QR_PAIRED)
                    is PilssResult.Failure ->
                        onLoginFailure(result.error.kind)
                    PilssResult.Loading -> Unit
                }
            } else {
                val request = MobileManualLoginRequest(
                    username = username,
                    password = password,
                    platform = "android"
                )
                when (val result = authRepository.manualLogin(address, request)) {
                    is PilssResult.Success ->
                        onLoginSuccess(result.data, LoginMode.MANUAL)
                    is PilssResult.Failure ->
                        onLoginFailure(result.error.kind)
                    PilssResult.Loading -> Unit
                }
            }
        }
    }

    private fun onLoginSuccess(data: MobileLoginResponse, mode: LoginMode) {
        sessionStore.saveToken(data.accessToken)
        _user.value = data.user.toAuthenticatedUser()
        _lastErrorKind.value = null
        _loginMode.value = mode
        _state.value = AuthState.AUTHENTICATED
        val name = data.user.username
        onNotice?.invoke(
            AppNotice(
                id = 0L,
                severity = NoticeSeverity.SUCCESS,
                title = "Login successful",
                message = "Welcome back, $name.",
                category = NoticeCategory.LOGIN_SECURITY
            )
        )
    }

    private fun onLoginFailure(kind: PilssErrorKind) {
        _user.value = null
        _lastErrorKind.value = kind
        _state.value = AuthState.AUTH_ERROR
        onNotice?.invoke(
            AppNotice(
                id = 0L,
                severity = NoticeSeverity.ERROR,
                title = "Login failed",
                message = loginFailureMessage(kind),
                category = NoticeCategory.LOGIN_SECURITY
            )
        )
    }

    /**
     * Startup restoration (no stored passwords — the stored TOKEN is
     * validated against /auth/me). A 401 clears the token and reports
     * SESSION_EXPIRED; a network failure keeps the token (workstation may
     * simply be offline) and reports WORKSTATION_UNREACHABLE.
     */
    fun restoreSession(onResult: (RestoreResult) -> Unit) {
        val address = workstationAddress()
        val token = sessionStore.loadToken()
        if (address == null || token == null) {
            _state.value = AuthState.LOGGED_OUT
            onResult(RestoreResult.NO_SESSION)
            return
        }
        _state.value = AuthState.AUTHENTICATING
        scope.launch {
            when (val result = authRepository.me(address)) {
                is PilssResult.Success -> {
                    _user.value = result.data.toAuthenticatedUser()
                    _lastErrorKind.value = null
                    // A restored session carries the same context a fresh
                    // login would: paired installations are QR-bound,
                    // device-unbound (manual) sessions are MANUAL. Shell
                    // guards and heartbeat rely on this — a MANUAL session
                    // is valid without pairing.
                    _loginMode.value =
                        if (pairingStore.loadPaired() != null) LoginMode.QR_PAIRED
                        else LoginMode.MANUAL
                    _state.value = AuthState.AUTHENTICATED
                    onResult(RestoreResult.AUTHENTICATED)
                }
                is PilssResult.Failure -> {
                    when (result.error.kind) {
                        PilssErrorKind.UNAUTHORIZED -> {
                            // Confirmed session invalidation: token gone,
                            // pairing untouched, user returns to Login.
                            onSessionExpired()
                            onResult(RestoreResult.SESSION_EXPIRED)
                        }
                        PilssErrorKind.DEVICE_REVOKED -> {
                            // The device was revoked server-side: token gone,
                            // pairing kept until explicit return-to-connect.
                            onDeviceRevoked()
                            onResult(RestoreResult.DEVICE_REVOKED)
                        }
                        PilssErrorKind.NETWORK_UNREACHABLE,
                        PilssErrorKind.CONNECTION_TIMEOUT -> {
                            // Do NOT delete the token on a timeout — the
                            // workstation may just be offline.
                            _lastErrorKind.value = result.error.kind
                            _state.value = AuthState.AUTH_ERROR
                            onResult(RestoreResult.WORKSTATION_UNREACHABLE)
                        }
                        else -> {
                            _lastErrorKind.value = result.error.kind
                            _state.value = AuthState.AUTH_ERROR
                            onResult(RestoreResult.AUTH_ERROR)
                        }
                    }
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /**
     * Logout: revoke the server session, delete the local token, return to
     * LOGGED_OUT. The device REMAINS PAIRED — logout never triggers QR
     * pairing again.
     */
    fun logout() {
        val address = workstationAddress()
        _state.value = AuthState.LOGGED_OUT
        _user.value = null
        _loginMode.value = null
        scope.launch {
            if (address != null) {
                // Best-effort server revocation; local state is cleared regardless.
                authRepository.logout(address)
            }
            sessionStore.clearToken()
        }
    }

    /**
     * Re-fetches the authoritative profile (/auth/me) — Stage 7 profile
     * refresh. Role changes server-side are reflected here; 401 clears the
     * session (expired), 403-device-revoked keeps the Stage 5 flow, network
     * failures keep the current user and surface the error kind.
     */
    fun refreshCurrentUser() {
        val address = workstationAddress() ?: return
        scope.launch {
            when (val result = authRepository.me(address)) {
                is PilssResult.Success -> {
                    _user.value = result.data.toAuthenticatedUser()
                    _lastErrorKind.value = null
                    if (_state.value != AuthState.AUTHENTICATED) {
                        _state.value = AuthState.AUTHENTICATED
                    }
                }
                is PilssResult.Failure -> when (result.error.kind) {
                    PilssErrorKind.UNAUTHORIZED -> onSessionExpired()
                    PilssErrorKind.DEVICE_REVOKED -> onDeviceRevoked()
                    else -> _lastErrorKind.value = result.error.kind
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /**
     * Handles a server-side DEVICE_REVOKED response (403): clears the auth
     * token, keeps the local pairing until the user explicitly returns to
     * the connect flow, and never retries authentication automatically.
     */
    fun onDeviceRevoked() {
        sessionStore.clearToken()
        _user.value = null
        _loginMode.value = null
        _state.value = AuthState.DEVICE_REVOKED
        onNotice?.invoke(
            AppNotice(
                id = 0L,
                severity = NoticeSeverity.ERROR,
                title = "Device revoked",
                message = "This device was revoked by the workstation.",
                category = NoticeCategory.LOGIN_SECURITY,
                system = true
            )
        )
    }

    /**
     * Handles a confirmed 401 (session expired/revoked server-side): clears
     * the token; the device stays PAIRED and the user returns to Login.
     */
    fun onSessionExpired() {
        sessionStore.clearToken()
        _user.value = null
        _lastErrorKind.value = null
        _loginMode.value = null
        _state.value = AuthState.SESSION_EXPIRED
    }

    private fun org.pilss.mobile.data.dto.AuthUserResponse.toAuthenticatedUser() =
        AuthenticatedUser(
            id = id,
            username = username,
            role = UserRole.fromRaw(role),
            isActive = isActive
        )
}

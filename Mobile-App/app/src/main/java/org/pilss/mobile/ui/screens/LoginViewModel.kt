package org.pilss.mobile.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.RememberMeStore
import org.pilss.mobile.data.local.RememberedLoginMode
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingManager

/** Reachability of the configured workstation, distinct from configuration. */
enum class WorkstationStatus { NOT_CONFIGURED, UNKNOWN, CHECKING, ONLINE, OFFLINE }

data class LoginUiState(
    val username: String = "",
    val password: String = "",
    val authState: AuthState = AuthState.LOGGED_OUT,
    val pairedWorkstation: String? = null,
    val workstation: String? = null,
    val workstationStatus: WorkstationStatus = WorkstationStatus.NOT_CONFIGURED,
    val rememberMe: Boolean = false,
    val errorKind: PilssErrorKind? = null
)

/**
 * Presentation mapping for the workstation badge. A configured host is not
 * online until the health endpoint has answered for that exact address; a
 * failed/unknown/mismatched probe is never presented as online.
 */
internal fun resolveWorkstationStatus(
    configured: WorkstationAddress?,
    probed: WorkstationAddress?,
    state: ConnectionState
): WorkstationStatus = when {
    configured == null -> WorkstationStatus.NOT_CONFIGURED
    probed != configured -> WorkstationStatus.UNKNOWN
    state == ConnectionState.CONNECTED -> WorkstationStatus.ONLINE
    state == ConnectionState.CHECKING ||
        state == ConnectionState.CONNECTING ||
        state == ConnectionState.RECONNECTING -> WorkstationStatus.CHECKING
    state == ConnectionState.DISCONNECTED -> WorkstationStatus.UNKNOWN
    else -> WorkstationStatus.OFFLINE
}

/**
 * Real authentication (Stage 4). Credentials go straight into the login
 * request and are never persisted; the password is kept in editable state
 * only while the attempt is in flight (the system password manager needs
 * the values present to offer "Save password?" on success) and is cleared
 * on every terminal outcome — after the autofill commit on success, and
 * immediately on failure (the user re-types it).
 */
class LoginViewModel(
    private val authManager: AuthManager,
    private val pairingManager: PairingManager,
    private val configStore: WorkstationConfigStore,
    private val rememberMeStore: RememberMeStore? = null,
    private val connectionManager: ConnectionManager? = null
) : ViewModel() {

    private val inputs = MutableStateFlow(
        LoginInputs(
            username = rememberMeStore
                ?.takeIf { it.rememberMe.value }
                ?.lastUsername?.value
                .orEmpty()
        )
    )
    private val rememberMeFlow =
        rememberMeStore?.rememberMe ?: MutableStateFlow(false)
    private val workstationProbe =
        MutableStateFlow(WorkstationProbe(address = null, state = ConnectionState.DISCONNECTED))

    val uiState: StateFlow<LoginUiState> = combine(
        combine(
            inputs,
            authManager.state,
            authManager.lastErrorKind,
            pairingManager.paired,
            rememberMeFlow
        ) { input, state, errorKind, paired, rememberMe ->
            LoginBase(input, state, errorKind, paired, rememberMe)
        },
        workstationProbe
    ) { base, probe ->
        val configured = configStore.load()
        val pairedAddress = base.paired?.let { WorkstationAddress(it.host, it.port) }
        val effectiveAddress = pairedAddress ?: configured
        LoginUiState(
            username = base.input.username,
            password = base.input.password,
            authState = base.authState,
            pairedWorkstation = base.paired?.let { "${it.host}:${it.port}" },
            // Effective login target: paired preferred, else the manually
            // configured workstation. Shown so errors name the real host.
            workstation = effectiveAddress?.let { "${it.host}:${it.port}" },
            workstationStatus = resolveWorkstationStatus(
                configured = effectiveAddress,
                probed = probe.address,
                state = probe.state
            ),
            rememberMe = base.rememberMe,
            errorKind = base.errorKind
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, LoginUiState())

    init {
        // Observe the shared connection manager; the screen triggers one probe
        // per configured address (no polling).
        val manager = connectionManager
        if (manager != null) {
            viewModelScope.launch {
                combine(manager.state, manager.lastAddress) { state, address ->
                    WorkstationProbe(address = address, state = state)
                }.collect { workstationProbe.value = it }
            }
        }
    }

    /**
     * Health-check the effective login target once. The result is shown as
     * reachability, never inferred from the presence of configuration.
     */
    fun verifyWorkstation() {
        val manager = connectionManager ?: return
        val paired = pairingManager.paired.value
        val address = paired?.let { WorkstationAddress(it.host, it.port) }
            ?: configStore.load()
            ?: return
        manager.testConnection(address)
    }

    init {
        // Persist the non-sensitive login context exactly once per
        // successful sign-in (username / workstation / mode — never the
        // password, which TARIS never stores itself). A failed attempt
        // clears the password so it cannot linger in the UI tree.
        viewModelScope.launch {
            authManager.state.collect { authState ->
                if (authState == AuthState.AUTHENTICATED) {
                    onLoginSucceeded()
                }
            }
        }
        viewModelScope.launch {
            authManager.lastErrorKind.collect { errorKind ->
                if (errorKind != null) {
                    clearPassword()
                }
            }
        }
    }

    fun onRememberMeChange(enabled: Boolean) {
        rememberMeStore?.setRememberMe(enabled)
    }

    fun onUsernameChange(value: String) = inputs.update {
        it.copy(username = value.filter { c -> !c.isWhitespace() }.take(64))
    }

    fun onPasswordChange(value: String) = inputs.update {
        it.copy(password = value.take(128))
    }

    fun submit() {
        val current = inputs.value
        if (current.username.isBlank() || current.password.isBlank()) return
        if (authManager.state.value == AuthState.AUTHENTICATING) return
        // The password stays in editable state while the attempt is in
        // flight (autofill save needs it); terminal outcomes clear it —
        // failure via the error collector above, success via
        // [clearPassword] after the autofill commit.
        authManager.login(current.username.trim(), current.password)
    }

    /** Drops the password from editable state (post-commit / explicit). */
    fun clearPassword() {
        inputs.update { it.copy(password = "") }
    }

    private fun onLoginSucceeded() {
        val store = rememberMeStore ?: return
        if (!store.rememberMe.value) {
            store.clearRemembered()
            return
        }
        val paired = pairingManager.paired.value
        val address = paired?.let {
            org.pilss.mobile.core.network.WorkstationAddress(it.host, it.port)
        } ?: configStore.load()
        store.saveRemembered(
            username = inputs.value.username,
            workstation = address,
            mode = if (paired != null) {
                RememberedLoginMode.QR_PAIRED
            } else {
                RememberedLoginMode.MANUAL
            }
        )
    }
}

private data class LoginInputs(
    val username: String = "",
    val password: String = ""
)

private data class LoginBase(
    val input: LoginInputs,
    val authState: AuthState,
    val errorKind: PilssErrorKind?,
    val paired: PairedWorkstation?,
    val rememberMe: Boolean
)

private data class WorkstationProbe(
    val address: WorkstationAddress?,
    val state: ConnectionState
)

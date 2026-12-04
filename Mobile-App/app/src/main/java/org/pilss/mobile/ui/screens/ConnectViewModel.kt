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
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.domain.pairing.PairingManager

/** Editable inputs for the manual (development fallback) path. */
data class ConnectInputs(
    val hostInput: String = "",
    val portInput: String = WorkstationAddress.DEFAULT_PORT.toString(),
    val hostError: String? = null,
    val portError: String? = null,
    val manualVisible: Boolean = false
)

data class ConnectUiState(
    val hostInput: String = "",
    val portInput: String = WorkstationAddress.DEFAULT_PORT.toString(),
    val hostError: String? = null,
    val portError: String? = null,
    val manualVisible: Boolean = false,
    val connectionState: ConnectionState = ConnectionState.DISCONNECTED,
    val lastAddress: WorkstationAddress? = null,
    val lastHealth: ServerHealthResponse? = null,
    val paired: PairedWorkstation? = null,
    val pairingAttempt: PairingAttempt = PairingAttempt.IDLE,
    val savedAddress: WorkstationAddress? = null,
    val connecting: Boolean = false,
    val canConnect: Boolean = false
)

/**
 * Parses manual inputs into a validated address, or null when the inputs
 * are not a usable workstation endpoint. Pure (unit-testable).
 */
internal fun parseManualInputs(inputs: ConnectInputs): WorkstationAddress? {
    val host = WorkstationAddress.sanitizeHostInput(inputs.hostInput) ?: return null
    if (WorkstationAddress.validateHost(host) != null) return null
    val port = WorkstationAddress.parsePort(inputs.portInput) ?: return null
    if (WorkstationAddress.validatePort(port) != null) return null
    return WorkstationAddress(host = host, port = port)
}

/** Intermediate combine holder (keeps the flow arity inferable). */
private data class BaseStatus(
    val input: ConnectInputs,
    val state: ConnectionState,
    val address: WorkstationAddress?,
    val health: ServerHealthResponse?,
    val paired: PairedWorkstation?,
    val attempt: PairingAttempt
)

/**
 * Connect screen state (Stage 3): QR pairing is primary, the Stage 2
 * manual host/port flow remains as a development fallback, and a paired
 * workstation can be re-verified via the health endpoint or unpaired.
 */
class ConnectViewModel(
    private val connectionManager: ConnectionManager,
    private val pairingManager: PairingManager,
    private val configStore: WorkstationConfigStore,
    private val authManager: AuthManager
) : ViewModel() {

    private val inputs = MutableStateFlow(
        ConnectInputs(
            hostInput = configStore.load()?.host ?: "",
            portInput = (configStore.load()?.port ?: WorkstationAddress.DEFAULT_PORT).toString()
        )
    )
    private val savedConfig =
        MutableStateFlow<WorkstationAddress?>(configStore.load())
    private val connecting = MutableStateFlow(false)

    val uiState: StateFlow<ConnectUiState> = combine(
        combine(
            inputs,
            connectionManager.state,
            connectionManager.lastAddress,
            connectionManager.lastHealth,
            combine(pairingManager.paired, pairingManager.attempt) { paired, attempt ->
                paired to attempt
            }
        ) { input, state, address, health, (paired, attempt) ->
            BaseStatus(input, state, address, health, paired, attempt)
        },
        savedConfig,
        connecting
    ) { base, saved, isConnecting ->
        val parsed = parseManualInputs(base.input)
        ConnectUiState(
            hostInput = base.input.hostInput,
            portInput = base.input.portInput,
            hostError = base.input.hostError,
            portError = base.input.portError,
            manualVisible = base.input.manualVisible,
            connectionState = base.state,
            lastAddress = base.address,
            lastHealth = base.health,
            paired = base.paired,
            pairingAttempt = base.attempt,
            savedAddress = saved,
            connecting = isConnecting,
            // CONNECT is only offered for the freshly verified inputs —
            // editing afterwards re-requires a test.
            canConnect = !isConnecting && parsed != null &&
                base.state == ConnectionState.CONNECTED && base.address == parsed
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, ConnectUiState())

    // --- manual path (Stage 2 fallback) ---

    fun onHostChange(value: String) = inputs.update {
        it.copy(hostInput = value, hostError = null)
    }

    fun onPortChange(value: String) = inputs.update {
        it.copy(portInput = value.filter(Char::isDigit).take(5), portError = null)
    }

    fun toggleManual() = inputs.update { it.copy(manualVisible = !it.manualVisible) }

    fun testConnection() {
        val current = inputs.value
        val host = WorkstationAddress.sanitizeHostInput(current.hostInput)
        val hostError = when {
            host == null -> "Enter the workstation IP or hostname."
            else -> WorkstationAddress.validateHost(host)
        }
        val port = WorkstationAddress.parsePort(current.portInput)
        val portError = when {
            port == null -> "Port must be a number."
            else -> WorkstationAddress.validatePort(port)
        }
        if (hostError != null || portError != null) {
            inputs.update { it.copy(hostError = hostError, portError = portError) }
            return
        }

        val address = WorkstationAddress(host = host!!, port = port ?: WorkstationAddress.DEFAULT_PORT)
        // Probe only: persisting is the explicit CONNECT action's job, so a
        // failed test never overwrites a previously valid configuration.
        connectionManager.testConnection(address)
    }

    /**
     * Explicit manual connection: validates the inputs, requires them to be
     * the freshly verified address, then persists the selection as the
     * active workstation and navigates (via [onConnected], normally Login).
     *
     * Switching to a different workstation than the paired one ends the old
     * session and drops the obsolete pairing (identity is preserved); the
     * same workstation keeps pairing and session untouched. Never marks
     * anything paired or authenticated — those remain QR/login outcomes.
     * Every explicit tap navigates (persist/switch are idempotent), so the
     * button always visibly responds when enabled.
     */
    fun connectToWorkstation(onConnected: () -> Unit) {
        if (connecting.value) return
        val address = parseManualInputs(inputs.value)
        if (address == null) {
            // Surface field errors through the normal validation path.
            testConnection()
            return
        }
        if (connectionManager.state.value != ConnectionState.CONNECTED ||
            connectionManager.lastAddress.value != address
        ) {
            // Not freshly verified: probe first; CONNECT enables on success.
            testConnection()
            return
        }
        connecting.value = true
        try {
            val paired = pairingManager.paired.value
            if (paired != null && (paired.host != address.host || paired.port != address.port)) {
                authManager.logout()
                pairingManager.unpair()
            }
            configStore.save(address)
            savedConfig.value = address
            onConnected()
        } finally {
            connecting.value = false
        }
    }

    fun cancelTest() = connectionManager.cancel()

    // --- paired state (Stage 3) ---

    /** Health-checks the currently paired workstation (reconnect path). */
    fun verifyPaired() {
        val paired = pairingManager.paired.value ?: return
        connectionManager.testConnection(WorkstationAddress(paired.host, paired.port))
    }

    /** Explicit local unpair: clears local paired state only. */
    fun unpair() {
        connectionManager.cancel()
        pairingManager.unpair()
    }

    /**
     * Recovery for server-side refusal (e.g. this installation's device id
     * was revoked on the workstation): drops local pairing AND regenerates
     * the installation identity. The caller must scan a FRESHLY generated
     * QR afterwards — the failed session can never be reused.
     */
    fun resetDeviceIdentity() {
        connectionManager.cancel()
        pairingManager.unpair(resetIdentity = true)
    }

    /** Clears a shown pairing outcome after the user has seen it. */
    fun dismissPairingOutcome() = pairingManager.resetAttempt()
}

/**
 * Domain — workstation connection use cases.
 *
 * [ConnectionManager] holds the observable connection state for the whole
 * app. It is instance-safe (no global/static state) so many screens can
 * observe it, and per-device instances never interfere — a requirement of
 * the 20+ device architecture (backend health is stateless too).
 *
 * Stage 2: checks are explicitly triggered from the UI; no polling, no
 * infinite retry loops, no battery-draining background work. Lifecycle-
 * aware reconnecting arrives in Stage 6.
 */
package org.pilss.mobile.domain.pairing

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.repository.ConnectionRepository

/** Maps a structured failure onto the observable connection state. */
fun PilssErrorKind.toConnectionState(): ConnectionState = when (this) {
    PilssErrorKind.NETWORK_UNREACHABLE -> ConnectionState.UNREACHABLE
    PilssErrorKind.CONNECTION_TIMEOUT -> ConnectionState.TIMEOUT
    PilssErrorKind.INVALID_SERVER, PilssErrorKind.MALFORMED_RESPONSE -> ConnectionState.INVALID_SERVER
    PilssErrorKind.SERVER_UNAVAILABLE,
    PilssErrorKind.HTTP_ERROR,
    PilssErrorKind.UNAUTHORIZED,
    PilssErrorKind.FORBIDDEN,
    PilssErrorKind.DEVICE_REVOKED,
    PilssErrorKind.UNKNOWN -> ConnectionState.SERVER_ERROR
}

class ConnectionManager(
    private val repository: ConnectionRepository,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
) {
    private var checkJob: Job? = null

    private val _state = MutableStateFlow(ConnectionState.DISCONNECTED)
    val state: StateFlow<ConnectionState> = _state.asStateFlow()

    private val _lastAddress = MutableStateFlow<WorkstationAddress?>(null)
    val lastAddress: StateFlow<WorkstationAddress?> = _lastAddress.asStateFlow()

    private val _lastHealth = MutableStateFlow<ServerHealthResponse?>(null)
    val lastHealth: StateFlow<ServerHealthResponse?> = _lastHealth.asStateFlow()

    /**
     * Starts one health check against [address]. Any in-flight check is
     * cancelled first, so state transitions stay deterministic:
     * CHECKING → CONNECTED or a single failure state.
     */
    fun testConnection(address: WorkstationAddress) {
        checkJob?.cancel()
        _lastAddress.value = address
        _lastHealth.value = null
        _state.value = ConnectionState.CHECKING
        checkJob = scope.launch {
            when (val result = repository.checkHealth(address)) {
                is PilssResult.Success -> {
                    _lastHealth.value = result.data
                    _state.value = ConnectionState.CONNECTED
                }
                is PilssResult.Failure -> {
                    _state.value = result.error.kind.toConnectionState()
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /** Cancels any in-flight check and returns to DISCONNECTED. */
    fun cancel() {
        checkJob?.cancel()
        checkJob = null
        _lastHealth.value = null
        _state.value = ConnectionState.DISCONNECTED
    }
}

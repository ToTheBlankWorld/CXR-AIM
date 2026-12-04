/**
 * Domain — device heartbeat (Stage 5).
 *
 * Lightweight, lifecycle-aware: one heartbeat on authenticated startup, one
 * when the app returns to foreground, and an optional conservative periodic
 * tick while the app is actively used. NO background service, NO polling
 * loops while backgrounded, NO extra permissions.
 *
 * The heartbeat doubles as the revocation detector: a 403 "Device revoked"
 * is forwarded to AuthManager (token cleared, DEVICE_REVOKED state); a 401
 * is a normal session expiry. Neither is ever retried automatically.
 */
package org.pilss.mobile.domain.auth

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.repository.AuthRepository

class HeartbeatManager(
    private val authRepository: AuthRepository,
    private val authManager: AuthManager,
    private val pairingStore: PairingStore,
    private val appVersionProvider: () -> String?,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val periodicIntervalMs: Long = 5 * 60_000L,
    /**
     * Fired on meaningful connectivity transitions observed through the
     * heartbeat (lost / restored). Null in unit tests. Manual (device-
     * unbound) sessions never heartbeat, so they never emit here.
     */
    private val onConnectivity: ((connected: Boolean) -> Unit)? = null
) {
    private var periodicJob: Job? = null
    private var lastOk: Boolean? = null

    val authState: StateFlow<AuthState> get() = authManager.state

    /** One heartbeat now (authenticated startup / foreground return). */
    fun send() {
        if (authManager.state.value != AuthState.AUTHENTICATED) return
        // Manual (device-unbound) sessions have no registry presence to
        // refresh — and the backend would 400 unknown-device heartbeats.
        if (authManager.loginMode.value == LoginMode.MANUAL) return
        val address = workstationAddress() ?: return
        scope.launch {
            val result = authRepository.heartbeat(
                address,
                MobileHeartbeatRequest(appVersion = appVersionProvider())
            )
            if (result is PilssResult.Success) {
                if (lastOk == false) onConnectivity?.invoke(true)
                lastOk = true
            } else if (result is PilssResult.Failure) {
                when (result.error.kind) {
                    // Centralized classification — no retries, no recursion.
                    PilssErrorKind.DEVICE_REVOKED -> authManager.onDeviceRevoked()
                    PilssErrorKind.UNAUTHORIZED -> authManager.onSessionExpired()
                    PilssErrorKind.NETWORK_UNREACHABLE,
                    PilssErrorKind.CONNECTION_TIMEOUT,
                    PilssErrorKind.SERVER_UNAVAILABLE,
                    PilssErrorKind.HTTP_ERROR -> {
                        // Connectivity transition only (no spam: fires once
                        // per lost/restored edge, never per tick).
                        if (lastOk != false) onConnectivity?.invoke(false)
                        lastOk = false
                    }
                    else -> Unit // other failures: silent, next tick retries
                }
            }
        }
    }

    /** Foreground entered: one immediate heartbeat + conservative periodic. */
    fun onForeground() {
        send()
        startPeriodic()
    }

    /** Backgrounded: periodic heartbeat stops; nothing runs in background. */
    fun onBackground() {
        periodicJob?.cancel()
        periodicJob = null
    }

    private fun startPeriodic() {
        if (periodicJob?.isActive == true) return
        periodicJob = scope.launch {
            while (isActive) {
                delay(periodicIntervalMs)
                if (authManager.state.value == AuthState.AUTHENTICATED) {
                    send()
                } else {
                    break
                }
            }
        }
    }

    private fun workstationAddress(): WorkstationAddress? {
        val paired = pairingStore.loadPaired() ?: return null
        return WorkstationAddress(paired.host, paired.port)
    }
}

package org.pilss.mobile.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.RestoreResult
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.navigation.PilssDestinations

/**
 * Decides where the app lands after splash (Stage 4 startup flow):
 *
 *   UNPAIRED                    → Welcome (brand → connect/scan)
 *   PAIRED + valid session      → Authenticated shell (Dashboard)
 *   PAIRED + no/expired session → Login
 *   PAIRED + workstation offline→ Connect (paired + offline + retry)
 *
 * Restoration NEVER re-logins with stored credentials (none are stored)
 * and a network failure never deletes the pairing or the token.
 */
class StartupViewModel(
    private val pairingManager: PairingManager,
    private val connectionManager: ConnectionManager,
    private val authManager: AuthManager,
    private val configStore: WorkstationConfigStore? = null
) : ViewModel() {

    private val _destination = MutableStateFlow<String?>(null)
    val destination: StateFlow<String?> = _destination.asStateFlow()

    fun start() {
        val paired = pairingManager.paired.value
        if (paired == null) {
            val configured = configStore?.load()
            if (configured == null) {
                _destination.value = PilssDestinations.WELCOME
                return
            }
            // Manual connection without QR pairing: the selected workstation
            // survives restarts. Try a silent token restore first (returning
            // user lands straight in the shell); otherwise the workstation
            // is configured, so land on Login — never back on Welcome.
            // Restoration never fabricates a session — only a live /auth/me
            // yields SHELL. An unreachable workstation keeps the Connect
            // hub (health retry); revocation keeps its dedicated screen.
            connectionManager.testConnection(configured)
            authManager.restoreSession { result ->
                _destination.value = when (result) {
                    RestoreResult.AUTHENTICATED -> PilssDestinations.SHELL
                    RestoreResult.WORKSTATION_UNREACHABLE -> PilssDestinations.CONNECT
                    RestoreResult.DEVICE_REVOKED -> PilssDestinations.DEVICE_REVOKED
                    else -> PilssDestinations.LOGIN
                }
            }
            return
        }
        // Reachability check updates the shared connection state (the
        // Connect screen renders the offline/retry experience from it).
        connectionManager.testConnection(WorkstationAddress(paired.host, paired.port))

        authManager.restoreSession { result ->
            _destination.value = when (result) {
                RestoreResult.AUTHENTICATED -> PilssDestinations.SHELL
                RestoreResult.NO_SESSION -> PilssDestinations.LOGIN
                RestoreResult.SESSION_EXPIRED -> PilssDestinations.LOGIN
                RestoreResult.WORKSTATION_UNREACHABLE -> PilssDestinations.CONNECT
                RestoreResult.DEVICE_REVOKED -> PilssDestinations.DEVICE_REVOKED
                RestoreResult.AUTH_ERROR -> PilssDestinations.LOGIN
            }
        }
    }
}

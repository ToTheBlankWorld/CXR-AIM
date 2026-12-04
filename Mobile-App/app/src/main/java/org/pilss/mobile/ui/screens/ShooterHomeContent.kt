package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusRow
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * SHOOTER HOME (Stage 8): identity, connection, active-session discovery
 * via REST, and the primary LIVE SESSION call-to-action. When no session
 * is active an honest idle state is shown — never fake data.
 */
data class ShooterHomeUiState(
    val username: String? = null,
    val role: UserRole? = null,
    val deviceId: String? = null,
    val workstation: String? = null,
    val connectionState: ConnectionState = ConnectionState.DISCONNECTED,
    val loadingSessions: Boolean = false,
    val sessionsError: Boolean = false,
    val activeSessions: List<SessionDto> = emptyList()
)

class ShooterHomeViewModel(
    private val dataSource: SessionDataSource,
    private val pairingStore: PairingStore,
    authManager: AuthManager,
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) : ViewModel() {

    private val pairedInfo = pairingStore.loadPaired()
    private val _loading = MutableStateFlow(false)
    private val _error = MutableStateFlow(false)
    private val _sessions = MutableStateFlow<List<SessionDto>>(emptyList())

    fun refresh() {
        val address = workstationAddress() ?: return
        _loading.value = true
        _error.value = false
        viewModelScope.launch {
            when (val result = dataSource.activeSessions(address)) {
                is PilssResult.Success -> _sessions.value = result.data
                is PilssResult.Failure -> _error.value = true
                PilssResult.Loading -> Unit
            }
            _loading.value = false
        }
    }

    init {
        refresh()
    }

    val uiState: StateFlow<ShooterHomeUiState> = combine(
        authManager.user,
        _loading,
        _error,
        _sessions
    ) { user, loading, error, sessions ->
        ShooterHomeUiState(
            username = user?.username,
            role = user?.role,
            deviceId = pairedInfo?.deviceId,
            workstation = workstationAddress()?.let { "${it.host}:${it.port}" },
            loadingSessions = loading,
            sessionsError = error,
            activeSessions = sessions
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, ShooterHomeUiState())

    /** Paired endpoint wins; otherwise the explicit manual configuration. */
    private fun workstationAddress(): WorkstationAddress? {
        pairedInfo?.let { return WorkstationAddress(it.host, it.port) }
        return configStore?.load()
    }
}

/**
 * Shooter home content. Other roles keep their Stage 7 generic home; the
 * shooter gets session-centric navigation. Role checks are UX only.
 */
@Composable
fun ShooterHomeContent(
    dataSource: SessionDataSource,
    authManager: org.pilss.mobile.domain.auth.AuthManager,
    pairingStore: PairingStore,
    configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null,
    onOpenLive: (String?) -> Unit,
    onOpenHistory: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: ShooterHomeViewModel = viewModel(
        factory = viewModelFactory {
            initializer { ShooterHomeViewModel(dataSource, pairingStore, authManager, configStore) }
        }
    )
    val state by viewModel.uiState.collectAsState()

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        PilssSectionHeader(text = "Session")
        when {
            state.loadingSessions -> PilssLoadingIndicator(label = "Checking for active sessions…")
            state.sessionsError -> PilssCard {
                PilssStatusRow(label = "WORKSTATION", status = PilssStatus.OFFLINE)
                Spacer(modifier = Modifier.height(PilssSpacing.xs))
                Text(
                    text = "Could not load sessions from the workstation.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                PilssSecondaryButton(text = "RETRY", onClick = viewModel::refresh, modifier = Modifier.fillMaxWidth())
            }
            state.activeSessions.isEmpty() -> PilssCard {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
                ) {
                    Text(
                        text = "NO ACTIVE SESSION",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = "Waiting for the workstation to start a session.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            else -> {
                val session = state.activeSessions.first()
                PilssCard {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
                    ) {
                        Text(
                            text = "ACTIVE SESSION",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = session.name,
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = "Unit ${session.unitNumber ?: "—"} · ${session.status.uppercase()}",
                            style = PilssTextStyles.MetricSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
            }
        }

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        val liveTarget = state.activeSessions.firstOrNull()?.id
        PilssPrimaryButtonWide(
            text = if (liveTarget != null) "LIVE SESSION" else "VIEW LIVE SESSIONS",
            onClick = { onOpenLive(liveTarget) }
        )

        PilssSectionHeader(text = "History")
        PilssSecondaryButton(
            text = "SESSION HISTORY & STATISTICS",
            onClick = { onOpenHistory() },
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        PilssCard {
            PilssStatusRow(
                label = "CONNECTION",
                status = if (state.workstation != null) PilssStatus.ONLINE else PilssStatus.OFFLINE
            )
        }
    }
}

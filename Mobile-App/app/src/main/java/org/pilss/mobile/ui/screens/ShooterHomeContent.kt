package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.unit.dp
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
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisStatusPill
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.tarisToneColor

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
 * Shooter home (Stage 13D RN parity): hero, Session overview,
 * OPEN LIVE SESSION, History entry, CONNECTION status pill.
 * Scroll container: padding 20, bottom 32, max width 600.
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
    val scheme = MaterialTheme.colorScheme

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        AnimatedVisibility(
            visible = true,
            enter = fadeIn(tween(PilssMotion.NORMAL, easing = PilssMotion.EasingStandard)) +
                slideInVertically(
                    animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized),
                    initialOffsetY = { it / 4 }
                )
        ) {
            HomeHero(
                roleLine = "Shooter access",
                statusLabel = if (state.workstation != null) "LAN online" else "offline",
                statusOnline = state.workstation != null
            )
        }
        TarisSection(title = "Session")
        SessionOverviewItem(
            loading = state.loadingSessions,
            error = state.sessionsError,
            session = state.activeSessions.firstOrNull(),
            onRetry = viewModel::refresh
        )
        Spacer(modifier = Modifier.height(12.dp))
        TarisKitButton(
            text = "OPEN LIVE SESSION",
            onClick = { onOpenLive(state.activeSessions.firstOrNull()?.id) },
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.GpsFixed,
            block = true
        )
        TarisSection(title = "History")
        TarisKitButton(
            text = "SESSION HISTORY & STATISTICS",
            onClick = onOpenHistory,
            size = TarisButtonSize.MD,
            variant = TarisButtonVariant.OUTLINE,
            icon = Icons.Rounded.History,
            block = true
        )
        Spacer(modifier = Modifier.height(12.dp))
        TarisStatusPill(
            label = "CONNECTION",
            statusText = if (state.workstation != null) "online" else "offline",
            dotColor = if (state.workstation != null) {
                tarisToneColor(TarisTone.ONLINE)
            } else {
                tarisToneColor(TarisTone.OFFLINE)
            },
            modifier = Modifier.fillMaxWidth()
        )
    }
}

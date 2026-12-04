package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssConnectionBadge
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.components.PilssStatusRow
import org.pilss.mobile.ui.screens.shell.ShellTab
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * HOME tab (Stage 7): role-specific home shells. Minimal identity +
 * status + entry points; role feature depth arrives in Stages 8/9.
 */
data class HomeUiState(
    val username: String? = null,
    val role: UserRole? = null,
    val deviceId: String? = null,
    val workstation: String? = null,
    val connectionState: ConnectionState = ConnectionState.DISCONNECTED,
    val selectedTab: ShellTab = ShellTab.HOME
)

class ShellHomeViewModel(
    private val authManager: AuthManager,
    pairingStore: PairingStore
) : ViewModel() {

    private val pairedInfo = pairingStore.loadPaired()
    private val _selectedTab = MutableStateFlow(ShellTab.HOME)

    fun selectTab(tab: ShellTab) {
        _selectedTab.value = tab
    }

    val selectedTab: StateFlow<ShellTab> = _selectedTab.asStateFlow()

    val uiState: StateFlow<HomeUiState> = combine(
        authManager.state,
        authManager.user
    ) { _, user ->
        HomeUiState(
            username = user?.username,
            role = user?.role,
            deviceId = pairedInfo?.deviceId,
            workstation = pairedInfo?.let { "${it.host}:${it.port}" }
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, HomeUiState())

}

@Composable
fun HomeContent(
    state: HomeUiState,
    onOpenLive: () -> Unit,
    onOpenDevices: () -> Unit,
    onOpenProfile: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        AnimatedVisibilityHost {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "GREYHOUNDS",
                    style = MaterialTheme.typography.displaySmall,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = "Authenticated · ${state.username ?: "—"}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssSectionHeader(text = "Role")
        PilssCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = state.role?.raw?.uppercase() ?: "RESTRICTED (UNKNOWN ROLE)",
                        style = PilssTextStyles.MetricMedium,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = "Backend-authoritative role",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                PilssConnectionBadge(
                    text = when (state.role) {
                        UserRole.DEVELOPER -> "Developer access"
                        UserRole.TECHNICIAN -> "Technician access"
                        UserRole.INSTRUCTOR -> "Instructor access"
                        UserRole.SHOOTER -> "Shooter access"
                        null -> "Restricted"
                    },
                    status = if (state.role == null) PilssStatus.PENDING else PilssStatus.ONLINE
                )
            }
        }

        PilssSectionHeader(text = "Workstation")
        PilssCard {
            PilssStatusRow(label = "LAN CONNECTION", status = PilssStatus.PENDING)
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            Text(
                text = state.workstation ?: "Not paired",
                style = PilssTextStyles.MetricSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        PilssSectionHeader(text = "Quick actions")
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
        ) {
            PilssPrimaryButtonWide(text = "OPEN LIVE SESSION", onClick = onOpenLive)
            if (state.role == UserRole.DEVELOPER) {
                PilssSecondaryButton(
                    text = "MOBILE DEVICES",
                    onClick = onOpenDevices,
                    modifier = Modifier.fillMaxWidth()
                )
            }
            PilssSecondaryButton(
                text = "VIEW PROFILE",
                onClick = onOpenProfile,
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        Text(
            text = "TARGET ALIGNMENT, REGISTRATION & IMPACT SCORING",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}


@Composable
private fun AnimatedVisibilityHost(content: @Composable () -> Unit) {
    androidx.compose.animation.AnimatedVisibility(
        visible = true,
        enter = PilssMotion.contentFadeIn()
    ) {
        content()
    }
}

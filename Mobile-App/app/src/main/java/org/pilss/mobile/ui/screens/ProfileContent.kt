package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/** Profile state: authoritative values only (no secrets, no internal ids). */
data class ProfileUiState(
    val username: String? = null,
    val role: UserRole? = null,
    val deviceId: String? = null,
    val workstation: String? = null,
    val authState: AuthState = AuthState.LOGGED_OUT
)

/**
 * The profile badge describes the AUTHENTICATION session only. It is not a
 * live shooting session and says nothing about camera/telemetry reachability.
 */
internal fun profileSessionStatus(
    authState: AuthState,
    hasUser: Boolean
): PilssStatus = when {
    authState == AuthState.AUTHENTICATED && hasUser -> PilssStatus.ONLINE
    authState == AuthState.AUTHENTICATING -> PilssStatus.CONNECTING
    else -> PilssStatus.PENDING
}

class ProfileViewModel(
    authManager: AuthManager,
    pairingStore: PairingStore
) : ViewModel() {

    private val pairedInfo = pairingStore.loadPaired()

    val uiState: StateFlow<ProfileUiState> = combine(
        authManager.state,
        authManager.user
    ) { authState, user ->
        ProfileUiState(
            username = user?.username,
            role = user?.role,
            deviceId = pairedInfo?.deviceId,
            workstation = pairedInfo?.let { "${it.host}:${it.port}" },
            authState = authState
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, ProfileUiState())
}

/**
 * PROFILE tab (Stage 7): authoritative data only — username and role come
 * from /auth/me (server), never from local storage. Refresh re-validates
 * the profile server-side (a role change reflects immediately); logout
 * keeps the device paired (Stage 4 semantics).
 */
@Composable
fun ProfileContent(
    onRefresh: () -> Unit,
    onLogout: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: ProfileViewModel = viewModel(
        factory = viewModelFactory {
            initializer { ProfileViewModel(app.container.authManager, app.container.pairingStore) }
        }
    )
    val state by viewModel.uiState.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
    ) {
        PilssCard {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = state.username?.uppercase() ?: "…",
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(modifier = Modifier.height(PilssSpacing.xs))
                Text(
                    text = state.role?.raw?.uppercase() ?: "RESTRICTED (UNKNOWN ROLE)",
                    style = PilssTextStyles.MetricMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        PilssCard {
            InfoLine(label = "USER", value = state.username ?: "—")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "ROLE", value = state.role?.raw ?: "unknown")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "DEVICE", value = state.deviceId?.take(8) ?: "—")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "WORKSTATION", value = state.workstation ?: "—")
            Spacer(modifier = Modifier.height(PilssSpacing.md))
            PilssStatusIndicator(
                label = "AUTH SESSION",
                status = profileSessionStatus(state.authState, state.username != null)
            )
            Text(
                text = "Authentication only. Live shooting session status is " +
                    "shown on the Live tab.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        PilssPrimaryButtonWide(text = "REFRESH PROFILE", onClick = onRefresh)
        PilssSecondaryButton(text = "LOGOUT", onClick = onLogout, modifier = Modifier.fillMaxWidth())

        Text(
            text = "Profile data comes from the workstation (/auth/me) — " +
                "never from local storage. Logout keeps this device paired.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun InfoLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = PilssTextStyles.MetricSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

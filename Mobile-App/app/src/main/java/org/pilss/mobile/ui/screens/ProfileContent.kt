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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.pilss.mobile.ui.kit.TarisAvatar
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisKeyRow
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisStatusPill
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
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
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.color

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
 * PROFILE tab (Stage 13E RN parity): gradient avatar identity card,
 * Details key rows, AUTH SESSION pill, refresh/logout actions.
 * Authoritative data only ? username/role come from /auth/me.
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
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var busyRefresh by remember { mutableStateOf(false) }
    var busyLogout by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    val status = profileSessionStatus(state.authState, state.username != null)
    val authTone = when (status) {
        PilssStatus.ONLINE -> TarisTone.ONLINE
        PilssStatus.CONNECTING -> TarisTone.CONNECTING
        else -> TarisTone.MUTED
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 600.dp)
        ) {
            TarisCard(paddingDp = 20f) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    TarisAvatar(
                        text = (state.username ?: "??").take(2),
                        sizeDp = 56f
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = state.username?.uppercase() ?: "\u2026",
                            style = TarisType.h3,
                            color = scheme.onSurface,
                            maxLines = 1
                        )
                        Text(
                            text = (state.role?.raw ?: "RESTRICTED (UNKNOWN ROLE)").uppercase(),
                            style = TarisType.subtitle,
                            color = scheme.onSurfaceVariant,
                            maxLines = 1
                        )
                    }
                    TarisBadge(
                        text = if (status == PilssStatus.ONLINE) "auth ok" else "pending",
                        tone = authTone,
                        pulsing = status == PilssStatus.ONLINE
                    )
                }
            }

            TarisSection(title = "Details")
            TarisCard(paddingDp = 16f) {
                TarisKeyRow(
                    label = "User",
                    value = state.username ?: "\u2014",
                    valueStyle = TarisType.bodySm
                )
                TarisKeyRow(
                    label = "Role",
                    value = state.role?.raw ?: "\u2014",
                    valueStyle = TarisType.bodySm
                )
                TarisKeyRow(label = "Device", value = state.deviceId?.take(8) ?: "\u2014")
                TarisKeyRow(label = "Workstation", value = state.workstation ?: "\u2014")
            }

            Box(modifier = Modifier.padding(top = 8.dp)) {
                TarisStatusPill(
                    label = "AUTH SESSION",
                    statusText = status.name.lowercase(),
                    dotColor = status.color()
                )
            }
            Text(
                text = "Authentication only. Live shooting session status is shown on the Live tab.",
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp)
            )

            Column(
                modifier = Modifier.padding(top = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                TarisKitButton(
                    text = "REFRESH PROFILE",
                    onClick = {
                        busyRefresh = true
                        onRefresh()
                        scope.launch {
                            kotlinx.coroutines.delay(600)
                            busyRefresh = false
                        }
                    },
                    size = TarisButtonSize.MD,
                    variant = TarisButtonVariant.SOLID,
                    icon = Icons.Rounded.Refresh,
                    loading = busyRefresh,
                    block = true
                )
                TarisKitButton(
                    text = "LOGOUT",
                    onClick = {
                        busyLogout = true
                        onLogout()
                        scope.launch {
                            kotlinx.coroutines.delay(600)
                            busyLogout = false
                        }
                    },
                    variant = TarisButtonVariant.OUTLINE,
                    size = TarisButtonSize.MD,
                    icon = Icons.AutoMirrored.Rounded.Logout,
                    loading = busyLogout,
                    block = true
                )
            }

            Text(
                text = "Profile data comes from the workstation (/auth/me) \u2014 never from local storage. Logout keeps this device paired.",
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .padding(top = 16.dp)
            )
        }
    }
}

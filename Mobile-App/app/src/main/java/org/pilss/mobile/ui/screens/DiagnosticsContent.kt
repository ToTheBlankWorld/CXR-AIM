package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.repository.SessionRepository
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.theme.PilssSpacing

// ---------------------------------------------------------------------------
// Shared state: workstation diagnostics (technician). Every value comes
// from a real backend endpoint or is honestly UNAVAILABLE.
// ---------------------------------------------------------------------------

data class CameraStatus(
    val online: Boolean? = null, // null = status unavailable
    val width: Int? = null,
    val height: Int? = null
)

data class DiagnosticsUiState(
    val loading: Boolean = false,
    val serverReachable: Boolean? = null, // null = unknown (request failed)
    val serverVersion: String? = null,
    val protocolVersion: Int? = null,
    val camera: CameraStatus = CameraStatus(),
    val aiVerifierEnabled: Boolean? = null, // null = unavailable
    val realtimeState: String? = null
)

/**
 * TECHNICIAN diagnostics (Stage 9): monitoring only. Consumes real
 * endpoints — mobile/health (server identity), camera/ping (camera state),
 * config/ai-verifier (configuration state) — and never infers health from
 * connectivity alone. No CV runs on Android; no diagnostics are invented.
 */
class DiagnosticsViewModel(
    private val repository: SessionRepository,
    private val diagnostics: org.pilss.mobile.domain.technician.DiagnosticsDataSource,
    private val pairingStore: PairingStore,
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) : ViewModel() {

    private val _loading = MutableStateFlow(false)
    private val _serverReachable = MutableStateFlow<Boolean?>(null)
    private val _serverVersion = MutableStateFlow<String?>(null)
    private val _protocolVersion = MutableStateFlow<Int?>(null)
    private val _camera = MutableStateFlow(CameraStatus())
    private val _aiVerifier = MutableStateFlow<Boolean?>(null)

    val uiState: StateFlow<DiagnosticsUiState> = combine(
        _loading, _serverReachable, _serverVersion, _protocolVersion,
        combine(_camera, _aiVerifier) { cam, ai -> cam to ai }
    ) { loading, reachable, version, protocol, (camera, ai) ->
        DiagnosticsUiState(
            loading = loading,
            serverReachable = reachable,
            serverVersion = version,
            protocolVersion = protocol,
            camera = camera,
            aiVerifierEnabled = ai
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, DiagnosticsUiState())

    fun refresh() {
        val address = workstationAddress() ?: return
        _loading.value = true
        viewModelScope.launch {
            when (val health = repository.health(address)) {
                is PilssResult.Success -> {
                    _serverReachable.value = true
                    _serverVersion.value = health.data.version
                    _protocolVersion.value = health.data.protocolVersion
                }
                is PilssResult.Failure -> {
                    _serverReachable.value = null // unreachable = unknown, not fake-offline
                }
                PilssResult.Loading -> Unit
            }

            when (val ping = diagnostics.cameraPing(address)) {
                is PilssResult.Success -> _camera.value = CameraStatus(
                    online = ping.data.online,
                    width = ping.data.width,
                    height = ping.data.height
                )
                is PilssResult.Failure -> _camera.value = CameraStatus(online = null)
                PilssResult.Loading -> Unit
            }

            when (val ai = diagnostics.aiVerifier(address)) {
                is PilssResult.Success -> _aiVerifier.value = ai.data.enabled
                is PilssResult.Failure -> _aiVerifier.value = null
                PilssResult.Loading -> Unit
            }
            _loading.value = false
        }
    }

    /** Paired endpoint wins; otherwise the explicit manual configuration. */
    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { return WorkstationAddress(it.host, it.port) }
        return configStore?.load()
    }

    init {
        refresh()
    }
}

/** TECHNICIAN tab content (diagnostics + monitoring entry points). */
@Composable
fun DiagnosticsContent(
    repository: SessionRepository
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: DiagnosticsViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                DiagnosticsViewModel(
                    repository,
                    app.container.diagnosticsDataSource,
                    app.container.pairingStore,
                    app.container.configStore
                )
            }
        }
    )
    val state by viewModel.uiState.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
    ) {
        PilssSectionHeader(text = "Workstation")
        PilssCard {
            if (state.serverReachable == true) {
                PilssStatusIndicator(label = "TARIS SERVER", status = PilssStatus.ONLINE)
                Spacer(modifier = Modifier.height(PilssSpacing.xs))
                Text(
                    text = "Version ${state.serverVersion ?: "—"} · Protocol v${state.protocolVersion ?: "?"}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                PilssStatusIndicator(label = "TARIS SERVER", status = PilssStatus.OFFLINE)
                Text(
                    text = if (state.serverReachable == null && !state.loading) {
                        "Status unavailable — workstation did not respond."
                    } else "",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssSectionHeader(text = "Camera")
        PilssCard {
            when {
                state.loading -> PilssLoadingIndicator()
                state.camera.online == null -> Text(
                    text = "CAMERA STATUS UNAVAILABLE",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                state.camera.online == true -> {
                    PilssStatusIndicator(label = "CAMERA", status = PilssStatus.ONLINE)
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    Text(
                        text = "${state.camera.width ?: "?"} × ${state.camera.height ?: "?"} px (reported by workstation)",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                else -> {
                    PilssStatusIndicator(label = "CAMERA", status = PilssStatus.OFFLINE)
                    Text(
                        text = "Camera is not running on the workstation.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        PilssSectionHeader(text = "Configuration")
        PilssCard {
            if (state.aiVerifierEnabled == null) {
                Text(
                    text = "AI VERIFIER STATUS UNAVAILABLE",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
            } else {
                PilssStatusIndicator(
                    label = "AI VERIFIER",
                    status = if (state.aiVerifierEnabled == true) PilssStatus.ONLINE else PilssStatus.OFFLINE
                )
            }
        }

        PilssSecondaryButton(text = "REFRESH DIAGNOSTICS", onClick = viewModel::refresh, modifier = Modifier.fillMaxWidth())

        Text(
            text = "Monitoring only — the workstation owns all camera and CV processing.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

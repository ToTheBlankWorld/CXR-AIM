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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.PhotoCamera
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material.icons.rounded.VideocamOff
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisKeyRow
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisStatusPill
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisToneColor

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

/** TECHNICIAN tab content (diagnostics, Stage 13E RN parity). */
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
    val scheme = MaterialTheme.colorScheme
    val reachable = state.serverReachable == true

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
            TarisSection(title = "Workstation")
            TarisListItem(
                icon = Icons.Rounded.Dns,
                tone = if (reachable) TarisTone.ONLINE else TarisTone.OFFLINE,
                title = if (reachable) "TARIS SERVER" else "TARIS SERVER offline",
                subtitle = if (reachable) null else "Status unavailable \u2014 workstation did not respond.",
                trailing = {
                    TarisStatusPill(
                        label = "",
                        statusText = if (reachable) "online" else "offline",
                        dotColor = tarisToneColor(
                            if (reachable) TarisTone.ONLINE else TarisTone.OFFLINE
                        )
                    )
                }
            )
            Spacer(modifier = Modifier.height(12.dp))
            TarisCard(paddingDp = 16f) {
                TarisKeyRow(label = "Version", value = state.serverVersion ?: "\u2014")
                TarisKeyRow(
                    label = "Protocol",
                    value = state.protocolVersion?.let { "v$it" } ?: "v\u2014"
                )
            }

            TarisSection(title = "Camera")
            when {
                state.loading -> TarisListItem(
                    icon = Icons.Rounded.Schedule,
                    tone = TarisTone.MUTED,
                    title = "Checking camera\u2026"
                )
                state.camera.online == null -> TarisListItem(
                    icon = Icons.Rounded.VideocamOff,
                    tone = TarisTone.MUTED,
                    title = "CAMERA STATUS UNAVAILABLE"
                )
                state.camera.online == true -> TarisListItem(
                    icon = Icons.Rounded.PhotoCamera,
                    tone = TarisTone.ONLINE,
                    title = "CAMERA online",
                    subtitle = "${state.camera.width ?: "?"} \u00d7 ${state.camera.height ?: "?"} px (reported by workstation)"
                )
                else -> TarisListItem(
                    icon = Icons.Rounded.VideocamOff,
                    tone = TarisTone.OFFLINE,
                    title = "CAMERA offline",
                    subtitle = "Camera is not running on the workstation."
                )
            }

            TarisSection(title = "Configuration")
            TarisListItem(
                icon = Icons.Rounded.SmartToy,
                tone = when (state.aiVerifierEnabled) {
                    true -> TarisTone.ONLINE
                    false -> TarisTone.STALE
                    null -> TarisTone.MUTED
                },
                title = "AI VERIFIER",
                subtitle = when (state.aiVerifierEnabled) {
                    true -> "Enabled on the workstation."
                    false -> "Disabled on the workstation."
                    null -> "Status unavailable."
                }
            )

            Spacer(modifier = Modifier.height(24.dp))
            TarisKitButton(
                text = "REFRESH DIAGNOSTICS",
                onClick = viewModel::refresh,
                variant = TarisButtonVariant.OUTLINE,
                size = TarisButtonSize.MD,
                icon = Icons.Rounded.Refresh,
                loading = state.loading,
                block = true
            )
            Text(
                text = "Monitoring only \u2014 the workstation owns all camera and CV processing.",
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 12.dp)
            )
        }
    }
}

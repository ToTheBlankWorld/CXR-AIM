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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import org.pilss.mobile.data.dto.MobileDeviceDto
import org.pilss.mobile.data.dto.MobileDeviceListDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.domain.developer.DevicesDataSource
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssConnectionBadge
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButton
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.theme.PilssSpacing

data class DevicesUiState(
    val loading: Boolean = false,
    val errorMessage: String? = null,
    val devices: List<MobileDeviceDto> = emptyList(),
    val staleAfterMinutes: Int = 2,
    /** Developer-home summary derived from the last successful load; null until then. */
    val summary: DeviceSummary? = null
)

/**
 * User-safe load-failure messages for the developer registry screens
 * (never raw backend errors). [resource] is the lowercase thing being
 * loaded, e.g. "mobile device registry" or "audit log".
 */
internal fun registryLoadErrorMessage(
    kind: org.pilss.mobile.core.common.PilssErrorKind,
    resource: String
): String = when (kind) {
    org.pilss.mobile.core.common.PilssErrorKind.UNAUTHORIZED ->
        "Your session has expired. Please sign in again."
    org.pilss.mobile.core.common.PilssErrorKind.FORBIDDEN ->
        "You do not have permission to view the $resource."
    org.pilss.mobile.core.common.PilssErrorKind.INVALID_SERVER ->
        "The $resource is unavailable on this workstation."
    org.pilss.mobile.core.common.PilssErrorKind.NETWORK_UNREACHABLE,
    org.pilss.mobile.core.common.PilssErrorKind.CONNECTION_TIMEOUT ->
        "Unable to reach TARIS workstation."
    else -> "Unable to load the $resource right now."
}

/**
 * Derives the developer-home summary from a registry response. [DeviceSummary.activeCount]
 * counts the backend's own active device status ("active"; the device model's
 * statuses are active|revoked) and is only reported when the loaded page covers
 * the whole registry — a truncated page yields null ("—") instead of an
 * undercount. Never fabricates values, never infers status from absent fields. Pure.
 */
internal fun deviceSummaryFrom(data: MobileDeviceListDto): DeviceSummary = DeviceSummary(
    activeCount = if (data.devices.size == data.total) {
        data.devices.count { it.status == "active" }
    } else {
        null
    },
    total = data.total
)

/**
 * DEVICES tab (developer role, Stage 7 shell entry point over the existing
 * Stage 5 registry APIs). Minimal: list, connection status, revoke with
 * confirmation. Backend authorization remains the security boundary —
 * this screen is only reachable through the developer capability.
 */
class DevicesViewModel(
    private val dataSource: DevicesDataSource,
    private val pairingStore: PairingStore,
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) : ViewModel() {

    private val _loading = MutableStateFlow(false)
    private val _errorMessage = MutableStateFlow<String?>(null)
    private val _devices = MutableStateFlow<List<MobileDeviceDto>>(emptyList())
    private val _staleAfterMinutes = MutableStateFlow(2)
    private val _notice = MutableStateFlow<String?>(null)
    private val _summary = MutableStateFlow<DeviceSummary?>(null)

    val uiState: StateFlow<DevicesUiState> = combine(
        _loading, _errorMessage, _devices, _staleAfterMinutes, _summary
    ) { loading, errorMessage, devices, staleAfter, summary ->
        DevicesUiState(
            loading = loading,
            errorMessage = errorMessage,
            devices = devices,
            staleAfterMinutes = staleAfter,
            summary = summary
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, DevicesUiState())

    val notice: StateFlow<String?> = _notice.asStateFlow()

    fun load() {
        val address = workstationAddress() ?: return
        _loading.value = true
        _errorMessage.value = null
        viewModelScope.launch {
            val result = dataSource.devices(address)
            _loading.value = false
            when (result) {
                is PilssResult.Success -> {
                    _devices.value = result.data.devices
                    _staleAfterMinutes.value = result.data.staleAfterMinutes
                    _summary.value = deviceSummaryFrom(result.data)
                }
                is PilssResult.Failure -> {
                    _errorMessage.value =
                        registryLoadErrorMessage(result.error.kind, "mobile device registry")
                    // A failed load must not leave the PREVIOUS success's rows
                    // visible as if current (the VM is shell-scoped and shared
                    // between the developer home summary and the registry tab).
                    _devices.value = emptyList()
                    _summary.value = null
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun revoke(deviceId: String) {
        val address = workstationAddress() ?: return
        viewModelScope.launch {
            val result = dataSource.revoke(address, deviceId)
            _notice.value = when (result) {
                is PilssResult.Success -> "DEVICE REVOKED — its sessions were terminated"
                else -> "Revocation failed"
            }
            load()
        }
    }

    fun dismissNotice() {
        _notice.value = null
    }

    /** Paired endpoint wins; otherwise the explicit manual configuration. */
    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { return WorkstationAddress(it.host, it.port) }
        return configStore?.load()
    }
}

/** User-visible last-seen stamp ("2026-10-05 18:14") or null when never seen. Pure. */
internal fun formatLastSeen(lastSeenAt: String?): String? {
    if (lastSeenAt.isNullOrBlank()) return null
    val normalized = lastSeenAt.replace(" ", "T").take(16).replace("T", " ")
    return normalized.ifBlank { null }
}

private fun MobileDeviceDto.connection(staleAfterMinutes: Int): String = when {
    status == "revoked" -> "revoked"
    status == "inactive" -> "inactive"
    lastSeenAt == null -> "offline"
    else -> {
        val seen = runCatching {
            val normalized = lastSeenAt!!.replace(" ", "T")
            java.time.Instant.parse(normalized + if (normalized.endsWith("Z")) "" else "Z")
        }.getOrNull()
        if (seen != null && System.currentTimeMillis() - seen.toEpochMilli() <= staleAfterMinutes * 60_000L) {
            "online"
        } else {
            "stale"
        }
    }
}

/** DEVICES tab content (developer). Rendered inside the authenticated shell. */
@Composable
fun DevicesContent() {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: DevicesViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                DevicesViewModel(
                    app.container.devicesDataSource,
                    app.container.pairingStore,
                    app.container.configStore
                )
            }
        }
    )
    val state by viewModel.uiState.collectAsState()
    val notice by viewModel.notice.collectAsState()
    var revokeTarget by remember { mutableStateOf<MobileDeviceDto?>(null) }

    androidx.compose.runtime.LaunchedEffect(Unit) { viewModel.load() }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
    ) {
        notice?.let {
            PilssCard {
                Text(
                    text = it,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
        }

        when {
            state.loading -> PilssLoadingIndicator(label = "Loading devices…")
            state.errorMessage != null -> PilssCard {
                Text(
                    text = state.errorMessage!!,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
                PilssSecondaryButton(text = "RETRY", onClick = { viewModel.load() })
            }
            else -> {
                state.devices.forEach { device ->
                    val conn = device.connection(state.staleAfterMinutes)
                    PilssCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = device.displayName ?: device.deviceId.take(8),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = "${device.platform.uppercase()} · ${device.appVersion ?: "?"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            PilssConnectionBadge(
                                text = conn,
                                status = when (conn) {
                                    "online" -> PilssStatus.ONLINE
                                    "revoked", "inactive" -> PilssStatus.OFFLINE
                                    "stale" -> PilssStatus.WARNING
                                    else -> PilssStatus.PENDING
                                }
                            )
                        }
                        val lastUser = device.lastUsername?.let { user ->
                            device.lastRole?.let { role -> "$user · $role" } ?: user
                        }
                        if (lastUser != null) {
                            Text(
                                text = "Last user: $lastUser",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        formatLastSeen(device.lastSeenAt)?.let { seen ->
                            Text(
                                text = "Last seen: $seen",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        if (device.status == "active") {
                            Spacer(modifier = Modifier.height(PilssSpacing.sm))
                            org.pilss.mobile.ui.components.PilssSecondaryButton(
                                text = "REVOKE",
                                onClick = { revokeTarget = device },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
                if (state.devices.isEmpty()) {
                    PilssCard {
                        Text(
                            text = "No mobile devices registered.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }

        revokeTarget?.let { target ->
            PilssCard {
                Text(
                    text = "Revoke device ${target.displayName ?: target.deviceId.take(8)}?",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "This immediately terminates all sessions for this device.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(PilssSpacing.md)
                ) {
                    PilssSecondaryButton(
                        text = "CANCEL",
                        onClick = { revokeTarget = null },
                        modifier = Modifier.weight(1f)
                    )
                    PilssPrimaryButton(
                        text = "REVOKE",
                        onClick = {
                            viewModel.revoke(target.deviceId)
                            revokeTarget = null
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }
    }
}

package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Smartphone
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisConfirmSheet
import org.pilss.mobile.ui.kit.TarisEmptyState
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisStatusPill
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.tarisToneColor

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

/**
 * RN deviceBadgeLabel parity (Stage 13E): revoked/inactive pass
 * through; active devices are online unless a parseable last-seen
 * stamp is older than the stale window (missing/unparseable stamps
 * stay online); anything else is offline. Pure (nowMs injected).
 */
internal fun deviceBadgeLabel(device: MobileDeviceDto, staleAfterMinutes: Int, nowMs: Long): String = when {
    device.status == "revoked" -> "revoked"
    device.status == "inactive" -> "inactive"
    device.status == "active" -> {
        val seen = parseLastSeen(device.lastSeenAt)
        if (seen != null && nowMs - seen > staleAfterMinutes * 60_000L) "stale" else "online"
    }
    else -> "offline"
}

private fun parseLastSeen(lastSeenAt: String?): Long? {
    if (lastSeenAt.isNullOrBlank()) return null
    val normalized = lastSeenAt.replace(" ", "T")
    return runCatching {
        java.time.Instant.parse(normalized + if (normalized.endsWith("Z")) "" else "Z").toEpochMilli()
    }.getOrNull()
}

private fun MobileDeviceDto.connection(
    staleAfterMinutes: Int,
    nowMs: Long = System.currentTimeMillis()
): String = deviceBadgeLabel(this, staleAfterMinutes, nowMs)

/** RN badge tone mapping: online/stale pass through, revoked/offline
 *  read offline, inactive reads pending (muted). */
internal fun deviceBadgeTone(label: String): org.pilss.mobile.ui.kit.TarisTone = when (label) {
    "online" -> org.pilss.mobile.ui.kit.TarisTone.ONLINE
    "stale" -> org.pilss.mobile.ui.kit.TarisTone.STALE
    "revoked", "offline" -> org.pilss.mobile.ui.kit.TarisTone.OFFLINE
    else -> org.pilss.mobile.ui.kit.TarisTone.MUTED
}

/** DEVICES tab content (developer, Stage 13E RN parity). */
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
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 600.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            notice?.let { text ->
                val ok = text.contains("REVOKED")
                TarisListItem(
                    icon = if (ok) Icons.Rounded.VerifiedUser else Icons.Rounded.WarningAmber,
                    tone = if (ok) TarisTone.ONLINE else TarisTone.OFFLINE,
                    title = if (ok) "DEVICE REVOKED" else "Revocation failed",
                    subtitle = if (ok) {
                        "Its sessions were terminated."
                    } else {
                        "The workstation rejected the revocation."
                    },
                    onClick = viewModel::dismissNotice
                )
            }

            when {
                state.loading && state.devices.isEmpty() -> TarisListItem(
                    icon = Icons.Rounded.Schedule,
                    tone = TarisTone.MUTED,
                    title = "Loading devices\u2026"
                )
                state.errorMessage != null && state.devices.isEmpty() -> TarisListItem(
                    icon = Icons.Rounded.Storage,
                    tone = TarisTone.OFFLINE,
                    title = "Registry unavailable",
                    subtitle = state.errorMessage,
                    trailing = {
                        TarisKitChipButton(
                            text = "RETRY",
                            onClick = viewModel::load,
                            variant = TarisButtonVariant.SOFT
                        )
                    }
                )
                state.devices.isEmpty() && !state.loading -> TarisEmptyState(
                    icon = Icons.Rounded.Devices,
                    title = "No mobile devices registered."
                )
                else -> state.devices.forEach { device ->
                    val badge = device.connection(state.staleAfterMinutes)
                    val tone = deviceBadgeTone(badge)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TarisListItem(
                            icon = if (device.status == "revoked") {
                                Icons.Rounded.WarningAmber
                            } else {
                                Icons.Rounded.Smartphone
                            },
                            tone = tone,
                            title = device.displayName ?: device.deviceId.take(8),
                            subtitle = deviceSubtitleLines(device).joinToString("\n"),
                            trailing = {
                                TarisStatusPill(
                                    label = "",
                                    statusText = badge,
                                    dotColor = tarisToneColor(tone)
                                )
                            }
                        )
                        if (device.status == "active") {
                            TarisKitButton(
                                text = "REVOKE",
                                onClick = { revokeTarget = device },
                                variant = TarisButtonVariant.OUTLINE,
                                size = TarisButtonSize.MD,
                                icon = Icons.Rounded.WarningAmber,
                                block = false
                            )
                        }
                    }
                }
            }
        }
    }

    revokeTarget?.let { target ->
        TarisConfirmSheet(
            show = true,
            onDismiss = { revokeTarget = null },
            title = "Revoke device ${target.deviceId.take(8)}?",
            message = "This immediately terminates all sessions for this device.",
            confirmLabel = "REVOKE",
            onConfirm = {
                viewModel.revoke(target.deviceId)
                revokeTarget = null
            },
            icon = Icons.Rounded.WarningAmber,
            danger = true
        )
    }
}

/** RN subtitle lines: platform/version, last user+role, last seen. */
private fun deviceSubtitleLines(device: MobileDeviceDto): List<String> = listOfNotNull(
    "${device.platform.uppercase()} \u00b7 ${device.appVersion ?: "?"}",
    device.lastUsername?.let { user -> "Last user: $user \u00b7 ${device.lastRole ?: "?"}" },
    formatLastSeen(device.lastSeenAt)?.let { seen -> "Last seen: $seen" }
)

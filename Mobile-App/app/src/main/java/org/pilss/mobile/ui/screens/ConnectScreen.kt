package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.rounded.Dialpad
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.components.LocalNetworkAccessGate
import org.pilss.mobile.ui.components.LocalNetworkDeniedNotice
import org.pilss.mobile.ui.components.rememberLocalNetworkAccessGate
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisEntryHeader
import org.pilss.mobile.ui.kit.TarisKeyRow
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitInput
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.theme.PilssTheme

/**
 * CONNECT TO TARIS (Stage 13C RN parity layout; Stage 3 logic
 * unchanged). QR scan is primary; manual server entry is the
 * fallback; a paired workstation shows its ListItem status, key
 * rows and retry/unpair actions. All LAN actions still cross the
 * Android 17 local-network gate exactly as before.
 */
@Composable
fun ConnectScreen(
    onBack: () -> Unit,
    onScanQr: () -> Unit,
    onContinueToLogin: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: ConnectViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                ConnectViewModel(
                    app.container.connectionManager,
                    app.container.pairingManager,
                    app.container.configStore,
                    app.container.authManager
                )
            }
        }
    )
    val state by viewModel.uiState.collectAsState()
    val gate = rememberLocalNetworkAccessGate()

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TarisEntryHeader(
                title = "Connect to TARIS",
                subtitle = "Workstation pairing",
                onBack = onBack
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .windowInsetsPadding(WindowInsets.navigationBars),
            contentAlignment = Alignment.TopCenter
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = 600.dp)
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                val paired = state.paired
                if (paired == null) {
                    NotPairedContent(
                        state = state,
                        viewModel = viewModel,
                        gate = gate,
                        onScanQr = onScanQr,
                        onContinueToLogin = onContinueToLogin
                    )
                } else {
                    PairedContent(state = state, viewModel = viewModel, gate = gate)
                }

                Spacer(modifier = Modifier.height(24.dp))
                TarisKitButton(
                    text = "CONTINUE TO LOGIN",
                    onClick = onContinueToLogin,
                    variant = TarisButtonVariant.OUTLINE,
                    size = TarisButtonSize.MD,
                    block = true
                )
            }
        }
    }
}

@Composable
private fun NotPairedContent(
    state: ConnectUiState,
    viewModel: ConnectViewModel,
    gate: LocalNetworkAccessGate,
    onScanQr: () -> Unit,
    onContinueToLogin: () -> Unit
) {
    // Android 17 local-network protection gates the LAN probes behind a
    // runtime permission (see core/network/LocalNetworkAccess.kt). Invalid
    // inputs skip the gate so the field errors still surface immediately —
    // no request would leave the app for them anyway.
    val parsedManual = parseManualInputs(
        ConnectInputs(hostInput = state.hostInput, portInput = state.portInput)
    )
    val runTestConnection: () -> Unit = {
        val address = parsedManual
        if (address == null) viewModel.testConnection()
        else gate.ensureAccess(address.host) { viewModel.testConnection() }
    }
    val runConnect: () -> Unit = {
        val address = parsedManual
        if (address == null) viewModel.connectToWorkstation(onContinueToLogin)
        else gate.ensureAccess(address.host) {
            viewModel.connectToWorkstation(onContinueToLogin)
        }
    }
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Scan the QR code shown on your TARIS workstation.",
            style = TarisType.body,
            color = MaterialTheme.colorScheme.onSurface
        )

        TarisKitButton(
            text = "SCAN QR CODE",
            // The scanner pairs over the LAN: hold the grant before it opens.
            onClick = { gate.ensureAccess(null) { onScanQr() } },
            size = TarisButtonSize.MD,
            variant = TarisButtonVariant.SOLID,
            icon = Icons.Rounded.QrCodeScanner,
            block = true
        )

        PairingOutcomeCard(
            attempt = state.pairingAttempt,
            onResetIdentity = viewModel::resetDeviceIdentity
        )

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { viewModel.toggleManual() }
                .padding(vertical = 12.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = if (state.manualVisible) "HIDE MANUAL CONNECTION" else "OR \u2014 ENTER SERVER MANUALLY",
                style = TarisType.label,
                color = MaterialTheme.colorScheme.primary
            )
        }

        AnimatedVisibility(
            visible = state.manualVisible,
            enter = fadeIn(tween(PilssMotion.NORMAL, easing = PilssMotion.EasingStandard)) +
                slideInVertically(
                    animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized),
                    initialOffsetY = { -it / 4 }
                )
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                TarisKitInput(
                    value = state.hostInput,
                    onValueChange = viewModel::onHostChange,
                    label = "Server address (IP or hostname)",
                    placeholder = "192.168.x.x",
                    leadingIcon = Icons.Outlined.Language,
                    isError = state.hostError != null,
                    errorText = state.hostError,
                    keyboardType = KeyboardType.Uri
                )
                TarisKitInput(
                    value = state.portInput,
                    onValueChange = viewModel::onPortChange,
                    label = "Port",
                    placeholder = "8000",
                    leadingIcon = Icons.Rounded.Dialpad,
                    isError = state.portError != null,
                    errorText = state.portError,
                    keyboardType = KeyboardType.Number,
                    onDone = runTestConnection
                )
                TarisKitButton(
                    text = "TEST CONNECTION",
                    onClick = runTestConnection,
                    variant = TarisButtonVariant.OUTLINE,
                    size = TarisButtonSize.MD,
                    loading = state.connectionState == ConnectionState.CHECKING,
                    enabled = state.hostInput.isNotBlank() &&
                        state.connectionState != ConnectionState.CHECKING,
                    block = true
                )
                if (state.savedAddress != null) {
                    TarisListItem(
                        icon = Icons.Rounded.Save,
                        tone = TarisTone.MUTED,
                        title = "Saved workstation",
                        subtitle = state.savedAddress!!.hostAndPort
                    )
                }
                TarisKitButton(
                    text = if (state.connecting) "CONNECTING\u2026" else "CONNECT TO WORKSTATION",
                    onClick = runConnect,
                    size = TarisButtonSize.MD,
                    variant = TarisButtonVariant.SOLID,
                    icon = Icons.Rounded.Link,
                    loading = state.connecting,
                    enabled = state.canConnect,
                    block = true
                )
                ConnectionStatusCard(
                    checking = state.connectionState == ConnectionState.CHECKING,
                    connected = state.connectionState == ConnectionState.CONNECTED,
                    headline = when (state.connectionState) {
                        ConnectionState.CONNECTED -> "TARIS WORKSTATION FOUND"
                        ConnectionState.TIMEOUT -> "The workstation did not respond in time."
                        ConnectionState.UNREACHABLE -> "Unable to reach TARIS workstation."
                        ConnectionState.INVALID_SERVER -> "That address is not responding as a TARIS workstation."
                        ConnectionState.SERVER_ERROR -> "The workstation returned an error."
                        else -> null
                    },
                    serviceName = state.lastHealth?.service,
                    statusText = state.lastHealth?.status?.uppercase(),
                    protocolVersion = state.lastHealth?.protocolVersion
                )
            }
        }

        if (gate.accessDenied) {
            LocalNetworkDeniedNotice(onDismiss = gate.dismissDenied)
        }
    }
}

@Composable
private fun PairedContent(
    state: ConnectUiState,
    viewModel: ConnectViewModel,
    gate: LocalNetworkAccessGate
) {
    val paired = state.paired ?: return
    val checking = state.connectionState == ConnectionState.CHECKING
    val connected = state.connectionState == ConnectionState.CONNECTED
    val (tone, subtitle, badgeText, badgeTone) = when {
        checking -> Quad(TarisTone.MUTED, "Checking TARIS workstation\u2026", "checking", TarisTone.CONNECTING)
        connected -> Quad(TarisTone.ONLINE, "Pairing is active on this network.", "paired", TarisTone.ONLINE)
        else -> Quad(
            TarisTone.OFFLINE,
            "Pairing is kept. Check that the laptop is running and this device is on the same Wi-Fi.",
            "offline",
            TarisTone.OFFLINE
        )
    }
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TarisListItem(
            icon = Icons.Rounded.Lan,
            tone = tone,
            title = "${paired.host}:${paired.port}",
            subtitle = subtitle,
            trailing = { TarisBadge(text = badgeText, tone = badgeTone, pulsing = true) }
        )
        TarisCard(paddingDp = 16f) {
            TarisKeyRow(label = "Workstation", value = "${paired.host}:${paired.port}")
            TarisKeyRow(label = "Device", value = paired.deviceId.take(8))
            TarisKeyRow(label = "Protocol", value = "v${paired.protocolVersion}")
        }
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TarisKitButton(
                text = "RETRY CONNECTION",
                onClick = { gate.ensureAccess(paired.host) { viewModel.verifyPaired() } },
                size = TarisButtonSize.MD,
                variant = TarisButtonVariant.SOLID,
                icon = Icons.Rounded.Refresh,
                loading = checking,
                enabled = !checking,
                block = true
            )
            TarisKitButton(
                text = "UNPAIR WORKSTATION",
                onClick = viewModel::unpair,
                size = TarisButtonSize.MD,
                variant = TarisButtonVariant.OUTLINE,
                icon = Icons.Rounded.LinkOff,
                block = true
            )
        }
    }
}

private data class Quad(val tone: TarisTone, val subtitle: String, val badgeText: String, val badgeTone: TarisTone)

/** Fixed, user-safe outcome messages for the last QR pairing attempt. */
@Composable
private fun PairingOutcomeCard(
    attempt: PairingAttempt,
    onResetIdentity: () -> Unit
) {
    if (attempt == PairingAttempt.IDLE || attempt == PairingAttempt.IN_PROGRESS) return
    var resetting by remember(attempt) { mutableStateOf(false) }
    val tone = when (attempt) {
        PairingAttempt.PAIRED -> TarisTone.ONLINE
        PairingAttempt.QR_EXPIRED, PairingAttempt.QR_ALREADY_USED -> TarisTone.STALE
        else -> TarisTone.OFFLINE
    }
    val badgeText = if (attempt == PairingAttempt.PAIRED) "paired" else "failed"
    val message = when (attempt) {
        PairingAttempt.PAIRED -> "PAIRED \u2014 TARIS WORKSTATION CONNECTED"
        PairingAttempt.QR_MALFORMED,
        PairingAttempt.QR_WRONG_TYPE,
        PairingAttempt.QR_INVALID_ENDPOINT ->
            "Invalid or unreadable pairing code."
        PairingAttempt.QR_UNSUPPORTED_VERSION ->
            "Unsupported pairing version. Update the TARIS app, then generate a new code."
        PairingAttempt.QR_EXPIRED ->
            "This pairing code has expired. Generate a new code."
        PairingAttempt.QR_ALREADY_USED ->
            "This pairing code has already been used."
        PairingAttempt.REJECTED_BY_SERVER ->
            "TARIS rejected this pairing request."
        PairingAttempt.DEVICE_LIMIT ->
            "No additional mobile devices can be paired."
        PairingAttempt.SERVER_ERROR ->
            "TARIS workstation encountered an error."
        PairingAttempt.NETWORK_ERROR ->
            "Unable to reach TARIS workstation."
        PairingAttempt.TIMEOUT ->
            "Pairing timed out. Try again."
        else -> return
    }
    val subtitle = when (attempt) {
        // The workstation never discloses why (no oracle for revoked /
        // used / expired sessions). The recoverable client-side cause is
        // a revoked installation identity — offer a fresh one.
        PairingAttempt.REJECTED_BY_SERVER ->
            "This device was removed from TARIS. Reset Device Identity " +
                "to pair again \u2014 then generate a NEW code on the workstation " +
                "and scan it."
        PairingAttempt.QR_ALREADY_USED ->
            "Each code works once \u2014 generate a new code on the workstation."
        else -> null
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TarisListItem(
            icon = if (attempt == PairingAttempt.PAIRED) Icons.Rounded.Verified else Icons.Rounded.QrCodeScanner,
            tone = tone,
            title = message,
            subtitle = subtitle,
            trailing = { TarisBadge(text = badgeText, tone = tone, pulsing = true) }
        )
        if (attempt == PairingAttempt.REJECTED_BY_SERVER) {
            TarisKitButton(
                text = "RESET DEVICE IDENTITY",
                onClick = {
                    resetting = true
                    onResetIdentity()
                    resetting = false
                },
                size = TarisButtonSize.MD,
                variant = TarisButtonVariant.SOFT,
                loading = resetting,
                block = false
            )
        }
    }
}

@Composable
private fun ConnectionStatusCard(
    checking: Boolean,
    connected: Boolean,
    headline: String?,
    serviceName: String?,
    statusText: String?,
    protocolVersion: Int?
) {
    val scheme = MaterialTheme.colorScheme
    when {
        checking -> {
            TarisListItem(
                icon = Icons.Rounded.Schedule,
                tone = TarisTone.MUTED,
                title = "Checking TARIS workstation\u2026"
            )
        }
        connected -> {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TarisListItem(
                    icon = Icons.Rounded.Verified,
                    tone = TarisTone.ONLINE,
                    title = headline ?: "TARIS WORKSTATION FOUND",
                    trailing = { TarisBadge(text = "online", tone = TarisTone.ONLINE, pulsing = true) }
                )
                TarisCard(paddingDp = 16f) {
                    TarisKeyRow(label = "Server", value = serviceName ?: "\u2014")
                    TarisKeyRow(label = "Status", value = statusText ?: "\u2014")
                    TarisKeyRow(label = "Protocol", value = "v${protocolVersion ?: 0}")
                }
            }
        }
        headline != null -> {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TarisListItem(
                    icon = Icons.Rounded.WifiOff,
                    tone = TarisTone.OFFLINE,
                    title = headline,
                    trailing = { TarisBadge(text = "offline", tone = TarisTone.OFFLINE) }
                )
                TarisCard(paddingDp = 16f) {
                    Text(
                        text = "POSSIBLE CAUSES",
                        style = TarisType.micro,
                        color = scheme.onSurfaceVariant
                    )
                    listOf(
                        "Wrong IP address",
                        "Wrong port",
                        "The TARIS laptop is not running",
                        "This device is not on the same Wi-Fi",
                        "Windows Firewall blocking the port (allow port 8000 on the Private profile)"
                    ).forEach { cause ->
                        Text(
                            text = "\u2022 $cause",
                            style = TarisType.caption,
                            color = scheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
        else -> {
            TarisListItem(
                icon = Icons.Rounded.WifiOff,
                tone = TarisTone.MUTED,
                title = "Not connected yet.",
                trailing = { TarisBadge(text = "offline", tone = TarisTone.OFFLINE) }
            )
        }
    }
}

@Preview(name = "Connect", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun ConnectScreenPreview() {
    PilssTheme(darkTheme = true) {
        ConnectScreen(onBack = {}, onScanQr = {}, onContinueToLogin = {})
    }
}

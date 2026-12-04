package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.ui.components.LocalNetworkAccessGate
import org.pilss.mobile.ui.components.LocalNetworkDeniedNotice
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.components.PilssTopBar
import org.pilss.mobile.ui.components.rememberLocalNetworkAccessGate
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles
import org.pilss.mobile.ui.theme.PilssTheme

/**
 * CONNECT TO PILSS (Stage 3). Primary flow: scan the workstation QR.
 * If already paired, the paired workstation is shown with a health-check
 * retry path and a local UNPAIR action. The Stage 2 manual host/port flow
 * remains available as a development fallback.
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
            PilssTopBar(
                title = "CONNECT TO TARIS",
                subtitle = "Workstation pairing",
                showBack = true,
                onBack = onBack
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentAlignment = Alignment.TopCenter
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = PilssDimens.contentMaxWidth)
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(PilssSpacing.screenPadding),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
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

                if (gate.accessDenied) {
                    LocalNetworkDeniedNotice(onDismiss = gate.dismissDenied)
                }

                PilssSecondaryButton(
                    text = "CONTINUE TO LOGIN",
                    onClick = onContinueToLogin,
                    modifier = Modifier.fillMaxWidth()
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
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
    ) {
        Text(
            text = "Scan the QR code shown on your TARIS workstation.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onBackground
        )

        PilssPrimaryButtonWide(
            text = "SCAN QR CODE",
            // The scanner pairs over the LAN: hold the grant before it opens.
            onClick = { gate.ensureAccess(null) { onScanQr() } }
        )

        PairingOutcomeCard(
            attempt = state.pairingAttempt,
            onResetIdentity = viewModel::resetDeviceIdentity
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextButton(onClick = viewModel::toggleManual) {
                Text(
                    text = if (state.manualVisible) "HIDE MANUAL CONNECTION" else "OR — ENTER SERVER MANUALLY",
                    style = MaterialTheme.typography.labelMedium
                )
            }
        }

        AnimatedVisibility(visible = state.manualVisible) {
            Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)) {
                OutlinedTextField(
                    value = state.hostInput,
                    onValueChange = viewModel::onHostChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Server address (IP or hostname)") },
                    placeholder = { Text("192.168.x.x") },
                    isError = state.hostError != null,
                    supportingText = state.hostError?.let { { Text(it) } },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Uri,
                        imeAction = ImeAction.Next
                    )
                )
                OutlinedTextField(
                    value = state.portInput,
                    onValueChange = viewModel::onPortChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Port") },
                    placeholder = { Text("8000") },
                    isError = state.portError != null,
                    supportingText = state.portError?.let { { Text(it) } },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(onDone = { runTestConnection() })
                )
                PilssSecondaryButton(
                    text = "TEST CONNECTION",
                    onClick = runTestConnection,
                    enabled = state.hostInput.isNotBlank() && state.connectionState != ConnectionState.CHECKING,
                    modifier = Modifier.fillMaxWidth()
                )
                if (state.savedAddress != null) {
                    StatusLine(
                        label = "Saved workstation",
                        value = state.savedAddress!!.hostAndPort
                    )
                }
                PilssPrimaryButtonWide(
                    text = if (state.connecting) "CONNECTING…" else "CONNECT TO WORKSTATION",
                    onClick = runConnect,
                    enabled = state.canConnect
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
                    addressText = state.lastAddress?.hostAndPort,
                    statusText = state.lastHealth?.status?.uppercase(),
                    protocolVersion = state.lastHealth?.protocolVersion
                )
            }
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
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
    ) {
        PilssCard {
            Text(
                text = "TARIS WORKSTATION PAIRED",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            StatusLine(label = "Workstation", value = "${paired.host}:${paired.port}")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            StatusLine(label = "Device", value = paired.deviceId.take(8))
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            StatusLine(label = "Protocol", value = "v${paired.protocolVersion}")
            Spacer(modifier = Modifier.height(PilssSpacing.md))
            when (state.connectionState) {
                ConnectionState.CHECKING -> PilssLoadingIndicator(
                    label = "Checking TARIS workstation…",
                    accent = MaterialTheme.colorScheme.tertiary
                )
                ConnectionState.CONNECTED -> PilssStatusIndicator(label = "CONNECTION", status = PilssStatus.ONLINE)
                else -> PilssStatusIndicator(label = "CONNECTION", status = PilssStatus.OFFLINE)
            }
            if (state.connectionState !in setOf(ConnectionState.CHECKING, ConnectionState.CONNECTED)) {
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                Text(
                    text = "TARIS WORKSTATION OFFLINE",
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.error
                )
                Text(
                    text = "Pairing is kept. Check that the laptop is running and " +
                        "this device is on the same Wi-Fi.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssPrimaryButtonWide(
            text = "RETRY CONNECTION",
            onClick = { gate.ensureAccess(paired.host) { viewModel.verifyPaired() } },
            enabled = state.connectionState != ConnectionState.CHECKING
        )

        PilssSecondaryButton(
            text = "UNPAIR WORKSTATION",
            onClick = viewModel::unpair,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

/** Fixed, user-safe outcome messages for the last QR pairing attempt. */
@Composable
private fun PairingOutcomeCard(
    attempt: PairingAttempt,
    onResetIdentity: () -> Unit
) {
    val message = when (attempt) {
        PairingAttempt.IN_PROGRESS -> "Pairing…" to PilssStatus.CONNECTING
        PairingAttempt.PAIRED -> "PAIRED — TARIS WORKSTATION CONNECTED" to PilssStatus.ONLINE
        PairingAttempt.QR_MALFORMED,
        PairingAttempt.QR_WRONG_TYPE,
        PairingAttempt.QR_INVALID_ENDPOINT ->
            "Invalid or unreadable pairing code." to PilssStatus.OFFLINE
        PairingAttempt.QR_UNSUPPORTED_VERSION ->
            "Unsupported pairing version. Update the TARIS app, then generate a new code." to PilssStatus.OFFLINE
        PairingAttempt.QR_EXPIRED ->
            "This pairing code has expired. Generate a new code." to PilssStatus.OFFLINE
        PairingAttempt.QR_ALREADY_USED ->
            "This pairing code has already been used." to PilssStatus.OFFLINE
        PairingAttempt.REJECTED_BY_SERVER ->
            "TARIS rejected this pairing request." to PilssStatus.OFFLINE
        PairingAttempt.DEVICE_LIMIT ->
            "No additional mobile devices can be paired." to PilssStatus.OFFLINE
        PairingAttempt.SERVER_ERROR ->
            "TARIS workstation encountered an error." to PilssStatus.OFFLINE
        PairingAttempt.NETWORK_ERROR ->
            "Unable to reach TARIS workstation." to PilssStatus.OFFLINE
        PairingAttempt.TIMEOUT ->
            "Pairing timed out. Try again." to PilssStatus.OFFLINE
        PairingAttempt.IDLE -> null
    } ?: return

    PilssCard {
        PilssStatusIndicator(label = message.first, status = message.second)
        if (attempt == PairingAttempt.REJECTED_BY_SERVER) {
            // The workstation never discloses why (no oracle for revoked /
            // used / expired sessions). The recoverable client-side cause is
            // a revoked installation identity — offer a fresh one.
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            Text(
                text = "This device was removed from TARIS. Reset Device Identity " +
                    "to pair again — then generate a NEW code on the workstation " +
                    "and scan it.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            PilssSecondaryButton(
                text = "RESET DEVICE IDENTITY",
                onClick = onResetIdentity,
                modifier = Modifier.fillMaxWidth()
            )
        }
        if (attempt == PairingAttempt.QR_ALREADY_USED) {
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            Text(
                text = "Each code works once — generate a new code on the workstation.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ConnectionStatusCard(
    checking: Boolean,
    connected: Boolean,
    headline: String?,
    addressText: String?,
    statusText: String?,
    protocolVersion: Int?
) {
    PilssCard {
        when {
            checking -> PilssLoadingIndicator(
                label = "Checking TARIS workstation…",
                accent = MaterialTheme.colorScheme.tertiary
            )
            connected -> {
                Text(
                    text = headline ?: "TARIS WORKSTATION FOUND",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                StatusLine(label = "Server", value = addressText ?: "—")
                statusText?.let {
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    StatusLine(label = "Status", value = it)
                }
                protocolVersion?.takeIf { it > 0 }?.let {
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    StatusLine(label = "Protocol", value = "v$it")
                }
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                PilssStatusIndicator(label = "CONNECTION", status = PilssStatus.ONLINE)
            }
            headline != null -> {
                Text(
                    text = headline,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                PilssStatusIndicator(label = "CONNECTION", status = PilssStatus.OFFLINE)
                Spacer(modifier = Modifier.height(PilssSpacing.md))
                Text(
                    text = "Possible causes:",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                listOf(
                    "Wrong IP address",
                    "Wrong port",
                    "The TARIS laptop is not running",
                    "This device is not on the same Wi-Fi",
                    "Windows Firewall blocking the port (allow port 8000 on the Private profile)"
                ).forEach { cause ->
                    Text(
                        text = "• $cause",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            else -> {
                PilssStatusIndicator(label = "CONNECTION", status = PilssStatus.OFFLINE)
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                Text(
                    text = "Not connected yet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun StatusLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        Text(
            text = label.uppercase(),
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

@Preview(name = "Connect", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun ConnectScreenPreview() {
    PilssTheme(darkTheme = true) {
        ConnectScreen(onBack = {}, onScanQr = {}, onContinueToLogin = {})
    }
}

package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.autofill.contentType
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.ui.components.LocalNetworkDeniedNotice
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssConnectionBadge
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.components.PilssTopBar
import org.pilss.mobile.ui.components.rememberLocalNetworkAccessGate
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles
import org.pilss.mobile.ui.theme.PilssTheme

/**
 * SECURE WORKSTATION LOGIN (Stage 4). Real authentication against the
 * paired workstation: loading, invalid credentials, rate limiting,
 * workstation-unavailable and generic server errors — all mapped to fixed,
 * user-safe messages. Passwords are never persisted or logged.
 */
@Composable
fun LoginScreen(
    onBack: () -> Unit,
    onAuthenticated: () -> Unit,
    onScanQr: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: LoginViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                LoginViewModel(
                    app.container.authManager,
                    app.container.pairingManager,
                    app.container.configStore,
                    app.container.rememberMeStore,
                    app.container.connectionManager
                )
            }
        }
    )
    val state by viewModel.uiState.collectAsState()
    var passwordVisible by rememberSaveable { mutableStateOf(false) }
    val autofillManager = LocalAutofillManager.current
    val gate = rememberLocalNetworkAccessGate()
    // SIGN IN crosses the local network too — same Android 17 gate as the
    // Connect screen. With no workstation configured there is nothing to
    // reach: submit runs (and fails fast) without a permission prompt.
    val workstationHost = state.workstation?.substringBeforeLast(':')
    val submitWithGate: () -> Unit = {
        val host = workstationHost
        if (host == null) viewModel.submit()
        else gate.ensureAccess(host) { viewModel.submit() }
    }

    // On success: first commit the autofill context so the system password
    // manager can offer "Save password?" (it captures the still-present
    // field values), then drop the password from UI state and advance to
    // the authenticated shell (pop login + connect so back navigation
    // cannot return to the login screen).
    LaunchedEffect(state.authState) {
        if (state.authState == AuthState.AUTHENTICATED) {
            autofillManager?.commit()
            viewModel.clearPassword()
            onAuthenticated()
        }
    }

    // Reachability is explicit and per-address: entering login performs one
    // health check (no polling). Configuration alone never paints a green dot.
    LaunchedEffect(state.workstation) {
        if (state.workstation != null) viewModel.verifyWorkstation()
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            PilssTopBar(
                title = "LOGIN",
                subtitle = "TARIS WORKSTATION",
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
                // Workstation + pairing status — same status system as Connect.
                // The workstation row names the host this login will target,
                // and its dot reflects an actual health probe for that exact
                // address (configuration alone is never shown as online).
                PilssCard {
                    val workstation = state.workstation
                    PilssStatusIndicator(
                        label = "Workstation",
                        status = state.workstationStatus.toPilssStatus()
                    )
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    if (workstation != null) {
                        Text(
                            text = workstation,
                            style = PilssTextStyles.MetricSmall,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(modifier = Modifier.height(PilssSpacing.xs))
                        Text(
                            text = workstationStatusDetail(state.workstationStatus),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        Text(
                            text = "No workstation configured — connect first.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Spacer(modifier = Modifier.height(PilssSpacing.sm))
                    Text(
                        text = "LOGIN MODE",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = if (state.pairedWorkstation != null) {
                            "QR paired device"
                        } else {
                            "Manual workstation login"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(modifier = Modifier.height(PilssSpacing.sm))
                    // Device registration is a separate concept from login
                    // mode. Manual login is NOT a broken pairing state, so it
                    // is never shown as PENDING — pairing stays OPTIONAL.
                    LoginPairingSection(
                        pairedWorkstation = state.pairedWorkstation,
                        // Pairing registers over the LAN: hold the grant first.
                        onScanQr = { gate.ensureAccess(null) { onScanQr() } }
                    )
                }

                UsernameField(
                    value = state.username,
                    onChange = viewModel::onUsernameChange
                )

                PasswordField(
                    value = state.password,
                    onChange = viewModel::onPasswordChange,
                    onDone = submitWithGate,
                    passwordVisible = passwordVisible,
                    onToggleVisibility = { passwordVisible = !passwordVisible }
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Checkbox(
                        checked = state.rememberMe,
                        onCheckedChange = viewModel::onRememberMeChange
                    )
                    Text(
                        text = "Remember me",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }

                state.errorKind?.let { kind ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ErrorOutline,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                            tint = MaterialTheme.colorScheme.error
                        )
                        Text(
                            text = loginErrorMessage(kind),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                }

                if (gate.accessDenied) {
                    LocalNetworkDeniedNotice(onDismiss = gate.dismissDenied)
                }

                PilssPrimaryButtonWide(
                    text = "SIGN IN",
                    loading = state.authState == AuthState.AUTHENTICATING,
                    loadingText = "SIGNING IN\u2026",
                    onClick = submitWithGate,
                    enabled = state.username.isNotBlank() && state.password.isNotBlank()
                )

                Text(
                    text = "Your credentials are sent only to the workstation above " +
                        "and are never stored on this device.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

/** Fixed, user-safe messages — raw backend errors never reach the UI. */
internal fun loginErrorMessage(kind: PilssErrorKind): String =
    org.pilss.mobile.domain.auth.loginFailureMessage(kind)

/** Presentation mapping for the login workstation reachability badge. */
internal fun WorkstationStatus.toPilssStatus(): PilssStatus = when (this) {
    WorkstationStatus.NOT_CONFIGURED,
    WorkstationStatus.UNKNOWN -> PilssStatus.PENDING
    WorkstationStatus.CHECKING -> PilssStatus.CONNECTING
    WorkstationStatus.ONLINE -> PilssStatus.ONLINE
    WorkstationStatus.OFFLINE -> PilssStatus.OFFLINE
}

internal fun workstationStatusDetail(status: WorkstationStatus): String = when (status) {
    WorkstationStatus.NOT_CONFIGURED -> "No workstation configured."
    WorkstationStatus.UNKNOWN -> "Reachability not verified."
    WorkstationStatus.CHECKING -> "Checking the workstation health endpoint…"
    WorkstationStatus.ONLINE -> "Health endpoint reachable."
    WorkstationStatus.OFFLINE -> "Configured, but the health endpoint did not answer."
}

/**
 * Device-registration section model. Manual login is a complete,
 * healthy state — never "pending". Pure (unit-testable): manual mode
 * must never surface a pairing problem.
 */
enum class LoginPairingUiState { PAIRED, OPTIONAL }

internal fun loginPairingUiState(pairedWorkstation: String?): LoginPairingUiState =
    if (pairedWorkstation != null) LoginPairingUiState.PAIRED
    else LoginPairingUiState.OPTIONAL

/**
 * Device registration block: PAIRED shows the registered workstation,
 * OPTIONAL states that QR pairing is not required for manual login.
 * There is intentionally no PENDING state — manual login never waits
 * on pairing.
 */
@Composable
private fun LoginPairingSection(
    pairedWorkstation: String?,
    onScanQr: () -> Unit
) {
    when (loginPairingUiState(pairedWorkstation)) {
        LoginPairingUiState.PAIRED -> {
            // Registration is a configuration fact, not a liveness signal.
            PilssConnectionBadge(
                text = "PAIRED",
                status = PilssStatus.PENDING
            )
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            Text(
                text = pairedWorkstation.orEmpty(),
                style = PilssTextStyles.MetricSmall,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = "Paired device. Reachability is shown above.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        LoginPairingUiState.OPTIONAL -> {
            Text(
                text = "DEVICE PAIRING",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = "Optional",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            Text(
                text = "QR pairing is not required for manual login.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            PilssSecondaryButton(
                text = "PAIR WITH QR",
                onClick = onScanQr,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

/** Username field with username autofill semantics, so the Android
 *  Password Manager offers saved credentials. The framework drives the
 *  fill interaction from these semantics — no manual node bookkeeping. */
@Composable
private fun UsernameField(
    value: String,
    onChange: (String) -> Unit
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = Modifier
            .fillMaxWidth()
            .contentType(ContentType.Username),
        label = { Text("Username") },
        singleLine = true,
        keyboardOptions = KeyboardOptions(
            keyboardType = KeyboardType.Text,
            imeAction = ImeAction.Next,
            autoCorrectEnabled = false
        )
    )
}

/** Password field with current-password autofill semantics (this is a
 *  LOGIN form, never a new-password one). The password itself is never
 *  stored by TARIS — the OS Password Manager owns it. */
@Composable
private fun PasswordField(
    value: String,
    onChange: (String) -> Unit,
    onDone: () -> Unit,
    passwordVisible: Boolean,
    onToggleVisibility: () -> Unit
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = Modifier
            .fillMaxWidth()
            .contentType(ContentType.Password),
        label = { Text("Password") },
        singleLine = true,
        visualTransformation = if (passwordVisible) VisualTransformation.None
        else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(
            keyboardType = KeyboardType.Password,
            imeAction = ImeAction.Done,
            autoCorrectEnabled = false
        ),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        trailingIcon = {
            IconButton(onClick = onToggleVisibility) {
                Icon(
                    imageVector = if (passwordVisible) {
                        Icons.Rounded.VisibilityOff
                    } else {
                        Icons.Rounded.Visibility
                    },
                    contentDescription = if (passwordVisible) {
                        "Hide password"
                    } else {
                        "Show password"
                    }
                )
            }
        }
    )
}

@Preview(name = "Login", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun LoginScreenPreview() {
    PilssTheme(darkTheme = true) {
        LoginScreen(onBack = {}, onAuthenticated = {}, onScanQr = {})
    }
}

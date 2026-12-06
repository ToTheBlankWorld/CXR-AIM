package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Login
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.components.LocalNetworkDeniedNotice
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.rememberLocalNetworkAccessGate
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisEmptyState
import org.pilss.mobile.ui.kit.TarisEntryHeader
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitInput
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisTextDisabled
import org.pilss.mobile.ui.kit.tarisToneSoft
import org.pilss.mobile.ui.theme.PilssTheme
import org.pilss.mobile.ui.theme.TarisColors

/**
 * SECURE WORKSTATION LOGIN (Stage 13C RN parity layout; Stage 4 logic
 * unchanged). Kit header, workstation ListItem with reachability
 * badge (or the RN empty state), login-mode card, kit inputs with
 * leading icons, custom remember-me checkbox, soft error banner,
 * lg SIGN IN with login icon. Passwords are never persisted or
 * logged; autofill commit still happens before navigating away.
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
            TarisEntryHeader(
                title = "Login",
                subtitle = "TARIS Workstation",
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
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                LoginWorkstationSection(
                    workstation = state.workstation,
                    status = state.workstationStatus
                )

                LoginModeCard(
                    pairedWorkstation = state.pairedWorkstation,
                    // Pairing registers over the LAN: hold the grant first.
                    onScanQr = { gate.ensureAccess(null) { onScanQr() } }
                )

                Spacer(modifier = Modifier.height(12.dp))

                TarisKitInput(
                    value = state.username,
                    onValueChange = viewModel::onUsernameChange,
                    label = "Username",
                    leadingIcon = Icons.Outlined.Person,
                    keyboardType = KeyboardType.Text,
                    textFieldModifier = Modifier.contentType(ContentType.Username)
                )

                TarisKitInput(
                    value = state.password,
                    onValueChange = viewModel::onPasswordChange,
                    label = "Password",
                    leadingIcon = Icons.Outlined.Lock,
                    isPassword = true,
                    keyboardType = KeyboardType.Password,
                    onDone = submitWithGate,
                    textFieldModifier = Modifier.contentType(ContentType.Password)
                )

                TarisRememberMeRow(
                    checked = state.rememberMe,
                    onCheckedChange = viewModel::onRememberMeChange
                )

                AnimatedVisibility(
                    visible = state.errorKind != null,
                    enter = fadeIn(tween(PilssMotion.NORMAL, easing = PilssMotion.EasingStandard)) +
                        slideInVertically(
                            animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized),
                            initialOffsetY = { -it / 4 }
                        )
                ) {
                    state.errorKind?.let { kind ->
                        LoginErrorBanner(message = loginErrorMessage(kind))
                    }
                }

                if (gate.accessDenied) {
                    LocalNetworkDeniedNotice(onDismiss = gate.dismissDenied)
                }

                TarisKitButton(
                    text = "SIGN IN",
                    onClick = submitWithGate,
                    size = TarisButtonSize.LG,
                    variant = TarisButtonVariant.SOLID,
                    icon = Icons.AutoMirrored.Rounded.Login,
                    loading = state.authState == AuthState.AUTHENTICATING,
                    loadingText = "SIGNING IN\u2026",
                    enabled = state.username.isNotBlank() && state.password.isNotEmpty(),
                    block = true
                )

                Text(
                    text = "Your credentials are sent only to the workstation above " +
                        "and are never stored on this device.",
                    style = TarisType.caption,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp)
                )
            }
        }
    }
}

@Composable
private fun LoginWorkstationSection(workstation: String?, status: WorkstationStatus) {
    val (tone, badgeText, badgeTone) = when (status) {
        WorkstationStatus.ONLINE -> Triple(TarisTone.ONLINE, "online", TarisTone.ONLINE)
        WorkstationStatus.CHECKING -> Triple(TarisTone.CONNECTING, "checking", TarisTone.CONNECTING)
        WorkstationStatus.OFFLINE -> Triple(TarisTone.OFFLINE, "offline", TarisTone.OFFLINE)
        WorkstationStatus.NOT_CONFIGURED -> Triple(TarisTone.MUTED, "unknown", TarisTone.MUTED)
        WorkstationStatus.UNKNOWN -> Triple(TarisTone.MUTED, "unknown", TarisTone.MUTED)
    }
    if (workstation != null) {
        TarisListItem(
            icon = Icons.Rounded.Lan,
            tone = tone,
            title = workstation,
            subtitle = workstationStatusDetail(status),
            trailing = {
                TarisBadge(text = badgeText, tone = badgeTone, pulsing = true)
            }
        )
    } else {
        TarisEmptyState(
            icon = Icons.Rounded.WifiOff,
            title = "No workstation configured",
            message = "Connect first \u2014 scan the workstation QR or add the server manually."
        )
    }
}

@Composable
private fun LoginModeCard(pairedWorkstation: String?, onScanQr: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    TarisCard(paddingDp = 16f) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "LOGIN MODE",
                style = TarisType.micro,
                color = scheme.onSurfaceVariant
            )
            Text(
                text = if (pairedWorkstation != null) "QR paired device" else "Manual workstation login",
                style = TarisType.bodySm,
                color = scheme.onSurface
            )
        }
        when (loginPairingUiState(pairedWorkstation)) {
            LoginPairingUiState.PAIRED -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    TarisBadge(text = "paired", tone = TarisTone.ONLINE)
                    Text(
                        text = pairedWorkstation.orEmpty(),
                        style = TarisType.caption,
                        color = scheme.onSurfaceVariant
                    )
                }
            }
            LoginPairingUiState.OPTIONAL -> {
                Text(
                    text = "QR pairing is optional for manual login.",
                    style = TarisType.caption,
                    color = scheme.onSurfaceVariant
                )
                TarisKitButton(
                    text = "PAIR WITH QR",
                    onClick = onScanQr,
                    size = TarisButtonSize.SM,
                    variant = TarisButtonVariant.SOFT,
                    icon = Icons.Rounded.QrCodeScanner,
                    block = true
                )
            }
        }
    }
}

/** RN custom checkbox: 24dp r8 box, 2dp border, check glyph when on. */
@Composable
private fun TarisRememberMeRow(checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(44.dp)
            .clickable(role = Role.Checkbox) { onCheckedChange(!checked) },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(24.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(if (checked) scheme.primary else scheme.surface)
                .border(
                    2.dp,
                    if (checked) scheme.primary else tarisTextDisabled(),
                    RoundedCornerShape(8.dp)
                ),
            contentAlignment = Alignment.Center
        ) {
            if (checked) {
                Text(
                    text = "\u2713",
                    style = TarisType.bodySmSemi,
                    color = scheme.onPrimary
                )
            }
        }
        Text(
            text = "Remember me",
            style = TarisType.bodySm,
            color = scheme.onSurface
        )
    }
}

/** RN error banner: offline-soft fill, r16, caption in error tone, no icon. */
@Composable
private fun LoginErrorBanner(message: String) {
    val semantics = TarisColors.current
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(tarisToneSoft(TarisTone.OFFLINE))
            .padding(horizontal = 16.dp, vertical = 12.dp)
    ) {
        Text(text = message, style = TarisType.caption, color = semantics.error)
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
    WorkstationStatus.CHECKING -> "Checking the workstation health endpoint\u2026"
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

@Preview(name = "Login", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun LoginScreenPreview() {
    PilssTheme(darkTheme = true) {
        LoginScreen(onBack = {}, onAuthenticated = {}, onScanQr = {})
    }
}

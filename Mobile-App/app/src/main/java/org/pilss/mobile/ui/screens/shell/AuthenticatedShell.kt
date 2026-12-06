package org.pilss.mobile.ui.screens.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.Construction
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SettingsBrightness
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.authorization.Capability
import org.pilss.mobile.core.authorization.RoleCapabilities
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.auth.LoginMode
import org.pilss.mobile.ui.components.PilssNavDestination
import org.pilss.mobile.ui.kit.TarisAvatar
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.liquid.TarisAmbientBackground
import org.pilss.mobile.ui.liquid.TarisGlassLayer
import org.pilss.mobile.ui.liquid.TarisLiquidBottomBar
import org.pilss.mobile.ui.liquid.rememberTarisBackdrop
import org.pilss.mobile.ui.screens.AuditContent
import org.pilss.mobile.ui.screens.DevicesContent
import org.pilss.mobile.ui.screens.DevicesViewModel
import org.pilss.mobile.ui.screens.DiagnosticsContent
import org.pilss.mobile.ui.screens.GenericHomeContent
import org.pilss.mobile.ui.screens.HistoryContent
import org.pilss.mobile.ui.screens.InstructorHomeContent
import org.pilss.mobile.ui.screens.LiveSessionContent
import org.pilss.mobile.ui.screens.LiveSessionViewModel
import org.pilss.mobile.ui.screens.ProfileContent
import org.pilss.mobile.ui.screens.SettingsContent
import org.pilss.mobile.ui.screens.ShooterHomeContent
import org.pilss.mobile.ui.screens.TechnicianHomeContent
import org.pilss.mobile.ui.screens.DeveloperHomeContent
import org.pilss.mobile.ui.theme.ThemeMode

/**
 * AUTHENTICATED SHELL (Stage 13D RN parity + liquid glass). RN header
 * (avatar, Lora title, micro role subtitle, primary-soft theme pill),
 * RN tab sets exactly (shooter/instructor 5, technician 5, developer
 * 6, restricted 4 — the Kotlin-only Team tab is unrouted), and the
 * floating liquid-glass dock over the recorded ambient content
 * layer. Protected-route guards are unchanged.
 */
enum class ShellTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Rounded.Home),
    LIVE("Live", Icons.Rounded.GpsFixed),
    HISTORY("History", Icons.Rounded.History),
    TOOLS("Tools", Icons.Rounded.Construction),
    DEVICES("Devices", Icons.Rounded.Devices),
    AUDIT("Audit", Icons.AutoMirrored.Rounded.FactCheck),
    PROFILE("Profile", Icons.Rounded.Person),
    SETTINGS("Settings", Icons.Rounded.Settings)
}

/**
 * Shell unpairing rule: only a LIVE session bounces. QR-bound sessions
 * require pairing (unpairing mid-session returns to Welcome); MANUAL
 * (device-unbound) sessions are valid without pairing and stay. Signed-out,
 * expired, revoked or transient states never trigger this — the auth-state
 * guard above owns those routes (logout must land on Login, not Welcome).
 */
internal fun shellShouldLeaveForUnpaired(
    authState: AuthState,
    hasPaired: Boolean,
    loginMode: LoginMode?
): Boolean =
    authState == AuthState.AUTHENTICATED && !hasPaired && loginMode != LoginMode.MANUAL

@Composable
fun AuthenticatedShell(
    onSignedOut: () -> Unit,
    onDeviceRevoked: () -> Unit,
    onUnpaired: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val container = app.container

    val overviewViewModel: org.pilss.mobile.ui.screens.ShooterHomeViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                org.pilss.mobile.ui.screens.ShooterHomeViewModel(
                    container.sessionDataSource,
                    container.pairingStore,
                    container.authManager,
                    container.configStore
                )
            }
        }
    )
    val liveViewModel: LiveSessionViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                LiveSessionViewModel(
                    container.sessionDataSource,
                    container.pairingStore,
                    container.sessionRepository,
                    container.configStore,
                    container.operationsDataSource
                )
            }
        }
    )
    val devicesViewModel: DevicesViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                DevicesViewModel(
                    container.devicesDataSource,
                    container.pairingStore,
                    container.configStore
                )
            }
        }
    )

    val authState by container.authManager.state.collectAsState()
    val loginMode by container.authManager.loginMode.collectAsState()
    val paired by container.pairingManager.paired.collectAsState()
    val overviewState by overviewViewModel.uiState.collectAsState()
    val devicesState by devicesViewModel.uiState.collectAsState()

    // Protected-route guards (single source of truth: AuthManager states).
    val haptics = org.pilss.mobile.ui.components.rememberPilssHaptics()
    LaunchedEffect(authState) {
        when (authState) {
            AuthState.LOGGED_OUT, AuthState.SESSION_EXPIRED -> onSignedOut()
            AuthState.DEVICE_REVOKED -> {
                haptics.reject()
                onDeviceRevoked()
            }
            else -> Unit
        }
    }
    LaunchedEffect(paired, loginMode, authState) {
        if (shellShouldLeaveForUnpaired(authState, paired != null, loginMode)) onUnpaired()
    }

    val role = overviewState.role

    // Developer device summary: one load when the role resolves.
    LaunchedEffect(role) {
        if (role == UserRole.DEVELOPER) devicesViewModel.load()
    }

    val capabilities = RoleCapabilities.capabilitiesFor(role)
    val tabs = buildList {
        add(ShellTab.HOME)
        add(ShellTab.LIVE)
        if (role == UserRole.SHOOTER || role == UserRole.INSTRUCTOR) add(ShellTab.HISTORY)
        if (Capability.VIEW_TECHNICIAN_TOOLS in capabilities) add(ShellTab.TOOLS)
        if (Capability.VIEW_DEVICES in capabilities) add(ShellTab.DEVICES)
        if (Capability.VIEW_AUDIT in capabilities) add(ShellTab.AUDIT)
        add(ShellTab.PROFILE)
        add(ShellTab.SETTINGS)
    }
    var selected by rememberSaveable { mutableStateOf(ShellTab.HOME) }
    if (selected !in tabs) selected = ShellTab.HOME

    val navDestinations = tabs.map { tab ->
        PilssNavDestination(key = tab.name, label = tab.label, icon = tab.icon)
    }
    val selectedIndex = tabs.indexOf(selected).coerceAtLeast(0)

    val themeStore = container.themePreferenceStore
    val themeMode by themeStore.mode.collectAsState()

    val backdrop = rememberTarisBackdrop()
    val scheme = MaterialTheme.colorScheme

    Box(modifier = Modifier.fillMaxSize()) {
        // Recorded layer: ambient field + header + tab content. The
        // floating dock below refracts this layer (liquid glass).
        TarisGlassLayer(
            backdrop = backdrop,
            modifier = Modifier.fillMaxSize()
        ) {
            TarisAmbientBackground(modifier = Modifier.fillMaxSize()) {
                Column(modifier = Modifier.fillMaxSize()) {
                    // RN header: px20 pt8 pb12 gap12, transparent over bg.
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .windowInsetsPadding(WindowInsets.statusBars)
                            .padding(horizontal = 20.dp)
                            .padding(top = 8.dp, bottom = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        TarisAvatar(
                            text = (overviewState.username ?: "??").take(2),
                            sizeDp = 42f
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            Text(
                                text = selected.label,
                                style = TarisType.title,
                                color = scheme.onSurface,
                                maxLines = 1
                            )
                            Text(
                                text = "TARIS \u00b7 ${(role?.raw?.uppercase() ?: "RESTRICTED")}",
                                style = TarisType.micro.copy(letterSpacing = 1.2.sp),
                                color = scheme.onSurfaceVariant,
                                maxLines = 1
                            )
                        }
                        // RN theme action: 40dp primary-soft pill, icon 20.
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(
                                    scheme.primary.copy(
                                        alpha = if (scheme.background.isDarkSurface()) 0.16f else 0.10f
                                    )
                                )
                                .clickable(role = Role.Button) {
                                    themeStore.set(
                                        when (themeMode) {
                                            ThemeMode.SYSTEM -> ThemeMode.LIGHT
                                            ThemeMode.LIGHT -> ThemeMode.DARK
                                            ThemeMode.DARK -> ThemeMode.SYSTEM
                                        }
                                    )
                                }
                                .semantics {
                                    contentDescription =
                                        "Appearance: ${themeMode.name.lowercase()}. Tap to change."
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = when (themeMode) {
                                    ThemeMode.DARK -> Icons.Rounded.DarkMode
                                    ThemeMode.LIGHT -> Icons.Rounded.LightMode
                                    ThemeMode.SYSTEM -> Icons.Rounded.SettingsBrightness
                                },
                                contentDescription = null,
                                tint = scheme.primary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(bottom = 88.dp)
                    ) {
                        when (selected) {
                            ShellTab.HOME -> when (role) {
                                UserRole.SHOOTER -> ShooterHomeContent(
                                    dataSource = container.sessionDataSource,
                                    authManager = container.authManager,
                                    pairingStore = container.pairingStore,
                                    configStore = container.configStore,
                                    onOpenLive = { sessionId ->
                                        if (sessionId != null) liveViewModel.openSession(sessionId)
                                        selected = ShellTab.LIVE
                                    },
                                    onOpenHistory = { selected = ShellTab.HISTORY }
                                )
                                UserRole.INSTRUCTOR -> InstructorHomeContent(
                                    state = overviewState,
                                    onOpenLive = {
                                        overviewState.activeSessions.firstOrNull()?.id?.let {
                                            liveViewModel.openSession(it)
                                        }
                                        selected = ShellTab.LIVE
                                    },
                                    onOpenHistory = { selected = ShellTab.HISTORY },
                                    onRefresh = overviewViewModel::refresh
                                )
                                UserRole.TECHNICIAN -> TechnicianHomeContent(
                                    state = overviewState,
                                    onOpenLive = {
                                        overviewState.activeSessions.firstOrNull()?.id?.let {
                                            liveViewModel.openSession(it)
                                        }
                                        selected = ShellTab.LIVE
                                    },
                                    onOpenTools = { selected = ShellTab.TOOLS },
                                    onRefresh = overviewViewModel::refresh
                                )
                                UserRole.DEVELOPER -> DeveloperHomeContent(
                                    state = overviewState,
                                    deviceSummary = devicesState.summary,
                                    deviceSummaryLoading = devicesState.loading,
                                    deviceSummaryError = devicesState.errorMessage,
                                    onRetryDeviceSummary = devicesViewModel::load,
                                    onRefreshSessions = overviewViewModel::refresh,
                                    onOpenLive = {
                                        overviewState.activeSessions.firstOrNull()?.id?.let {
                                            liveViewModel.openSession(it)
                                        }
                                        selected = ShellTab.LIVE
                                    },
                                    onOpenDevices = { selected = ShellTab.DEVICES },
                                    onOpenAudit = { selected = ShellTab.AUDIT }
                                )
                                else -> GenericHomeContent(
                                    state = overviewState,
                                    onOpenLive = { selected = ShellTab.LIVE },
                                    onOpenProfile = { selected = ShellTab.PROFILE }
                                )
                            }
                            ShellTab.LIVE -> LiveSessionContent(
                                viewModel = liveViewModel,
                                canManageShots = Capability.VIEW_UNIT_MANAGEMENT in capabilities,
                                showTechnicalPanels = role == UserRole.TECHNICIAN || role == UserRole.DEVELOPER
                            )
                            ShellTab.HISTORY -> HistoryContent()
                            ShellTab.TOOLS -> DiagnosticsContent(repository = container.sessionRepository)
                            ShellTab.DEVICES -> DevicesContent()
                            ShellTab.AUDIT -> AuditContent()
                            ShellTab.PROFILE -> ProfileContent(
                                onRefresh = { container.authManager.refreshCurrentUser() },
                                onLogout = { container.authManager.logout() }
                            )
                            ShellTab.SETTINGS -> SettingsContent(
                                onUnpair = {
                                    container.sessionRepository.closeRealtime()
                                    container.pairingManager.unpair()
                                }
                            )
                        }
                    }
                }
            }
        }

        // Floating liquid dock over the recorded layer.
        Box(
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.navigationBars),
            contentAlignment = Alignment.BottomCenter
        ) {
            TarisLiquidBottomBar(
                destinations = navDestinations,
                selectedIndex = selectedIndex,
                onSelect = { index -> tabs.getOrNull(index)?.let { selected = it } },
                backdrop = backdrop,
                modifier = Modifier.padding(bottom = 12.dp)
            )
        }
    }
}

private fun androidx.compose.ui.graphics.Color.isDarkSurface(): Boolean =
    luminance() <= 0.5f

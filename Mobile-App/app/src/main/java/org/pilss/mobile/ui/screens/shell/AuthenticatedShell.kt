package org.pilss.mobile.ui.screens.shell

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Construction
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SettingsBrightness
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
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
import org.pilss.mobile.ui.components.PilssBottomBar
import org.pilss.mobile.ui.components.PilssTopBar
import org.pilss.mobile.ui.components.PilssTopBarActionButton
import org.pilss.mobile.ui.theme.ThemeMode
import org.pilss.mobile.ui.screens.AuditContent
import org.pilss.mobile.ui.screens.DevicesContent
import org.pilss.mobile.ui.screens.DevicesViewModel
import org.pilss.mobile.ui.screens.DiagnosticsContent
import org.pilss.mobile.ui.screens.HistoryContent
import org.pilss.mobile.ui.screens.HomeContent
import org.pilss.mobile.ui.screens.DeveloperHomeContent
import org.pilss.mobile.ui.screens.InstructorHomeContent
import org.pilss.mobile.ui.screens.LiveSessionContent
import org.pilss.mobile.ui.screens.LiveSessionViewModel
import org.pilss.mobile.ui.screens.ProfileContent
import org.pilss.mobile.ui.screens.SettingsContent
import org.pilss.mobile.ui.screens.ShooterHomeContent
import org.pilss.mobile.ui.screens.TeamContent
import org.pilss.mobile.ui.screens.TeamViewModel

/**
 * AUTHENTICATED SHELL (Stage 7/9). Hosts role-aware bottom navigation and
 * the protected-route guards. Tab sets per role (derived from the central
 * RoleCapabilities; navigation/UX only — the backend is the boundary):
 *
 *   shooter    HOME · LIVE · HISTORY · PROFILE · SETTINGS
 *   instructor HOME · LIVE · HISTORY · PROFILE · SETTINGS (role home)
 *   technician HOME · LIVE · TOOLS · PROFILE · SETTINGS
 *   developer  HOME · LIVE · DEVICES · AUDIT · PROFILE · SETTINGS
 */
enum class ShellTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Rounded.Home),
    LIVE("Live", Icons.Rounded.GpsFixed),
    TEAM("Team", Icons.Rounded.Groups),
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
    val teamViewModel: TeamViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                TeamViewModel(
                    container.operationsDataSource,
                    container.pairingStore,
                    container.configStore
                )
            }
        }
    )
    // Shared with the DEVICES tab: both call sites resolve the same
    // shell-scoped instance, so the home summary and the registry tab read
    // one source of truth (no second fetch stack, no divergent state).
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
    // Pairing is required only for QR-bound sessions: a MANUAL (device-
    // unbound) session is valid without pairing, so an unpaired manual
    // session stays in the shell instead of bouncing to Welcome.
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

    // Developer device summary: one load when the role resolves (recomposition
    // never refires this effect; refreshes go through RETRY / the DEVICES tab).
    // The server stays the authorization boundary — a 403 renders the
    // permission error, never device data.
    LaunchedEffect(role) {
        if (role == UserRole.DEVELOPER) devicesViewModel.load()
    }

    val capabilities = RoleCapabilities.capabilitiesFor(role)
    val tabs = buildList {
        add(ShellTab.HOME)
        add(ShellTab.LIVE)
        if (Capability.VIEW_UNIT_MANAGEMENT in capabilities) add(ShellTab.TEAM)
        if (role == UserRole.SHOOTER || role == UserRole.INSTRUCTOR) add(ShellTab.HISTORY)
        if (Capability.VIEW_TECHNICIAN_TOOLS in capabilities) add(ShellTab.TOOLS)
        if (Capability.VIEW_DEVICES in capabilities) add(ShellTab.DEVICES)
        if (Capability.VIEW_AUDIT in capabilities) add(ShellTab.AUDIT)
        add(ShellTab.PROFILE)
        add(ShellTab.SETTINGS)
    }
    var selected by rememberSaveable { mutableStateOf(ShellTab.HOME) }

    // Role-aware destinations: exactly the tab set the capabilities allow.
    val navDestinations = tabs.map { tab ->
        PilssNavDestination(key = tab.name, label = tab.label, icon = tab.icon)
    }
    val selectedIndex = tabs.indexOf(selected).coerceAtLeast(0)

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            PilssTopBar(
                title = selected.label,
                subtitle = "TARIS · ${role?.raw?.uppercase() ?: "RESTRICTED"}",
                actions = {
                    val themeStore = container.themePreferenceStore
                    val themeMode by themeStore.mode.collectAsState()
                    PilssTopBarActionButton(
                        onClick = {
                            themeStore.set(
                                when (themeMode) {
                                    ThemeMode.SYSTEM -> ThemeMode.LIGHT
                                    ThemeMode.LIGHT -> ThemeMode.DARK
                                    ThemeMode.DARK -> ThemeMode.SYSTEM
                                }
                            )
                        },
                        contentDescription = "Appearance: ${themeMode.name.lowercase()}. Tap to change.",
                        icon = when (themeMode) {
                            ThemeMode.DARK -> Icons.Rounded.DarkMode
                            ThemeMode.LIGHT -> Icons.Rounded.LightMode
                            ThemeMode.SYSTEM -> Icons.Rounded.SettingsBrightness
                        }
                    )
                }
            )
        },
        bottomBar = {
            PilssBottomBar(
                destinations = navDestinations,
                selectedIndex = selectedIndex,
                onSelect = { index -> tabs.getOrNull(index)?.let { selected = it } }
            )
        }
    ) { padding ->
        Column(modifier = Modifier.padding(padding)) {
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
                    else -> HomeContent(
                        state = org.pilss.mobile.ui.screens.HomeUiState(
                            username = overviewState.username,
                            role = role,
                            deviceId = overviewState.deviceId,
                            workstation = overviewState.workstation
                        ),
                        onOpenLive = { selected = ShellTab.LIVE },
                        onOpenDevices = { selected = ShellTab.DEVICES },
                        onOpenProfile = { selected = ShellTab.PROFILE }
                    )
                }
                ShellTab.LIVE -> LiveSessionContent(
                    viewModel = liveViewModel,
                    canManageShots = Capability.VIEW_UNIT_MANAGEMENT in capabilities,
                    showTechnicalPanels = role == UserRole.TECHNICIAN || role == UserRole.DEVELOPER
                )
                ShellTab.TEAM -> TeamContent(
                    viewModel = teamViewModel,
                    isDeveloper = role == UserRole.DEVELOPER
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

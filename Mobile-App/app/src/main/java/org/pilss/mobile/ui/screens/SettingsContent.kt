package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import org.pilss.mobile.PILSS_APP_VERSION
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.ui.theme.ThemeMode
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisConfirmSheet
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisSegmented
import org.pilss.mobile.ui.kit.TarisSwitchRow
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisTextDisabled
import org.pilss.mobile.ui.notify.NoticeCategory
import org.pilss.mobile.ui.notify.NoticeSeverity
import org.pilss.mobile.ui.theme.TarisColors

data class SettingsUiState(
    val workstation: String? = null,
    val manualWorkstation: String? = null,
    val paired: Boolean = false,
    val appVersion: String = PILSS_APP_VERSION
)

class SettingsViewModel(
    pairingStore: org.pilss.mobile.data.local.PairingStore,
    configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) : ViewModel() {

    private val pairedInfo = pairingStore.loadPaired()
    private val manualInfo = configStore?.load()
    private val pairedFlag =
        kotlinx.coroutines.flow.MutableStateFlow(pairedInfo != null)

    val uiState: StateFlow<SettingsUiState> = combine(
        pairedFlag
    ) { flags ->
        SettingsUiState(
            workstation = pairedInfo?.let { "${it.host}:${it.port}" },
            manualWorkstation = manualInfo?.let { "${it.host}:${it.port}" },
            paired = flags[0]
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, SettingsUiState())
}

/**
 * NOTIFICATIONS section (Stage 13E RN parity): master/sound/category
 * switch rows (children disabled while master is off), the API33+
 * system-tray row, and the notification-center preview card firing
 * the real production notices through the manager.
 */
@Composable
private fun NotificationsSection() {
    val app = LocalContext.current.applicationContext as PilssApplication
    val store = app.container.notificationSettings
    val masterOn by store.notificationsEnabled.collectAsState()
    val soundOn by store.soundEnabled.collectAsState()
    val categoriesTick by store.categoriesVersion.collectAsState()
    val scheme = MaterialTheme.colorScheme

    val context = LocalContext.current
    var permissionTick by remember { mutableStateOf(0) }
    val systemGranted = remember(permissionTick) {
        hasSystemNotificationPermission(context)
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        permissionTick += 1
    }

    TarisCard(paddingDp = 20f) {
        TarisSwitchRow(
            label = "Notifications",
            description = "Master switch for every TARIS notice",
            checked = masterOn,
            onCheckedChange = { store.setNotificationsEnabled(it) }
        )
        TarisSwitchRow(
            label = "Notification sound",
            checked = soundOn,
            onCheckedChange = { store.setSoundEnabled(it) },
            enabled = masterOn
        )
        NoticeCategory.entries.forEach { category ->
            key(category) {
                // Re-read on every categoriesVersion tick (store is the
                // source of truth; this key + tick force recomposition).
                val tick = categoriesTick
                TarisSwitchRow(
                    label = category.label,
                    checked = store.isCategoryEnabled(category),
                    onCheckedChange = { store.setCategoryEnabled(category, it) },
                    enabled = masterOn
                )
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 44.dp)
                    .padding(top = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "System notifications",
                    style = TarisType.body,
                    color = scheme.onSurface
                )
                if (systemGranted) {
                    Text(
                        text = "ON",
                        style = TarisType.label,
                        color = TarisColors.current.success
                    )
                } else {
                    TarisKitChipButton(
                        text = "ENABLE",
                        onClick = {
                            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        },
                        variant = TarisButtonVariant.SOFT
                    )
                }
            }
        }
    }

    Spacer(modifier = Modifier.height(12.dp))
    NotificationCenterCard(masterOn = masterOn, soundOn = soundOn)
}

/** RN notification-center preview card: live/muted dot, real notices. */
@Composable
private fun NotificationCenterCard(masterOn: Boolean, soundOn: Boolean) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val scheme = MaterialTheme.colorScheme
    TarisCard(paddingDp = 20f) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "Notification center",
                style = TarisType.subtitle,
                color = scheme.onSurface
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .background(
                            if (masterOn) TarisColors.current.success else tarisTextDisabled(),
                            CircleShape
                        )
                )
                Text(
                    text = if (masterOn) "LIVE" else "MUTED",
                    style = TarisType.micro,
                    color = scheme.onSurfaceVariant
                )
            }
        }
        Text(
            text = "Fire the real production notices \u2014 banner effect, sound and per-category switches all apply. Toggle a category off above, then fire it here to see the gate work.",
            style = TarisType.caption,
            color = scheme.onSurfaceVariant
        )
        // Wrap row of sm soft preview buttons (real manager notices).
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TarisKitButton(
                    text = "SUCCESS",
                    onClick = {
                        app.container.appNotificationManager.notify(
                            NoticeSeverity.SUCCESS,
                            "Login successful",
                            "Welcome back, shooter. This is how a success notice looks and sounds.",
                            NoticeCategory.LOGIN_SECURITY
                        )
                    },
                    size = TarisButtonSize.SM,
                    variant = TarisButtonVariant.SOFT,
                    icon = Icons.Rounded.CheckCircle,
                    block = false
                )
                TarisKitButton(
                    text = "ERROR",
                    onClick = {
                        app.container.appNotificationManager.notify(
                            NoticeSeverity.ERROR,
                            "Login failed",
                            "Invalid username or password. This is how an error notice looks and sounds.",
                            NoticeCategory.LOGIN_SECURITY
                        )
                    },
                    size = TarisButtonSize.SM,
                    variant = TarisButtonVariant.SOFT,
                    icon = Icons.Rounded.ErrorOutline,
                    block = false
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TarisKitButton(
                    text = "WARNING",
                    onClick = {
                        app.container.appNotificationManager.notify(
                            NoticeSeverity.WARNING,
                            "TARIS workstation disconnected",
                            "Warning notices ride the Connection category - toggle it off to gate this.",
                            NoticeCategory.CONNECTION
                        )
                    },
                    size = TarisButtonSize.SM,
                    variant = TarisButtonVariant.SOFT,
                    icon = Icons.Rounded.WarningAmber,
                    block = false
                )
                TarisKitButton(
                    text = "INFO",
                    onClick = {
                        app.container.appNotificationManager.notify(
                            NoticeSeverity.INFO,
                            "Round started",
                            "Info notices ride the System category - toggle it off to gate this.",
                            NoticeCategory.SYSTEM
                        )
                    },
                    size = TarisButtonSize.SM,
                    variant = TarisButtonVariant.SOFT,
                    icon = Icons.Rounded.Info,
                    block = false
                )
            }
        }
        Row(
            modifier = Modifier.padding(top = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = if (soundOn) Icons.Rounded.VolumeUp else Icons.Rounded.VolumeOff,
                contentDescription = null,
                tint = if (soundOn) TarisColors.current.success else tarisTextDisabled(),
                modifier = Modifier.size(16.dp)
            )
            Text(
                text = if (soundOn) {
                    "Sound on \u2014 each preview plays its bundled notice tone."
                } else {
                    "Sound muted \u2014 enable \"Notification sound\" above to hear the tones."
                },
                style = TarisType.caption,
                color = scheme.onSurfaceVariant
            )
        }
    }
}

private fun hasSystemNotificationPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
    return ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
    ) == PackageManager.PERMISSION_GRANTED
}

/**
 * SETTINGS tab (Stage 13E RN parity): Appearance theme segmented,
 * notifications + center, connection & pairing item, security item,
 * about item, danger zone with confirm sheet. Order matches RN.
 */
@Composable
fun SettingsContent(
    onUnpair: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: SettingsViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                SettingsViewModel(app.container.pairingStore, app.container.configStore)
            }
        }
    )
    val state by viewModel.uiState.collectAsState()
    var confirmUnpair by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme

    val themeStore = app.container.themePreferenceStore
    val themeMode by themeStore.mode.collectAsState()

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
            TarisSection(title = "Appearance", topPaddingDp = 4f)
            TarisCard(paddingDp = 20f) {
                Text(
                    text = "Theme",
                    style = TarisType.subtitle,
                    color = scheme.onSurface
                )
                Text(
                    text = "Dark uses a true black AMOLED background. System follows this device's setting.",
                    style = TarisType.caption,
                    color = scheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(12.dp))
                TarisSegmented(
                    options = ThemeMode.entries.map { it.label },
                    selectedIndex = ThemeMode.entries.indexOf(themeMode).coerceAtLeast(0),
                    onSelect = { index ->
                        ThemeMode.entries.getOrNull(index)?.let { themeStore.set(it) }
                    }
                )
            }

            TarisSection(title = "Notifications")
            NotificationsSection()

            TarisSection(title = "Connection & pairing")
            TarisListItem(
                icon = Icons.Rounded.Lan,
                tone = TarisTone.PRIMARY,
                title = "Workstation",
                subtitle = state.workstation ?: state.manualWorkstation ?: "not paired",
                trailing = if (state.paired) {
                    {
                        Text(
                            text = "RE-PAIR",
                            style = TarisType.label,
                            color = scheme.primary
                        )
                    }
                } else {
                    {
                        Text(
                            text = "NOT PAIRED",
                            style = TarisType.micro,
                            color = tarisTextDisabled()
                        )
                    }
                }
            )

            TarisSection(title = "Security")
            TarisListItem(
                icon = Icons.Rounded.VerifiedUser,
                tone = TarisTone.PRIMARY,
                title = "Session token: Keystore-backed",
                subtitle = "Credentials are never stored on this device."
            )

            TarisSection(title = "About")
            TarisListItem(
                icon = Icons.Rounded.GpsFixed,
                tone = TarisTone.PRIMARY,
                title = "TARIS",
                subtitle = "Target Alignment, Registration & Impact Scoring \u00b7 Version ${state.appVersion}"
            )

            // Danger zone header in offline tone (RN).
            Text(
                text = "DANGER ZONE",
                style = TarisType.overline,
                color = TarisColors.current.error,
                modifier = Modifier.padding(top = 24.dp, bottom = 12.dp)
            )
            TarisKitButton(
                text = "UNPAIR WORKSTATION",
                onClick = { confirmUnpair = true },
                variant = TarisButtonVariant.OUTLINE,
                size = TarisButtonSize.MD,
                icon = Icons.Rounded.LinkOff,
                block = true
            )
        }
    }

    TarisConfirmSheet(
        show = confirmUnpair,
        onDismiss = { confirmUnpair = false },
        title = "Unpair from this workstation?",
        message = "The local pairing will be removed. You will need a new QR code to pair again.",
        confirmLabel = "UNPAIR",
        onConfirm = {
            confirmUnpair = false
            onUnpair()
        },
        icon = Icons.Rounded.WarningAmber,
        danger = true
    )
}

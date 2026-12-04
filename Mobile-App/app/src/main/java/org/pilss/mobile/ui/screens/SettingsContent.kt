package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.Switch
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
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.ThemeMode
import org.pilss.mobile.ui.notify.NoticeCategory

data class SettingsUiState(
    val workstation: String? = null,
    val paired: Boolean = false,
    val appVersion: String = PILSS_APP_VERSION
)

class SettingsViewModel(
    pairingStore: org.pilss.mobile.data.local.PairingStore
) : ViewModel() {

    private val pairedInfo = pairingStore.loadPaired()
    private val pairedFlag =
        kotlinx.coroutines.flow.MutableStateFlow(pairedInfo != null)

    val uiState: StateFlow<SettingsUiState> = combine(
        pairedFlag
    ) { flags ->
        SettingsUiState(
            workstation = pairedInfo?.let { "${it.host}:${it.port}" },
            paired = flags[0]
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, SettingsUiState())
}

/**
 * NOTIFICATIONS section: master switch, sound switch, per-category
 * switches, and (API 33+) the system-tray permission row. In-app banners
 * and sounds keep working when system permission is denied — that only
 * gates the tray.
 */
@Composable
private fun NotificationsSection() {
    val app = LocalContext.current.applicationContext as PilssApplication
    val store = app.container.notificationSettings
    val masterOn by store.notificationsEnabled.collectAsState()
    val soundOn by store.soundEnabled.collectAsState()
    // Re-read per-category flags whenever any of them flips.
    val categoriesTick by store.categoriesVersion.collectAsState()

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

    PilssCard {
        NotificationSwitchRow(
            label = "Notifications",
            checked = masterOn,
            onChange = { store.setNotificationsEnabled(it) }
        )
        NotificationSwitchRow(
            label = "Notification sound",
            checked = soundOn,
            onChange = { store.setSoundEnabled(it) }
        )
        NoticeCategory.entries.forEach { category ->
            key(category) {
                NotificationSwitchRow(
                    label = category.label,
                    checked = store.isCategoryEnabled(category),
                    onChange = { store.setCategoryEnabled(category, it) }
                )
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "System notifications",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (systemGranted) {
                    Text(
                        text = "ON",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    PilssSecondaryButton(
                        text = "ENABLE",
                        onClick = {
                            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    )
                }
            }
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

@Composable
private fun NotificationSwitchRow(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        Switch(checked = checked, onCheckedChange = onChange)
    }
}
/**
 * SETTINGS tab (Stage 7): real workstation/pairing state (read-only here —
 * pairing management lives in the Connect flow), app version, and the
 * destructive local UNPAIR action with confirmation. No token/secret
 * management exists client-side by design.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsContent(
    onUnpair: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: SettingsViewModel = viewModel(
        factory = viewModelFactory {
            initializer { SettingsViewModel(app.container.pairingStore) }
        }
    )
    val state by viewModel.uiState.collectAsState()
    var confirmUnpair by remember { mutableStateOf(false) }

    val themeStore = app.container.themePreferenceStore
    val themeMode by themeStore.mode.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
    ) {
        PilssSectionHeader(text = "Appearance")
        PilssCard {
            Text(
                text = "Theme",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = "Dark uses a true black AMOLED background. " +
                    "System follows this device\u2019s setting.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(PilssSpacing.mdSm))
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                ThemeMode.entries.forEachIndexed { index, mode ->
                    SegmentedButton(
                        selected = themeMode == mode,
                        onClick = { themeStore.set(mode) },
                        shape = SegmentedButtonDefaults.itemShape(
                            index = index,
                            count = ThemeMode.entries.size
                        ),
                        label = { Text(mode.label) }
                    )
                }
            }
        }

        PilssSectionHeader(text = "Notifications")
        NotificationsSection()

        PilssSectionHeader(text = "Connection")
        PilssCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Workstation",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = state.workstation ?: "not paired",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssSectionHeader(text = "Pairing")
        PilssCard {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (state.paired) "PAIRED" else "NOT PAIRED",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "RE-PAIR VIA QR",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssSectionHeader(text = "Security")
        PilssCard {
            Text(
                text = "Session token: Android Keystore-backed storage",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = "Credentials are never stored on this device.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        PilssSectionHeader(text = "Danger zone")
        if (confirmUnpair) {
            PilssCard {
                Text(
                    text = "Unpair from this workstation?",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "The local pairing will be removed. You will need " +
                        "a new QR code to pair again.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(PilssSpacing.md)
                ) {
                    PilssSecondaryButton(
                        text = "CANCEL",
                        onClick = { confirmUnpair = false },
                        modifier = Modifier.weight(1f)
                    )
                    org.pilss.mobile.ui.components.PilssPrimaryButton(
                        text = "UNPAIR",
                        onClick = {
                            confirmUnpair = false
                            onUnpair()
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        } else {
            org.pilss.mobile.ui.components.PilssSecondaryButton(
                text = "UNPAIR WORKSTATION",
                onClick = { confirmUnpair = true },
                modifier = Modifier.fillMaxWidth()
            )
        }

        PilssSectionHeader(text = "About")
        PilssCard {
            Text(
                text = "TARIS · Target Alignment, Registration & Impact Scoring",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = "Version ${state.appVersion}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

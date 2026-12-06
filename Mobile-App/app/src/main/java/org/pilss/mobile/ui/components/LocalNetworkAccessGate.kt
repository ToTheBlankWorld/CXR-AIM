package org.pilss.mobile.ui.components

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import org.pilss.mobile.core.network.LocalNetworkStep
import org.pilss.mobile.core.network.PERMISSION_ACCESS_LOCAL_NETWORK
import org.pilss.mobile.core.network.localNetworkAccessRequiredFor
import org.pilss.mobile.core.network.localNetworkStep
import org.pilss.mobile.ui.theme.PilssSpacing

/**
 * Android 17 local-network protection gate (Stage 4-P).
 *
 * [ensureAccess] runs a user-initiated action immediately when the
 * platform does not gate [LocalNetworkAccessGate.ensureAccess]'s host
 * (or the grant already exists), otherwise requests
 * `ACCESS_LOCAL_NETWORK` first and only proceeds after the user grants
 * it. A denial is never fatal: it surfaces through
 * [LocalNetworkAccessGate.accessDenied] so the screen can show an honest
 * explanation with a Settings escape hatch.
 */
class LocalNetworkAccessGate internal constructor(
    val accessDenied: Boolean,
    private val ensure: (host: String?, action: () -> Unit) -> Unit,
    val dismissDenied: () -> Unit
) {
    /** Ensures access to [host] (null = destination not known yet). */
    fun ensureAccess(host: String?, action: () -> Unit) = ensure(host, action)
}

/** Remembers the gate (and any in-flight permission request) for a screen. */
@Composable
fun rememberLocalNetworkAccessGate(): LocalNetworkAccessGate {
    val context = LocalContext.current
    var accessDenied by remember { mutableStateOf(false) }
    var pendingAction by remember { mutableStateOf<(() -> Unit)?>(null) }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val action = pendingAction
        pendingAction = null
        if (granted) {
            accessDenied = false
            // The action the user originally asked for is resumed exactly
            // once, after the grant — never silently replayed otherwise.
            action?.invoke()
        } else {
            accessDenied = true
        }
    }
    return remember(context, permissionLauncher, accessDenied) {
        LocalNetworkAccessGate(
            accessDenied = accessDenied,
            ensure = { host, action ->
                val required = localNetworkAccessRequiredFor(
                    host,
                    Build.VERSION.SDK_INT,
                    context.applicationInfo.targetSdkVersion
                )
                val granted = !required || ContextCompat.checkSelfPermission(
                    context,
                    PERMISSION_ACCESS_LOCAL_NETWORK
                ) == PackageManager.PERMISSION_GRANTED
                when (localNetworkStep(required, granted)) {
                    LocalNetworkStep.PROCEED -> action()
                    LocalNetworkStep.REQUEST_PERMISSION -> {
                        pendingAction = action
                        accessDenied = false
                        permissionLauncher.launch(PERMISSION_ACCESS_LOCAL_NETWORK)
                    }
                }
            },
            dismissDenied = { accessDenied = false }
        )
    }
}

/**
 * Shown after a local-network permission denial (and while the user has
 * not retried). Explains why TARIS needs the grant and offers the system
 * Settings path for a "don't ask again" denial.
 */
@Composable
fun LocalNetworkDeniedNotice(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    org.pilss.mobile.ui.kit.TarisListItem(
        icon = Icons.Rounded.WarningAmber,
        tone = org.pilss.mobile.ui.kit.TarisTone.OFFLINE,
        title = "LOCAL NETWORK ACCESS BLOCKED",
        subtitle = "TARIS reaches your workstation directly on your network. " +
            "Android only allows that after you grant the nearby-devices " +
            "(local network) permission \u2014 try the action again to be asked, " +
            "or enable it for TARIS in Android Settings.",
        modifier = modifier,
        trailing = {
            org.pilss.mobile.ui.kit.TarisKitChipButton(
                text = "SETTINGS",
                onClick = { openAppDetailsSettings(context) },
                variant = org.pilss.mobile.ui.kit.TarisButtonVariant.SOFT
            )
        },
        onClick = onDismiss
    )
}

private fun openAppDetailsSettings(context: Context) {
    context.startActivity(
        Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", context.packageName, null)
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}

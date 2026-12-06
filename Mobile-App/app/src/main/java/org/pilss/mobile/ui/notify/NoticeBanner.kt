package org.pilss.mobile.ui.notify

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.kit.TarisKitTokens
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisTextDisabled
import org.pilss.mobile.ui.kit.tarisToneColor
import org.pilss.mobile.ui.kit.tarisToneSoft

/**
 * RN UIToastStack parity (Stage 13B): stacked (≤3) r24 surface cards
 * at the top with a soft shadow, 40dp tone icon tile, semi title +
 * caption message, close affordance, tap-anywhere dismiss.
 * Deeper cards shrink 4% per level. Enter slides up 280ms emphasized;
 * exit fades 150ms. Each card auto-dismisses after 4.5s (host-side
 * timer, manager stays timer-free). Hosted once above the nav graph.
 */
@Composable
fun TarisToastHost(
    manager: AppNotificationManager,
    modifier: Modifier = Modifier
) {
    val notices by manager.notices.collectAsState()
    Column(
        modifier = modifier
            .fillMaxWidth()
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(horizontal = 16.dp)
            .padding(top = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        notices.take(3).forEachIndexed { index, notice ->
            AnimatedVisibility(
                visible = true,
                enter = slideInVertically(
                    animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized),
                    initialOffsetY = { -it / 2 }
                ) + fadeIn(tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized)),
                exit = fadeOut(tween(PilssMotion.FAST, easing = PilssMotion.EasingExit))
            ) {
                TarisToastCard(
                    notice = notice,
                    onDismiss = { manager.dismiss(notice.id) },
                    modifier = Modifier.graphicsLayer {
                        val s = TarisKitTokens.toastScale(index)
                        scaleX = s
                        scaleY = s
                    }
                )
            }
        }
    }
}

/** Back-compat entry point (renamed host is [TarisToastHost]). */
@Composable
fun NoticeBannerHost(
    manager: AppNotificationManager,
    modifier: Modifier = Modifier
) {
    TarisToastHost(manager = manager, modifier = modifier)
}

@Composable
private fun TarisToastCard(
    notice: AppNotice,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    LaunchedEffect(notice.id) {
        delay(TOAST_MILLIS)
        onDismiss()
    }
    val scheme = MaterialTheme.colorScheme
    val (icon, tone) = when (notice.severity) {
        NoticeSeverity.SUCCESS -> Icons.Rounded.CheckCircle to TarisTone.ONLINE
        NoticeSeverity.ERROR -> Icons.Rounded.ErrorOutline to TarisTone.OFFLINE
        NoticeSeverity.WARNING -> Icons.Rounded.WarningAmber to TarisTone.STALE
        NoticeSeverity.INFO -> Icons.Rounded.Info to TarisTone.PRIMARY
    }
    val shape = RoundedCornerShape(24.dp)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .shadow(
                elevation = 8.dp,
                shape = shape,
                clip = false,
                ambientColor = Color.Black.copy(alpha = 0.20f),
                spotColor = Color.Black.copy(alpha = 0.20f)
            )
            .clip(shape)
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, shape)
            .clickable(role = Role.Button, onClick = onDismiss)
            .semantics { contentDescription = "${notice.title}. ${notice.message}" }
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(tarisToneSoft(tone)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = tarisToneColor(tone),
                modifier = Modifier.size(22.dp)
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = notice.title,
                style = TarisType.bodySmSemi,
                color = scheme.onSurface,
                maxLines = 2
            )
            Text(
                text = notice.message,
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                maxLines = 2
            )
        }
        IconButton(
            onClick = onDismiss,
            modifier = Modifier.size(36.dp)
        ) {
            Icon(
                imageVector = Icons.Rounded.Close,
                contentDescription = "Dismiss notification",
                tint = tarisTextDisabled(),
                modifier = Modifier.size(18.dp)
            )
        }
    }
}

private const val TOAST_MILLIS = 4500L

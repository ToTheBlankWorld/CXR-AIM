package org.pilss.mobile.ui.notify

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing

/**
 * Top banner surface for [AppNotice]s. Theme-aware (no hardcoded
 * black/white), non-blocking, auto-dismissing, screen-reader announced.
 * Hosted once above the navigation graph so every screen shares it.
 */
@Composable
fun NoticeBannerHost(
    manager: AppNotificationManager,
    modifier: Modifier = Modifier
) {
    val notice by manager.current.collectAsState()

    LaunchedEffect(notice?.id) {
        if (notice != null) {
            delay(BANNER_MILLIS)
            manager.dismissCurrent()
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(
                start = PilssSpacing.screenPadding,
                end = PilssSpacing.screenPadding,
                top = PilssSpacing.md
            ),
        contentAlignment = Alignment.TopCenter
    ) {
        AnimatedVisibility(
            visible = notice != null,
            enter = slideInVertically(initialOffsetY = { -it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { -it }) + fadeOut()
        ) {
            val item = notice
            if (item != null) {
                NoticeCard(notice = item, onDismiss = { manager.dismissCurrent() })
            }
        }
    }
}

@Composable
private fun NoticeCard(
    notice: AppNotice,
    onDismiss: () -> Unit
) {
    val (icon, tint) = when (notice.severity) {
        NoticeSeverity.SUCCESS -> Icons.Rounded.CheckCircle to MaterialTheme.colorScheme.secondary
        NoticeSeverity.ERROR -> Icons.Rounded.ErrorOutline to MaterialTheme.colorScheme.error
        NoticeSeverity.WARNING -> Icons.Rounded.WarningAmber to MaterialTheme.colorScheme.tertiary
        NoticeSeverity.INFO -> Icons.Rounded.Info to MaterialTheme.colorScheme.primary
    }
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .semantics { contentDescription = "${notice.title}. ${notice.message}" }
            .clickable(onClick = onDismiss),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = PilssDimens.elevationRaised)
    ) {
        Row(
            modifier = Modifier.padding(
                horizontal = PilssSpacing.cardPadding,
                vertical = PilssSpacing.mdSm
            ),
            horizontalArrangement = Arrangement.spacedBy(PilssSpacing.md),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(PilssDimens.navIconSize),
                tint = tint
            )
            Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)) {
                Text(
                    text = notice.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = notice.message,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

private const val BANNER_MILLIS = 4500L

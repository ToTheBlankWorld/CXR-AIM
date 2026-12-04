package org.pilss.mobile.ui.components

import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.ui.animation.PilssMotion
import androidx.compose.ui.graphics.Color
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssStatusColors

/**
 * Stage 10 shared premium components. Status is ALWAYS color + text label
 * (accessibility rule); every dimension/color comes from the theme tokens.
 */

// ---------------------------------------------------------------------------
// Command header
// ---------------------------------------------------------------------------

/**
 * Compact command header: role/system title, technical subtitle, and an
 * authoritative status line (color + text, never color alone).
 */
@Composable
fun PilssCommandHeader(
    title: String,
    subtitle: String,
    statusText: String,
    statusOnline: Boolean,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = PilssSpacing.screenPadding, vertical = PilssSpacing.sm),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column {
            Text(
                text = title,
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(PilssSpacing.xs),
            modifier = Modifier.semantics {
                contentDescription = "$subtitle: $statusText"
            }
        ) {
            Box(
                modifier = Modifier
                    .size(PilssDimens.statusDot)
                    .clip(CircleShape)
                    .background(if (statusOnline) PilssStatusColors.online else PilssStatusColors.offline)
            )
            Text(
                text = statusText.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = if (statusOnline) PilssStatusColors.online else PilssStatusColors.offline
            )
        }
    }
}

// ---------------------------------------------------------------------------
// Realtime status badge (authoritative RealtimeState presentation)
// ---------------------------------------------------------------------------

/** Presentation mapping from the authoritative [RealtimeState]. */
data class RealtimeStatusPresentation(
    val label: String,
    val online: Boolean,
    val pending: Boolean
)

/**
 * Maps the authoritative realtime state to presentation values. Pure
 * function (unit-tested) — the UI must never show live when the socket is
 * actually disconnected. Status words are lowercase by design.
 */
fun presentRealtimeState(state: RealtimeState): RealtimeStatusPresentation = when (state) {
    RealtimeState.CONNECTED ->
        RealtimeStatusPresentation("live", online = true, pending = false)
    RealtimeState.CONNECTING ->
        RealtimeStatusPresentation("connecting", online = false, pending = true)
    RealtimeState.RECONNECTING ->
        RealtimeStatusPresentation("reconnecting", online = false, pending = true)
    RealtimeState.DISCONNECTED ->
        RealtimeStatusPresentation("offline", online = false, pending = true)
    RealtimeState.AUTH_FAILED ->
        RealtimeStatusPresentation("auth failed", online = false, pending = false)
    RealtimeState.FORBIDDEN ->
        RealtimeStatusPresentation("access restricted", online = false, pending = false)
    RealtimeState.DEVICE_REVOKED ->
        RealtimeStatusPresentation("device revoked", online = false, pending = false)
    RealtimeState.SERVER_UNAVAILABLE ->
        RealtimeStatusPresentation("server unavailable", online = false, pending = true)
    RealtimeState.CLOSED ->
        RealtimeStatusPresentation("closed", online = false, pending = false)
}

@Composable
fun RealtimeStatusBadge(state: RealtimeState, modifier: Modifier = Modifier) {
    val presentation = presentRealtimeState(state)
    val color = when {
        presentation.online -> PilssStatusColors.online
        presentation.pending -> PilssStatusColors.connecting
        else -> PilssStatusColors.offline
    }
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(PilssDimens.cornerChip))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .padding(horizontal = PilssSpacing.sm, vertical = 3.dp)
            .semantics { contentDescription = "Realtime status: ${presentation.label}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
    ) {
        Box(
            modifier = Modifier
                .size(PilssDimens.statusDot - 2.dp)
                .clip(CircleShape)
                .background(color)
        )
        Text(
            text = presentation.label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

// ---------------------------------------------------------------------------
// Animated counter (subtle; animates only when the value changes)
// ---------------------------------------------------------------------------

@Composable
fun AnimatedCounter(
    value: Int,
    modifier: Modifier = Modifier,
    style: androidx.compose.ui.text.TextStyle = MaterialTheme.typography.titleLarge,
    color: Color = MaterialTheme.colorScheme.primary
) {
    val animated by animateIntAsState(
        targetValue = value,
        animationSpec = tween(PilssMotion.NORMAL),
        label = "counter"
    )
    Text(
        text = animated.toString(),
        style = style,
        color = color,
        modifier = modifier.semantics { contentDescription = "Count: $value" }
    )
}

// ---------------------------------------------------------------------------
// Skeleton loading rows (shimmer-free; subtle opacity pulse, stops on load)
// ---------------------------------------------------------------------------

@Composable
fun PilssSkeletonRows(rows: Int = 3, modifier: Modifier = Modifier) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { visible = true }
    val alpha = androidx.compose.animation.core.animateFloatAsState(
        targetValue = if (visible) 0.35f else 0.15f,
        animationSpec = tween(PilssMotion.SLOW),
        label = "skeleton-alpha"
    )
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        repeat(rows.coerceIn(1, 8)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(PilssDimens.skeletonRowHeight)
                    .clip(RoundedCornerShape(PilssDimens.cornerCard))
                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = alpha.value))
            )
        }
    }
}

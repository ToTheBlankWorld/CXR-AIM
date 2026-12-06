package org.pilss.mobile.ui.components

import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.graphics.luminance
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
    // RN parity (Stage 13B): no internal padding (the screen owns it),
    // top-aligned, status word in labelLarge textPrimary — the dot
    // carries the color, the word stays neutral.
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top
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
            horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm),
            modifier = Modifier
                .padding(top = 2.dp)
                .semantics {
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
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onBackground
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
            .padding(horizontal = 10.dp, vertical = 6.dp)
            .semantics { contentDescription = "Realtime status: ${presentation.label}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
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
    // RN parity (Stage 13B): a 160dp sheen sweeps each row (-160 -> 180
    // of row width), staggered 90ms per row, repeating every 840ms.
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminanceCompat()
    val sheenStart = scheme.primary.copy(alpha = if (dark) 0.10f else 0.08f)
    val sheenMid = scheme.primary.copy(alpha = if (dark) 0.02f else 0.02f)
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        repeat(rows.coerceIn(1, 8)) { index ->
            val transition = androidx.compose.animation.core.rememberInfiniteTransition(label = "skeleton-$index")
            val sweep by transition.animateFloat(
                initialValue = -160f,
                targetValue = 180f,
                animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                    animation = tween(durationMillis = 840, delayMillis = index * 90, easing = PilssMotion.EasingStandard),
                    repeatMode = androidx.compose.animation.core.RepeatMode.Restart
                ),
                label = "skeletonSweep"
            )
            BoxWithConstraintsShimmer(
                sweepPx = sweep,
                baseColor = scheme.surfaceVariant,
                sheenStart = sheenStart,
                sheenMid = sheenMid
            )
        }
    }
}

@Composable
private fun BoxWithConstraintsShimmer(
    sweepPx: Float,
    baseColor: Color,
    sheenStart: Color,
    sheenMid: Color
) {
    androidx.compose.foundation.layout.BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .height(PilssDimens.skeletonRowHeight)
            .clip(RoundedCornerShape(PilssDimens.cornerCard))
            .background(baseColor)
    ) {
        val rowWidth = constraints.maxWidth.toFloat()
        val left = rowWidth * sweepPx / 100f
        Box(
            modifier = Modifier
                .offset(x = with(androidx.compose.ui.platform.LocalDensity.current) { left.toDp() })
                .width(160.dp)
                .height(PilssDimens.skeletonRowHeight)
                .background(
                    brush = androidx.compose.ui.graphics.Brush.horizontalGradient(
                        0f to Color.Transparent,
                        0.3f to sheenStart,
                        0.6f to sheenMid,
                        1f to Color.Transparent
                    )
                )
        )
    }
}

private fun androidx.compose.ui.graphics.Color.luminanceCompat(): Boolean = luminance() > 0.5f

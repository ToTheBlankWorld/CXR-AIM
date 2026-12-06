package org.pilss.mobile.ui.components

import androidx.compose.animation.core.EaseInOut
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.theme.DarkTextDisabled
import org.pilss.mobile.ui.theme.LightTextDisabled
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.TarisColors

/** Status semantics shared by indicators and badges. */
enum class PilssStatus { ONLINE, CONNECTING, OFFLINE, WARNING, PENDING }

/**
 * Semantic status colors (Stage 13B RN parity): online→success,
 * connecting→info blue, offline→error, warning→stale amber,
 * pending→textDisabled. Connecting is NEVER amber — amber is
 * reserved for stale/warning.
 */
@Composable
fun PilssStatus.color(): Color {
    val semantics = TarisColors.current
    val scheme = MaterialTheme.colorScheme
    return when (this) {
        PilssStatus.ONLINE -> semantics.success
        PilssStatus.CONNECTING -> semantics.info
        PilssStatus.OFFLINE -> semantics.error
        PilssStatus.WARNING -> semantics.warning
        PilssStatus.PENDING ->
            if (scheme.background.luminance() <= 0.5f) DarkTextDisabled else LightTextDisabled
    }
}

/** Whether this status pulses (RN: ONLINE/CONNECTING dots breathe). */
fun PilssStatus.pulses(): Boolean = this == PilssStatus.ONLINE || this == PilssStatus.CONNECTING

/**
 * Dot + label status line. The status word is always full lowercase
 * ("CONNECTION online") — never mixed case like "oNLINE". Accessibility:
 * the status is conveyed by both color and text label, and exposed as a
 * single content description. Dot is 8dp by default (10dp when
 * [large]); ONLINE/CONNECTING dots pulse opacity 1↔0.45 over 420ms.
 */
@Composable
fun PilssStatusIndicator(
    label: String,
    status: PilssStatus,
    modifier: Modifier = Modifier,
    large: Boolean = false
) {
    val dotColor = status.color()
    val pulseAlpha = if (status.pulses()) {
        val transition = rememberInfiniteTransition(label = "statusPulse")
        transition.animateFloat(
            initialValue = 1f,
            targetValue = 0.45f,
            animationSpec = infiniteRepeatable(
                animation = tween(PilssMotion.SLOW, easing = EaseInOut),
                repeatMode = RepeatMode.Reverse
            ),
            label = "statusPulseAlpha"
        ).value
    } else {
        1f
    }
    Row(
        modifier = modifier.semantics { contentDescription = "$label: ${status.name.lowercase()}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
    ) {
        Box(
            modifier = Modifier
                .size(if (large) 10.dp else PilssDimensStatus.statusDot)
                .background(color = dotColor.copy(alpha = pulseAlpha), shape = CircleShape)
        )
        Text(
            text = "$label ${status.name.lowercase()}",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

/** Compact pill badge, e.g. connection state or "PREVIEW" markers.
 *  The text renders exactly as given (status words: lowercase). */
@Composable
fun PilssConnectionBadge(
    text: String,
    modifier: Modifier = Modifier,
    status: PilssStatus = PilssStatus.PENDING
) {
    Row(
        modifier = modifier
            .background(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(999.dp)
            )
            .padding(horizontal = PilssSpacing.md, vertical = PilssSpacing.xs)
            .semantics { contentDescription = text },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .background(color = status.color(), shape = CircleShape)
        )
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

/** Full-width status row used in dashboard shells. */
@Composable
fun PilssStatusRow(
    label: String,
    status: PilssStatus,
    modifier: Modifier = Modifier,
    large: Boolean = false
) {
    PilssStatusIndicator(label = label, status = status, modifier = modifier.fillMaxWidth(), large = large)
}

private object PilssDimensStatus {
    val statusDot = 8.dp
}

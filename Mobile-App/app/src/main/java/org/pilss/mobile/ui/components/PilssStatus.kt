package org.pilss.mobile.ui.components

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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.PilssSpacing

/** Status semantics shared by indicators and badges. */
enum class PilssStatus { ONLINE, CONNECTING, OFFLINE, WARNING, PENDING }

@Composable
fun PilssStatus.color(): Color = when (this) {
    PilssStatus.ONLINE -> MaterialTheme.colorScheme.secondary
    // In-flight work (checking, pairing) reads amber — same signal as the
    // PILSS web workstation status.
    PilssStatus.CONNECTING -> MaterialTheme.colorScheme.tertiary
    PilssStatus.OFFLINE -> MaterialTheme.colorScheme.error
    PilssStatus.WARNING -> MaterialTheme.colorScheme.tertiary
    PilssStatus.PENDING -> MaterialTheme.colorScheme.onSurfaceVariant
}

/**
 * Dot + label status line. The status word is always full lowercase
 * ("CONNECTION online") — never mixed case like "oNLINE". Accessibility:
 * the status is conveyed by both color and text label, and exposed as a
 * single content description.
 */
@Composable
fun PilssStatusIndicator(
    label: String,
    status: PilssStatus,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier.semantics { contentDescription = "$label: ${status.name.lowercase()}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .background(color = status.color(), shape = CircleShape)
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
    modifier: Modifier = Modifier
) {
    PilssStatusIndicator(label = label, status = status, modifier = modifier.fillMaxWidth())
}

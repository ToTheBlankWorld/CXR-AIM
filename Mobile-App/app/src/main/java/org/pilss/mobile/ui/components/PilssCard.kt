package org.pilss.mobile.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing

/**
 * PILSS surface cards (Stage 13B RN parity). [PilssCard] is the generic
 * container: r12, hairline outlineVariant border, soft shadow
 * (#191919 light / black dark at 6% alpha), and the solid primary
 * left accent line (2dp, full height, inset one hairline — pass
 * [noAccent] to drop it). [PilssMetricCard] renders a labeled
 * technical metric (uppercase label over a monospace value, with the
 * supporting text below the value).
 */
@Composable
fun PilssCard(
    modifier: Modifier = Modifier,
    noAccent: Boolean = false,
    content: @Composable () -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val shadowColor = if (dark) Color.Black.copy(alpha = 0.06f) else Color(0xFF191919).copy(alpha = 0.06f)
    val cardShape = RoundedCornerShape(PilssDimens.cornerCard)
    Card(
        modifier = modifier
            .fillMaxWidth()
            .shadow(
                elevation = PilssDimens.elevationCard + 1.dp,
                shape = cardShape,
                clip = false,
                ambientColor = shadowColor,
                spotColor = shadowColor
            ),
        shape = cardShape,
        colors = CardDefaults.cardColors(
            containerColor = scheme.surface,
            contentColor = scheme.onSurface
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
        border = BorderStroke(PilssDimens.borderHairline, scheme.outlineVariant)
    ) {
        // Left accent line — the instrumentation-panel signature. Geometry
        // rules so it never reads as a broken border: it sits one hairline
        // inside the card border (no doubled edge), spans the full card
        // height (intrinsic row — same cap on short and tall cards), and
        // its start corners follow the card radius (no square protrusion
        // past the rounded container).
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min)
        ) {
            if (!noAccent) {
                Box(modifier = Modifier.width(PilssDimens.borderHairline))
                Box(
                    modifier = Modifier
                        .width(PilssDimens.accentLineWidth)
                        .fillMaxHeight()
                        .clip(
                            RoundedCornerShape(
                                topStart = PilssDimens.cornerCard,
                                bottomStart = PilssDimens.cornerCard
                            )
                        )
                        .background(scheme.primary)
                )
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(PilssSpacing.cardPadding),
                verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
            ) {
                content()
            }
        }
    }
}

@Composable
fun PilssMetricCard(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    accent: Color = MaterialTheme.colorScheme.primary
) {
    val description = "$label: $value" + (supportingText?.let { ", $it" } ?: "")
    PilssCard(
        modifier = modifier.semantics { contentDescription = description }
    ) {
        Text(
            text = label.uppercase(),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)) {
            Text(
                text = value,
                style = org.pilss.mobile.ui.theme.PilssTextStyles.MetricMedium,
                color = accent
            )
            if (supportingText != null) {
                Text(
                    text = supportingText,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

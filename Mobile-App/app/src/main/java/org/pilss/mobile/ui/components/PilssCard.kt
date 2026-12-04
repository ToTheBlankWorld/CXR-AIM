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
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * PILSS surface cards. [PilssCard] is the generic container;
 * [PilssMetricCard] renders a labeled technical metric
 * (uppercase label over a monospace value).
 */
@Composable
fun PilssCard(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(PilssDimens.cornerCard),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = MaterialTheme.colorScheme.onSurface
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = PilssDimens.elevationCard),
        border = BorderStroke(PilssDimens.borderHairline, MaterialTheme.colorScheme.outlineVariant)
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
                    .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.55f))
            )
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
        Row(
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
        ) {
            Text(
                text = value,
                style = PilssTextStyles.MetricMedium,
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

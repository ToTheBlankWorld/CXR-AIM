package org.pilss.mobile.ui.kit

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.animation.PilssMotion
import kotlin.math.roundToInt

/**
 * RN UISegmented parity (Stage 13B): r16 surface-2 container with
 * outline-soft border and 4dp padding; a primary r12 indicator
 * (inset 4, width 100/n%) glides on the snap spring; active label on
 * onPrimary, inactive on text-lo. Total height ≈ 50dp.
 */
@Composable
fun TarisSegmented(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    val count = options.size.coerceAtLeast(1)
    val density = LocalDensity.current

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceVariant)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(16.dp))
            .height(50.dp)
    ) {
        val totalWidthDp = constraints.maxWidth.toFloat() / density.density
        val innerWidthDp = totalWidthDp - 8f
        val segmentWidthDp = innerWidthDp / count
        val segmentWidthPx = with(density) { segmentWidthDp.dp.toPx() }
        val indicatorX by animateFloatAsState(
            targetValue = selectedIndex.coerceIn(0, count - 1) * segmentWidthPx,
            animationSpec = PilssMotion.springSnapRn(),
            label = "segmentedIndicator"
        )
        Box(
            modifier = Modifier
                .offset { IntOffset(indicatorX.roundToInt() + with(density) { 4.dp.toPx() }.roundToInt(), with(density) { 4.dp.toPx() }.roundToInt()) }
                .height(42.dp)
                .width(segmentWidthDp.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.primary)
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(50.dp)
                .padding(4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            options.forEachIndexed { index, option ->
                val isSelected = index == selectedIndex
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(42.dp)
                        .clickable(role = Role.Tab) { onSelect(index) }
                        .semantics {
                            role = Role.Tab
                            selected = isSelected
                            contentDescription = option
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = option,
                        style = TarisType.label,
                        color = if (isSelected) scheme.onPrimary else scheme.onSurfaceVariant,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

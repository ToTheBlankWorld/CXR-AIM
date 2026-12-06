package org.pilss.mobile.ui.liquid

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.clickable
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
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.kyant.backdrop.backdrops.LayerBackdrop
import org.pilss.mobile.ui.components.PilssNavDestination
import org.pilss.mobile.ui.components.rememberPilssHaptics
import org.pilss.mobile.ui.theme.PilssDimens
import kotlin.math.abs
import kotlin.math.roundToInt

/** Pure dock math — unit-tested without a device. */
object TarisDockSpec {
    /** Floating dock height (inside the 72dp RN bar budget with its margins). */
    val dockHeightDp = 64f

    /** Horizontal padding inside the glass capsule. */
    val innerPaddingDp = 6f

    /** Liquid stretch: indicator scaleX grows with travel velocity, capped. */
    fun stretchScale(velocityPxPerSec: Float): Float {
        val raw = abs(velocityPxPerSec) / 2600f
        return 1f + raw.coerceIn(0f, 0.38f)
    }

    /** Equal item width for a dock of [count] items. */
    fun itemWidthDp(totalWidthDp: Float, count: Int): Float {
        if (count <= 0) return 0f
        return ((totalWidthDp - innerPaddingDp * 2f) / count).coerceAtLeast(0f)
    }

    /** Indicator x offset (dp) for [index]. */
    fun indicatorOffsetDp(index: Int, itemWidthDp: Float): Float = index * itemWidthDp
}

/**
 * TARIS liquid dock — the floating glass bottom navigation (Stage 13).
 *
 * A refracting capsule floats above the content; the selected item
 * rides a brighter glass pill that glides with a spring and stretches
 * with its own velocity, like a droplet of mercury between tabs.
 * Labels are always rendered (state is never color-only), every item
 * is a proper tab role with selected state, and the 48dp touch floor
 * holds on every item.
 *
 * The caller owns placement + window insets: put this in an overlay
 * Box aligned bottom-center and pad scrolling content above it.
 */
@Composable
fun TarisLiquidBottomBar(
    destinations: List<PilssNavDestination>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    backdrop: LayerBackdrop?,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    val haptics = rememberPilssHaptics()
    val density = LocalDensity.current

    var dockWidthPx by remember { mutableStateOf(0) }
    val itemWidthDp = with(density) {
        TarisDockSpec.itemWidthDp(dockWidthPx.toDp().value, destinations.size)
    }
    val itemWidthPx = with(density) { itemWidthDp.dp.toPx() }

    val indicatorX = remember { Animatable(0f) }
    LaunchedEffect(selectedIndex, itemWidthPx) {
        indicatorX.animateTo(
            selectedIndex * itemWidthPx,
            spring(dampingRatio = 0.78f, stiffness = 320f)
        )
    }
    val stretch = TarisDockSpec.stretchScale(indicatorX.velocity)

    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .onSizeChanged { dockWidthPx = it.width }
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(TarisDockSpec.dockHeightDp.dp)
                .tarissGlass(
                    backdrop = backdrop,
                    shape = CircleShape,
                    interactive = false
                )
        ) {
            // Selected pill riding inside the capsule.
            if (itemWidthPx > 0f) {
                Box(
                    modifier = Modifier
                        .offset { IntOffset(indicatorX.value.roundToInt() + with(density) { TarisDockSpec.innerPaddingDp.dp.toPx() }.roundToInt(), 0) }
                        .padding(vertical = TarisDockSpec.innerPaddingDp.dp)
                        .width(itemWidthDp.dp)
                        .height((TarisDockSpec.dockHeightDp - TarisDockSpec.innerPaddingDp * 2f).dp)
                        .graphicsLayer {
                            scaleX = stretch
                            transformOrigin = androidx.compose.ui.graphics.TransformOrigin.Center
                        }
                        .tarissGlass(
                            backdrop = backdrop,
                            shape = CircleShape,
                            film = scheme.primary.copy(alpha = if (scheme.background.luminanceCompat()) 0.16f else 0.20f),
                            interactive = false
                        )
                )
            }

            Row(modifier = Modifier.fillMaxWidth().height(TarisDockSpec.dockHeightDp.dp)) {
                destinations.forEachIndexed { index, destination ->
                    val isSelected = index == selectedIndex
                    val tint by animateColorAsState(
                        targetValue = if (isSelected) scheme.primary else scheme.onSurfaceVariant,
                        animationSpec = spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMedium),
                        label = "dockTint"
                    )
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .height(TarisDockSpec.dockHeightDp.dp)
                            .clickable(role = Role.Tab) {
                                if (!isSelected) haptics.tick()
                                onSelect(index)
                            }
                            .semantics {
                                role = Role.Tab
                                selected = isSelected
                                contentDescription = destination.contentDescription +
                                    if (isSelected) ", selected" else ", not selected"
                            },
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center
                    ) {
                        Icon(
                            imageVector = destination.icon,
                            contentDescription = null,
                            tint = tint,
                            modifier = Modifier.size(PilssDimens.navIconSize)
                        )
                        Text(
                            text = destination.label,
                            style = MaterialTheme.typography.labelSmall,
                            color = tint,
                            maxLines = 1
                        )
                    }
                }
            }
        }
    }
}

private fun androidx.compose.ui.graphics.Color.luminanceCompat(): Boolean =
    luminance() > 0.5f

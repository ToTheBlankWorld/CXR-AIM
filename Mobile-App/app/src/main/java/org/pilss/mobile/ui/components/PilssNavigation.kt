package org.pilss.mobile.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.theme.PilssDimens

/** One bottom-bar destination (role-aware; built by the shell). */
data class PilssNavDestination(
    val key: String,
    val label: String,
    val icon: ImageVector,
    /** Screen-reader name; label + selection state are always announced. */
    val contentDescription: String = label
)

/**
 * Premium native bottom navigation.
 *
 * - Material 3 [NavigationBar] keeps the platform safe-area inset handling,
 *   so the bar never overlaps the gesture navigation area.
 * - Selected item: primary tint + soft primary indicator + subtle 200ms
 *   icon scale; unselected: muted icon and label. No glow, no floating pill.
 * - Every item keeps the 48dp+ touch target the component guarantees, and
 *   the label is always rendered so state is never conveyed by color alone.
 */
@Composable
fun PilssBottomBar(
    destinations: List<PilssNavDestination>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    NavigationBar(
        modifier = modifier,
        containerColor = MaterialTheme.colorScheme.surfaceContainer,
        tonalElevation = 0.dp
    ) {
        destinations.forEachIndexed { index, destination ->
            val isSelected = index == selectedIndex
            val tint by animateColorAsState(
                targetValue = if (isSelected) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
                animationSpec = tween(PilssMotion.FAST),
                label = "navTint"
            )
            val scale by animateFloatAsState(
                targetValue = if (isSelected) 1.08f else 1f,
                animationSpec = tween(PilssMotion.NORMAL),
                label = "navIconScale"
            )

            NavigationBarItem(
                selected = isSelected,
                onClick = { onSelect(index) },
                icon = {
                    Icon(
                        imageVector = destination.icon,
                        contentDescription = null,
                        modifier = Modifier
                            .size(PilssDimens.navIconSize)
                            .graphicsLayer {
                                scaleX = scale
                                scaleY = scale
                            }
                    )
                },
                label = {
                    Text(
                        text = destination.label,
                        style = MaterialTheme.typography.labelSmall,
                        maxLines = 1
                    )
                },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = tint,
                    selectedTextColor = tint,
                    unselectedIconColor = tint,
                    unselectedTextColor = tint,
                    indicatorColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f)
                ),
                modifier = Modifier.semantics {
                    contentDescription = buildString {
                        append(destination.contentDescription)
                        append(if (isSelected) ", selected" else ", not selected")
                    }
                }
            )
        }
    }
}

/** Small trailing icon button used in top bars (theme toggle, refresh…). */
@Composable
fun PilssTopBarActionButton(
    onClick: () -> Unit,
    contentDescription: String,
    icon: ImageVector,
    modifier: Modifier = Modifier
) {
    androidx.compose.material3.IconButton(
        onClick = onClick,
        modifier = modifier,
        colors = androidx.compose.material3.IconButtonDefaults.iconButtonColors(
            contentColor = MaterialTheme.colorScheme.onBackground
        )
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            modifier = Modifier.size(PilssDimens.topBarIconSize)
        )
    }
}

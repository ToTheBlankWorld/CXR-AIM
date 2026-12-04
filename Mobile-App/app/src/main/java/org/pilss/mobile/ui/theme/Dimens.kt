package org.pilss.mobile.ui.theme

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Centralized component dimensions (Stage 10): borders, elevations, corner
 * radii, control heights, and accent treatments. Screens reference these
 * tokens — never raw values — so the visual system stays coherent.
 */
object PilssDimens {
    // Borders
    val borderHairline: Dp = 1.dp
    val borderEmphasized: Dp = 1.5f.dp()

    // Corner radii (cards stay precise, not bubbly): 8 / 12 / 16 language
    val cornerCard: Dp = 12.dp
    val cornerControl: Dp = 8.dp
    val cornerChip: Dp = 6.dp

    // Elevation (restrained depth; borders + layering carry most of it)
    val elevationCard: Dp = 1.dp
    val elevationRaised: Dp = 3.dp

    // Component dimensions
    val buttonHeight: Dp = 52.dp
    val navBarHeight: Dp = 72.dp
    val navIconSize: Dp = 24.dp
    val topBarIconSize: Dp = 22.dp
    val commandHeaderHeight: Dp = 84.dp
    val statusDot: Dp = 8.dp
    val statusDotLarge: Dp = 10.dp
    val accentLineWidth: Dp = 2.dp
    // Registry/audit list cap inside scrollable tabs (bounded, consistent).
    val registryListMaxHeight: Dp = 480.dp
    val skeletonRowHeight: Dp = 52.dp

    // Content width cap for phones/tablets
    val contentMaxWidth: Dp = 600.dp

    private fun Float.dp(): Dp = androidx.compose.ui.unit.Dp(this)
}

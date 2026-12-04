package org.pilss.mobile.ui.theme

import androidx.compose.ui.unit.dp

/**
 * Centralized spacing scale. Screens must not invent raw dp paddings for
 * layout rhythm; use these tokens (one-off glyph/drawable geometry excepted).
 */
object PilssSpacing {
    val xs = 4.dp
    val sm = 8.dp
    val md = 16.dp
    val lg = 24.dp
    val xl = 32.dp
    val xxl = 48.dp

    /** 12dp step — tighter grouping inside cards (label → value rows). */
    val mdSm = 12.dp

    /** Standard horizontal padding for screen content. */
    val screenPadding = 20.dp

    /** Inner padding for cards. */
    val cardPadding = 16.dp

    /** Minimum interactive target (accessibility floor). */
    val minTouchTarget = 48.dp
}

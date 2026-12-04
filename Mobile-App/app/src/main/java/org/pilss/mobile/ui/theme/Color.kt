package org.pilss.mobile.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * TARIS unified palette — the exact shared design language of the Web
 * frontend and the Android app.
 *
 * TARIS LIGHT is warm, clean and navy-led; TARIS DARK is warm, premium
 * and terracotta-led. They are deliberately different personalities of
 * the same brand — never a mechanical inversion.
 *
 * Token parity (WEB LIGHT | ANDROID LIGHT | WEB DARK | ANDROID DARK):
 *
 * | token             | light   | dark    |
 * |-------------------|---------|---------|
 * | background        | #FBF9F6 | #191816 |
 * | surface           | #FFFFFF | #221F1B |
 * | surface-secondary | #F5F1EB | #2A2621 |
 * | text-primary      | #191919 | #F5F2EB |
 * | text-secondary    | #3C3935 | #C4BFB7 |
 * | text-disabled     | #65605A | #858079 |
 * | primary           | #003366 | #E08560 |
 * | primary-hover     | #004080 | #EAA080 |
 * | primary-pressed   | #002244 | #D16A46 |
 * | success           | #15803D | #88B084 |
 * | warning           | #B45309 | #D9A752 |
 * | error             | #B91C1C | #D96D6D |
 * | info              | #0369A1 | #789EC4 |
 * | on-primary        | #FFFFFF | #FFFFFF |
 * | on-warning        | #191919 | #191919 |
 *
 * Screens never hardcode colors — semantic mapping lives in
 * [TarisSemanticColors] (provided by `PilssTheme`) and the Material 3
 * schemes in `Theme.kt`. Status dots always pair with a text label.
 */

// --- TARIS LIGHT (warm, clean, navy-led) ---
val LightBackground = Color(0xFFFBF9F6)        // warm off-white root
val LightSurface = Color(0xFFFFFFFF)           // white cards
val LightSurfaceSecondary = Color(0xFFF5F1EB)  // warm paper wells
val LightTextPrimary = Color(0xFF191919)       // charcoal
val LightTextSecondary = Color(0xFF3C3935)     // warm gray
val LightTextDisabled = Color(0xFF65605A)      // muted warm gray
val LightPrimary = Color(0xFF003366)           // federal navy
val LightPrimaryHover = Color(0xFF004080)
val LightPrimaryPressed = Color(0xFF002244)
val LightSuccess = Color(0xFF15803D)
val LightWarning = Color(0xFFB45309)
val LightError = Color(0xFFB91C1C)
val LightInfo = Color(0xFF0369A1)
val LightOnPrimary = Color(0xFFFFFFFF)
val LightOnSuccess = Color(0xFFFFFFFF)
val LightOnError = Color(0xFFFFFFFF)
val LightOnInfo = Color(0xFFFFFFFF)
val LightOnWarning = Color(0xFF191919)         // dark text on amber
val LightOutline = Color(0xFFE5E0DA)           // warm hairline border
val LightDivider = Color(0xFFEDE8E2)

// Light surface steps (warm, low-contrast layering, darkest → elevated)
val LightSurfaceLowest = Color(0xFFFFFFFF)
val LightSurfaceLow = Color(0xFFFCFBF7)
val LightSurfaceContainer = Color(0xFFF5F1EB)
val LightSurfaceHigh = Color(0xFFEDE7DD)
val LightSurfaceHighest = Color(0xFFE4DED4)

// --- TARIS DARK (warm, premium, terracotta-led) ---
val DarkBackground = Color(0xFF191816)         // warm black root
val DarkSurface = Color(0xFF221F1B)            // warm near-black cards
val DarkSurfaceSecondary = Color(0xFF2A2621)   // raised warm wells
val DarkTextPrimary = Color(0xFFF5F2EB)        // warm cream
val DarkTextSecondary = Color(0xFFC4BFB7)      // warm greige
val DarkTextDisabled = Color(0xFF858079)       // muted warm gray
val DarkPrimary = Color(0xFFE08560)            // terracotta
val DarkPrimaryHover = Color(0xFFEAA080)
val DarkPrimaryPressed = Color(0xFFD16A46)
val DarkSuccess = Color(0xFF88B084)            // muted sage
val DarkWarning = Color(0xFFD9A752)            // mustard
val DarkError = Color(0xFFD96D6D)              // soft red
val DarkInfo = Color(0xFF789EC4)               // muted blue
val DarkOnPrimary = Color(0xFFFFFFFF)
val DarkOnSuccess = Color(0xFFFFFFFF)
val DarkOnError = Color(0xFFFFFFFF)
val DarkOnInfo = Color(0xFFFFFFFF)
val DarkOnWarning = Color(0xFF191919)          // dark text on mustard
val DarkOutline = Color(0xFF38322B)            // warm hairline border
val DarkDivider = Color(0xFF2A251F)

// Dark surface steps (warm, darkest → elevated, must stay ordered)
val DarkSurfaceLowest = Color(0xFF191816)
val DarkSurfaceLow = Color(0xFF1E1B17)
val DarkSurfaceContainer = Color(0xFF221F1B)
val DarkSurfaceHigh = Color(0xFF26221D)
val DarkSurfaceHighest = Color(0xFF2A2621)

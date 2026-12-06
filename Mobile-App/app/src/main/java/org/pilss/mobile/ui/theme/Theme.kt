package org.pilss.mobile.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * User-selectable appearance. Persisted by
 * `data.local.ThemePreferenceStore` (plain prefs — never the auth store).
 */
enum class ThemeMode(val label: String) {
    SYSTEM("System"),
    LIGHT("Light"),
    DARK("Dark");

    companion object {
        /** Tolerant parse: unknown/absent values fall back to SYSTEM. */
        fun fromName(name: String?): ThemeMode =
            entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: SYSTEM
    }
}

/**
 * TARIS semantic colors — success/warning/error/info with their on-colors,
 * resolved per theme from the exact unified palette (see `Color.kt` for
 * the WEB | ANDROID parity table). Material 3 has no info role, so
 * screens read these tokens instead of hardcoding status colors.
 */
data class TarisSemanticColors(
    val success: Color,
    val onSuccess: Color,
    val warning: Color,
    val onWarning: Color,
    val error: Color,
    val onError: Color,
    val info: Color,
    val onInfo: Color
)

internal val TarisLightSemantics = TarisSemanticColors(
    success = LightSuccess,
    onSuccess = LightOnSuccess,
    warning = LightWarning,
    onWarning = LightOnWarning,
    error = LightError,
    onError = LightOnError,
    info = LightInfo,
    onInfo = LightOnInfo
)

internal val TarisDarkSemantics = TarisSemanticColors(
    success = DarkSuccess,
    onSuccess = DarkOnSuccess,
    warning = DarkWarning,
    onWarning = DarkOnWarning,
    error = DarkError,
    onError = DarkOnError,
    info = DarkInfo,
    onInfo = DarkOnInfo
)

val LocalTarisSemanticColors = staticCompositionLocalOf { TarisLightSemantics }

/** Current theme's TARIS semantic colors (success/warning/error/info). */
object TarisColors {
    val current: TarisSemanticColors
        @Composable
        @ReadOnlyComposable
        get() = LocalTarisSemanticColors.current
}

private val PilssDarkColors = darkColorScheme(
    primary = DarkPrimary,
    onPrimary = DarkOnPrimary,
    primaryContainer = DarkPrimaryPressed,
    onPrimaryContainer = DarkOnPrimary,
    secondary = DarkSuccess,
    onSecondary = DarkOnSuccess,
    secondaryContainer = Color(0xFF2E3B2F),
    onSecondaryContainer = Color(0xFFD8E8DA),
    tertiary = DarkWarning,
    onTertiary = DarkOnWarning,
    tertiaryContainer = Color(0xFF3A2F1A),
    onTertiaryContainer = Color(0xFFF0DDAE),
    background = DarkBackground,
    onBackground = DarkTextPrimary,
    surface = DarkSurface,
    onSurface = DarkTextPrimary,
    surfaceVariant = DarkSurfaceSecondary,
    onSurfaceVariant = DarkTextSecondary,
    // RN token parity (Stage 13B): surfaceContainer = RN surface-3
    // (#1E1B17), surfaceContainerHigh = RN surfaceContainerHigh (#2A2621).
    surfaceContainerLowest = DarkBackground,
    surfaceContainerLow = Color(0xFF1E1B17),
    surfaceContainer = Color(0xFF1E1B17),
    surfaceContainerHigh = DarkSurfaceSecondary,
    surfaceContainerHighest = DarkSurfaceSecondary,
    error = DarkError,
    onError = DarkOnError,
    errorContainer = Color(0xFF3A1F1F),
    onErrorContainer = Color(0xFFF2C4C4),
    outline = DarkOutline,
    outlineVariant = DarkDivider,
    inverseSurface = DarkTextPrimary,
    inverseOnSurface = DarkBackground,
    scrim = Color(0xFF000000)
)

private val PilssLightColors = lightColorScheme(
    primary = LightPrimary,
    onPrimary = LightOnPrimary,
    primaryContainer = LightPrimaryHover,
    onPrimaryContainer = LightOnPrimary,
    secondary = LightSuccess,
    onSecondary = LightOnSuccess,
    secondaryContainer = Color(0xFFDFF0E3),
    onSecondaryContainer = Color(0xFF0C4A22),
    tertiary = LightWarning,
    onTertiary = LightOnWarning,
    tertiaryContainer = Color(0xFFF3E3C8),
    onTertiaryContainer = Color(0xFF5F3603),
    background = LightBackground,
    onBackground = LightTextPrimary,
    surface = LightSurface,
    onSurface = LightTextPrimary,
    surfaceVariant = LightSurfaceSecondary,
    onSurfaceVariant = LightTextSecondary,
    // RN token parity (Stage 13B): surfaceContainer = RN surface-3
    // (#FCFBF7), surfaceContainerHigh = RN surfaceContainerHigh (#F5F1EB).
    surfaceContainerLowest = LightBackground,
    surfaceContainerLow = Color(0xFFFCFBF7),
    surfaceContainer = Color(0xFFFCFBF7),
    surfaceContainerHigh = LightSurfaceSecondary,
    surfaceContainerHighest = LightSurfaceSecondary,
    error = LightError,
    onError = LightOnError,
    errorContainer = Color(0xFFF7DCDC),
    onErrorContainer = Color(0xFF5F1414),
    outline = LightOutline,
    outlineVariant = LightDivider,
    inverseSurface = LightTextPrimary,
    inverseOnSurface = LightSurface,
    scrim = Color(0xFF000000)
)

/** Resolves the persisted mode against the device setting. */
@Composable
fun shouldUseDarkTheme(mode: ThemeMode): Boolean = when (mode) {
    ThemeMode.SYSTEM -> isSystemInDarkTheme()
    ThemeMode.LIGHT -> false
    ThemeMode.DARK -> true
}

/**
 * TARIS theme: TARIS LIGHT (warm off-white, navy-led) and TARIS DARK
 * (warm black, terracotta-led) — one type scale, one shape language, one
 * spacing rhythm, one semantic color layer across both. The mode switch
 * takes effect immediately (no restart): every token resolves live from
 * composition.
 */
@Composable
fun PilssTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    androidx.compose.runtime.CompositionLocalProvider(
        LocalTarisSemanticColors provides
            if (darkTheme) TarisDarkSemantics else TarisLightSemantics
    ) {
        MaterialTheme(
            colorScheme = if (darkTheme) PilssDarkColors else PilssLightColors,
            typography = PilssTypography,
            shapes = PilssShapes,
            content = content
        )
    }
}

/**
 * Semantic status colors, resolved from the active TARIS theme:
 *
 *   online/connected/active -> success
 *   connecting/reconnecting -> info
 *   stale/warning           -> warning
 *   offline/revoked/error   -> error
 *
 * Status is ALWAYS communicated with a text label too — color is never
 * the only signal (accessibility rule).
 */
object PilssStatusColors {
    val online: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.success
    val connecting: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.info
    val offline: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.error
    val reconnecting: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.info
    val stale: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.warning
    val unavailable: Color
        @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.onSurfaceVariant
    val error: Color
        @Composable @ReadOnlyComposable get() = TarisColors.current.error
}

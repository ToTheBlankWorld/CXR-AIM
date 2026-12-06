package org.pilss.mobile.ui.animation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically

/**
 * Centralized PILSS motion tokens. Screens and navigation must reference
 * these instead of inventing durations/easings; per-call `snapDelay`-style
 * overrides are reserved for Stage 10.
 */
object PilssMotion {
    // Durations (ms) — Stage 10 motion tiers:
    // micro interaction 120–180, normal transition 200–350, emphasis 350–500.
    const val MICRO = 140
    const val FAST = 150
    const val NORMAL = 280
    const val SLOW = 420

    // Easings
    val EasingStandard: Easing = CubicBezierEasing(0.4f, 0f, 0.2f, 1f)
    val EasingEmphasized: Easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
    val EasingExit: Easing = CubicBezierEasing(0.4f, 0f, 0.6f, 1f)
    val EasingLinear: Easing = LinearEasing

    // Springs — for interactive/bouncy elements (buttons, cards, badges)
    fun <T> springInteractive(): SpringSpec<T> = SpringSpec(
        dampingRatio = Spring.DampingRatioMediumBouncy,
        stiffness = Spring.StiffnessMediumLow,
        visibilityThreshold = null
    )

    fun <T> springSnap(): SpringSpec<T> = SpringSpec(
        dampingRatio = Spring.DampingRatioNoBouncy,
        stiffness = Spring.StiffnessMedium,
        visibilityThreshold = null
    )

    /**
     * RN press spring parity (Stage 13B): Reanimated spring
     * {damping 15, stiffness 150, mass 1} → damping ratio ≈ 0.61.
     * Compose stiffness is perceptual here; value tuned to match the
     * RN press settle on device.
     */
    fun <T> springPress(): SpringSpec<T> = SpringSpec(
        dampingRatio = 0.62f,
        stiffness = 340f,
        visibilityThreshold = null
    )

    /** RN snap spring parity {damping 22, stiffness 260} → ratio ≈ 0.68. */
    fun <T> springSnapRn(): SpringSpec<T> = SpringSpec(
        dampingRatio = 0.7f,
        stiffness = 430f,
        visibilityThreshold = null
    )

    fun <T> tweenNormal(): androidx.compose.animation.core.TweenSpec<T> =
        tween(durationMillis = NORMAL, easing = EasingStandard)

    // --- Navigation screen transitions (forward and back) ---
    val navEnter: EnterTransition = slideInHorizontally(
        animationSpec = tween(NORMAL, easing = EasingEmphasized),
        initialOffsetX = { it / 8 }
    ) + fadeIn(tween(NORMAL, easing = EasingEmphasized))

    val navExit: ExitTransition = slideOutHorizontally(
        animationSpec = tween(FAST, easing = EasingExit),
        targetOffsetX = { -it / 12 }
    ) + fadeOut(tween(FAST, easing = EasingExit))

    val navPopEnter: EnterTransition = slideInHorizontally(
        animationSpec = tween(NORMAL, easing = EasingEmphasized),
        initialOffsetX = { -it / 12 }
    ) + fadeIn(tween(NORMAL, easing = EasingEmphasized))

    val navPopExit: ExitTransition = slideOutHorizontally(
        animationSpec = tween(FAST, easing = EasingExit),
        targetOffsetX = { it / 8 }
    ) + fadeOut(tween(FAST, easing = EasingExit))

    // --- Reusable primitive builders for in-screen content ---
    fun contentFadeIn(delayMs: Int = 0): EnterTransition =
        fadeIn(tween(NORMAL, delayMillis = delayMs, easing = EasingStandard)) +
            slideInVertically(
                animationSpec = tween(NORMAL, delayMillis = delayMs, easing = EasingEmphasized),
                initialOffsetY = { it / 16 }
            )

    fun contentFadeOut(): ExitTransition =
        fadeOut(tween(FAST, easing = EasingExit))

    /** Subtle grow-in used by the splash identity and preview badges. */
    fun scaleInSoft(durationMs: Int = SLOW): EnterTransition =
        scaleIn(
            animationSpec = tween(durationMs, easing = EasingEmphasized),
            initialScale = 0.92f
        ) + fadeIn(tween(durationMs, easing = EasingStandard))
}

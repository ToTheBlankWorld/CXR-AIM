package org.pilss.mobile.ui.liquid

import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.isSpecified
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.kyant.backdrop.drawBackdrop
import com.kyant.backdrop.effects.blur
import com.kyant.backdrop.effects.lens
import com.kyant.backdrop.effects.vibrancy
import com.kyant.backdrop.highlight.Highlight
import com.kyant.backdrop.shadow.InnerShadow
import com.kyant.backdrop.shadow.Shadow
import kotlinx.coroutines.launch
import kotlin.math.min

/**
 * TARIS Liquid Glass — the app-wide glass material (Stage 13).
 *
 * Written for TARIS: warm film tints over the recorded content layer,
 * a soft edge lens, a specular rim, and a pool of light that follows
 * the finger. Rendering tiers, best first:
 *
 *  - API 33+: full liquid glass (vibrancy + blur + lens refraction).
 *  - API 31–32: frosted glass (vibrancy + blur, no lens — runtime
 *    shaders need API 33).
 *  - Below / no backdrop provided: a translucent TARIS surface with
 *    the same specular rim, so layout and contrast never change.
 *
 * Glass is only ever drawn by FLOATING chrome (stored outside the
 * recorded layer). Content inside the layer must not sample it, or it
 * would blur a copy of itself.
 */

/** The recorded content layer liquid chrome refracts; null = no live glass. */
val LocalTarisBackdrop = staticCompositionLocalOf<LayerBackdrop?> { null }

/** Pure glass-math thresholds/values — unit-tested without a device. */
object TarisGlassSpec {
    /** Frosted blur radius for floating chrome. */
    val blurRadiusDp = 18f

    /** Wanted lens bend-zone depth; clamped to the surface's short side. */
    val lensDepthDp = 16f

    /** Lens magnification as a multiple of the clamped depth. */
    const val lensAmountScale = 1.7f

    /** API 31 (Android 12) introduced RenderEffect backdrop blur. */
    fun blurSupported(sdk: Int): Boolean = sdk >= Build.VERSION_CODES.S

    /** API 33 (Android 13) introduced the runtime shaders the lens needs. */
    fun lensSupported(sdk: Int): Boolean = sdk >= Build.VERSION_CODES.TIRAMISU

    /**
     * Lens depth for a surface: never past 42% of its short side, so the
     * top and bottom bend bands never meet in a hard line across a pill.
     */
    fun lensDepthDp(wanted: Float, shortSide: Float): Float =
        min(wanted, shortSide * 0.42f).coerceAtLeast(0f)

    /** Lens magnification for the clamped depth. */
    fun lensAmountDp(depthDp: Float): Float = depthDp * lensAmountScale

    /** Translucent film alpha over the blurred layer (dark glass needs more body). */
    fun filmAlpha(dark: Boolean): Float = if (dark) 0.58f else 0.42f

    /** Top sheen alpha — light falling across the upper glass. */
    fun topSheenAlpha(dark: Boolean): Float = if (dark) 0.07f else 0.16f

    /** Bottom rim-light alpha — light gathering at the lower edge. */
    fun bottomSheenAlpha(dark: Boolean): Float = if (dark) 0.05f else 0.10f
}

val liquidBlurSupported: Boolean get() = TarisGlassSpec.blurSupported(Build.VERSION.SDK_INT)
val liquidLensSupported: Boolean get() = TarisGlassSpec.lensSupported(Build.VERSION.SDK_INT)

/**
 * Remembers the shell's recorded content layer. The shell records its
 * scrolling content with `Modifier.layerBackdrop(...)` from
 * `com.kyant.backdrop.backdrops.layerBackdrop`; this helper exists so
 * call sites never import the library type directly.
 */
@Composable
fun rememberTarisBackdrop(): LayerBackdrop = rememberLayerBackdrop()

/** Records [content] as the layer floating glass above it will refract. */
@Composable
fun TarisGlassLayer(
    backdrop: LayerBackdrop,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit
) {
    androidx.compose.runtime.CompositionLocalProvider(LocalTarisBackdrop provides backdrop) {
        Box(modifier = modifier.layerBackdrop(backdrop)) { content() }
    }
}

/** Touch state for the liquid press response: swell + following light. */
private class LiquidPressState {
    val progress = Animatable(0f)
    var pointer = mutableStateOf(Offset.Unspecified)
}

/**
 * TARIS liquid glass surface.
 *
 * @param backdrop the recorded layer behind this surface, or null for
 *   the solid translucent fallback (previews, API < 31).
 * @param shape clip shape of the glass.
 * @param film translucent TARIS tint laid over the blurred backdrop;
 *   defaults to the theme surface at the tier's film alpha.
 * @param interactive when true the surface swells toward the finger
 *   and a pool of light follows the touch while pressed.
 */
@Composable
fun Modifier.tarissGlass(
    backdrop: LayerBackdrop?,
    shape: Shape,
    film: Color = Color.Unspecified,
    interactive: Boolean = false
): Modifier {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val filmColor = if (film.isSpecified) {
        film
    } else {
        scheme.surfaceContainerHigh.copy(alpha = TarisGlassSpec.filmAlpha(dark))
    }

    if (backdrop == null || !liquidBlurSupported) {
        // Fallback tier: same silhouette, same rim — a translucent TARIS
        // surface. Contrast is preserved because the film is the theme
        // surface, not a transparent hole.
        val solid = if (film.isSpecified) {
            // Opaque enough to keep text legible without any blur behind.
            scheme.surface.copy(alpha = 1f).let { solidColor ->
                androidx.compose.ui.graphics.lerp(solidColor, film, film.alpha.coerceIn(0f, 1f))
            }
        } else {
            scheme.surfaceContainerHigh
        }
        return this
            .clip(shape)
            .background(solid)
            .border(1.dp, rimBrush(dark), shape)
    }

    val pressState = remember { LiquidPressState() }
    val scope = rememberCoroutineScope()
    val press = pressState.progress.value
    val pointer = pressState.pointer.value

    val touchModifier = if (interactive && liquidBlurSupported) {
        Modifier
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        val change = event.changes.firstOrNull() ?: continue
                        when (event.type) {
                            androidx.compose.ui.input.pointer.PointerEventType.Press -> {
                                pressState.pointer.value = change.position
                                scope.launch {
                                    pressState.progress.animateTo(
                                        1f,
                                        spring(dampingRatio = 0.55f, stiffness = 340f)
                                    )
                                }
                            }
                            androidx.compose.ui.input.pointer.PointerEventType.Move -> {
                                pressState.pointer.value = change.position
                            }
                            androidx.compose.ui.input.pointer.PointerEventType.Release,
                            androidx.compose.ui.input.pointer.PointerEventType.Exit -> {
                                scope.launch {
                                    pressState.progress.animateTo(
                                        0f,
                                        spring(
                                            dampingRatio = Spring.DampingRatioMediumBouncy,
                                            stiffness = 300f
                                        )
                                    )
                                }
                            }
                        }
                    }
                }
            }
            .graphicsLayer {
                val swell = 1f + 0.035f * press
                scaleX = swell
                scaleY = swell
            }
    } else {
        Modifier
    }

    val withLens = liquidLensSupported
    return touchModifier.then(
        this.drawBackdrop(
            backdrop = backdrop,
            shape = { shape },
            effects = {
                vibrancy()
                blur(TarisGlassSpec.blurRadiusDp.dp.toPx())
                if (withLens) {
                    // Effect scope density is the px→dp scale factor.
                    val depthDp = TarisGlassSpec.lensDepthDp(
                        TarisGlassSpec.lensDepthDp,
                        size.minDimension / density
                    )
                    lens(
                        refractionHeight = depthDp.dp.toPx(),
                        refractionAmount = TarisGlassSpec.lensAmountDp(depthDp).dp.toPx(),
                        depthEffect = true,
                        chromaticAberration = true
                    )
                }
            },
            highlight = { Highlight.Default },
            shadow = { Shadow.Default },
            innerShadow = { InnerShadow.Default },
            onDrawSurface = {
                drawRect(filmColor)
                // Sheen across the top of the glass, fading by its middle.
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.White.copy(alpha = TarisGlassSpec.topSheenAlpha(dark)),
                        0.45f to Color.Transparent
                    )
                )
                // Light gathering at the lower edge of the thick glass.
                drawRect(
                    brush = Brush.verticalGradient(
                        0.78f to Color.Transparent,
                        1f to Color.White.copy(alpha = TarisGlassSpec.bottomSheenAlpha(dark))
                    )
                )
                // Pool of light following the finger while pressed.
                if (press > 0.01f && pointer.isSpecified) {
                    val radius = size.minDimension.coerceAtLeast(1f) * 1.4f
                    drawCircle(
                        brush = Brush.radialGradient(
                            0f to Color.White.copy(alpha = 0.22f * press),
                            1f to Color.Transparent,
                            center = pointer,
                            radius = radius
                        ),
                        center = pointer,
                        radius = radius
                    )
                }
            }
        )
    ).border(1.dp, rimBrush(dark), shape)
}

/** Specular rim: brightest where light catches the bevel (top-start / bottom-end). */
@Composable
private fun rimBrush(dark: Boolean): Brush = Brush.linearGradient(
    0f to Color.White.copy(alpha = if (dark) 0.55f else 0.85f),
    0.45f to Color.White.copy(alpha = if (dark) 0.14f else 0.32f),
    1f to Color.White.copy(alpha = if (dark) 0.40f else 0.60f)
)

/**
 * Soft warm ambient field behind content — the atmosphere the liquid
 * glass refracts. Two radial glows in theme colors at very low alpha:
 * visible through blur/lens, invisible as decoration on flat tiers.
 */
@Composable
fun TarisAmbientBackground(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val primaryGlow = scheme.primary.copy(alpha = if (dark) 0.10f else 0.07f)
    val secondaryGlow = scheme.secondary.copy(alpha = if (dark) 0.06f else 0.05f)
    Box(modifier = modifier.fillMaxSize().background(scheme.background)) {
        androidx.compose.foundation.Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            drawCircle(
                brush = Brush.radialGradient(
                    0f to primaryGlow,
                    1f to Color.Transparent,
                    center = Offset(w * 0.08f, h * 0.02f),
                    radius = w * 0.95f
                ),
                center = Offset(w * 0.08f, h * 0.02f),
                radius = w * 0.95f
            )
            drawCircle(
                brush = Brush.radialGradient(
                    0f to secondaryGlow,
                    1f to Color.Transparent,
                    center = Offset(w * 0.96f, h * 0.88f),
                    radius = w * 0.85f
                ),
                center = Offset(w * 0.96f, h * 0.88f),
                radius = w * 0.85f
            )
        }
        content()
    }
}

/** Keeps the press animation springs referenced even where unused. */
private val _springRef = spring<Float>(dampingRatio = 0.8f)

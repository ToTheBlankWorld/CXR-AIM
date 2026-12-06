package org.pilss.mobile.ui.kit

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.EaseOutQuad
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.material3.Icon
import kotlinx.coroutines.launch
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.theme.DarkTextDisabled
import org.pilss.mobile.ui.theme.LightTextDisabled

/**
 * RN GlowPressable parity (Stage 13B): press scale to 0.97 on the
 * press spring, a Ø190dp bloom blooming from the touch point
 * (scale 0.2→1.15, fading out over 550ms after release), and a faint
 * under-glow fill while pressed. The caller clips the shape first so
 * the bloom stays inside the surface.
 */
@Composable
fun Modifier.tarissGlowPress(
    interactionSource: MutableInteractionSource,
    enabled: Boolean = true
): Modifier {
    if (!enabled) return this
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val underGlow = if (dark) Color.White.copy(alpha = 0.08f) else Color(0xFF003366).copy(alpha = 0.08f)
    val bloomColor = if (dark) Color(0xFFFFEBDC).copy(alpha = 0.30f) else Color.White.copy(alpha = 0.60f)

    val press = remember { Animatable(0f) }
    val bloomScale = remember { Animatable(0.2f) }
    val bloomAlpha = remember { Animatable(0f) }
    var touchPoint by remember { mutableStateOf(Offset.Unspecified) }
    val scope = rememberCoroutineScope()

    val observe = Modifier.pointerInput(interactionSource) {
        awaitPointerEventScope {
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                val change = event.changes.firstOrNull() ?: continue
                when (event.type) {
                    PointerEventType.Press -> {
                        touchPoint = change.position
                        scope.launch {
                            press.animateTo(1f, springPressSpec)
                            bloomAlpha.snapTo(1f)
                            bloomScale.snapTo(0.2f)
                            bloomScale.animateTo(1.15f, spring(dampingRatio = 0.72f, stiffness = 260f))
                        }
                    }
                    PointerEventType.Release, PointerEventType.Exit -> {
                        scope.launch {
                            press.animateTo(0f, springPressSpec)
                            bloomAlpha.animateTo(
                                0f,
                                tween(TarisKitTokens.bloomFadeMillis, easing = EaseOutQuad)
                            )
                        }
                    }
                    else -> Unit
                }
            }
        }
    }

    return this
        .then(observe)
        .graphicsLayer {
            val p = press.value
            val s = 1f - (1f - TarisKitTokens.pressScale) * p
            scaleX = s
            scaleY = s
        }
        .then(
            Modifier.drawWithContent {
                drawContent()
                val pressValue = press.value
                if (pressValue > 0.01f) {
                    drawRect(underGlow.copy(alpha = underGlow.alpha * pressValue))
                }
                val point = touchPoint
                val alpha = bloomAlpha.value
                if (point != Offset.Unspecified && alpha > 0.01f) {
                    val radius = TarisKitTokens.bloomDiameterDp.dp.toPx() / 2f * bloomScale.value
                    drawCircle(
                        brush = Brush.radialGradient(
                            0f to bloomColor.copy(alpha = bloomColor.alpha * alpha),
                            1f to Color.Transparent,
                            center = point,
                            radius = radius
                        ),
                        center = point,
                        radius = radius
                    )
                }
            }
        )
}

private val springPressSpec = spring<Float>(dampingRatio = 0.62f, stiffness = 340f)

/**
 * RN UIButton parity (Stage 13B): sm 40/r12, md 52/r16, lg 58/r16;
 * solid = primary with a white 16%→0 top gradient, soft =
 * primary-soft tint, outline = 1dp primary border, ghost =
 * transparent. Disabled (incl. loading) fades the whole control to
 * 40% opacity. Loading replaces the leading icon with a spinner.
 */
@Composable
fun TarisKitButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: TarisButtonVariant = TarisButtonVariant.SOLID,
    size: TarisButtonSize = TarisButtonSize.MD,
    icon: ImageVector? = null,
    iconRight: ImageVector? = null,
    enabled: Boolean = true,
    loading: Boolean = false,
    loadingText: String? = null,
    block: Boolean = true
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val metrics = TarisKitTokens.buttonMetrics(size)
    val shape = RoundedCornerShape(metrics.radiusDp.dp)
    val isEnabled = enabled && !loading

    val (bg, fg, borderColor) = when (variant) {
        TarisButtonVariant.SOLID -> Triple(scheme.primary, scheme.onPrimary, null)
        TarisButtonVariant.SOFT -> Triple(
            scheme.primary.copy(alpha = TarisKitTokens.primarySoftAlpha(dark)),
            scheme.primary,
            null
        )
        TarisButtonVariant.OUTLINE -> Triple(Color.Transparent, scheme.primary, scheme.primary)
        TarisButtonVariant.GHOST -> Triple(Color.Transparent, scheme.primary, null)
        TarisButtonVariant.ERROR_SOFT -> Triple(
            org.pilss.mobile.ui.theme.TarisColors.current.error.copy(alpha = TarisKitTokens.softAlpha(dark)),
            org.pilss.mobile.ui.theme.TarisColors.current.error,
            null
        )
    }

    val interactionSource = remember { MutableInteractionSource() }

    Box(
        modifier = modifier
            .then(if (block) Modifier.fillMaxWidth() else Modifier)
            .height(metrics.heightDp.dp)
            .clip(shape)
            .background(bg)
            .then(if (borderColor != null) Modifier.border(1.dp, borderColor, shape) else Modifier)
            .tarissGlowPress(interactionSource, enabled = isEnabled)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                enabled = isEnabled,
                role = Role.Button,
                onClick = onClick
            )
            .graphicsLayer { alpha = if (isEnabled) 1f else 0.40f },
        contentAlignment = Alignment.Center
    ) {
        if (variant == TarisButtonVariant.SOLID) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.White.copy(alpha = 0.16f),
                            1f to Color.Transparent
                        )
                    )
            )
        }
        Row(
            modifier = Modifier.padding(horizontal = metrics.paddingHDp.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(metrics.gapDp.dp, Alignment.CenterHorizontally)
        ) {
            if (loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(metrics.iconDp.dp),
                    strokeWidth = 2.dp,
                    color = fg
                )
            } else if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = fg,
                    modifier = Modifier.size(metrics.iconDp.dp)
                )
            }
            Text(
                text = if (loading) (loadingText ?: text) else text,
                style = if (size == TarisButtonSize.LG) {
                    TarisType.label.copy(fontSize = metrics.fontSizeSp.sp())
                } else {
                    TarisType.label
                },
                color = fg,
                maxLines = 1
            )
            if (!loading && iconRight != null) {
                Icon(
                    imageVector = iconRight,
                    contentDescription = null,
                    tint = fg,
                    modifier = Modifier.size(metrics.iconDp.dp)
                )
            }
        }
    }
}

/** RN UIChipButton parity: h36, px14, r12, gap6, text 13 semi. */
@Composable
fun TarisKitChipButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: TarisButtonVariant = TarisButtonVariant.SOFT,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    loading: Boolean = false,
    block: Boolean = false
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val metrics = TarisKitTokens.chip
    val shape = RoundedCornerShape(metrics.radiusDp.dp)
    val isEnabled = enabled && !loading

    val (bg, fg, borderColor) = when (variant) {
        TarisButtonVariant.SOLID -> Triple(scheme.primary, scheme.onPrimary, null)
        TarisButtonVariant.SOFT -> Triple(
            scheme.primary.copy(alpha = TarisKitTokens.primarySoftAlpha(dark)),
            scheme.primary,
            null
        )
        TarisButtonVariant.OUTLINE -> Triple(Color.Transparent, scheme.primary, scheme.primary)
        TarisButtonVariant.GHOST -> Triple(Color.Transparent, scheme.primary, null)
        TarisButtonVariant.ERROR_SOFT -> Triple(
            org.pilss.mobile.ui.theme.TarisColors.current.error.copy(alpha = TarisKitTokens.softAlpha(dark)),
            org.pilss.mobile.ui.theme.TarisColors.current.error,
            null
        )
    }

    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()

    Box(
        modifier = modifier
            .height(metrics.heightDp.dp)
            .then(if (block) Modifier.fillMaxWidth() else Modifier)
            .clip(shape)
            .background(bg)
            .then(if (borderColor != null) Modifier.border(1.dp, borderColor, shape) else Modifier)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                enabled = isEnabled,
                role = Role.Button,
                onClick = onClick
            )
            .graphicsLayer { alpha = if (isEnabled && !pressed) 1f else 0.55f },
        contentAlignment = Alignment.Center
    ) {
        Row(
            modifier = Modifier.padding(horizontal = metrics.paddingHDp.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(metrics.gapDp.dp, Alignment.CenterHorizontally)
        ) {
            if (loading) {
                CircularProgressIndicator(
                    modifier = Modifier.size(14.dp),
                    strokeWidth = 2.dp,
                    color = fg
                )
            } else if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = fg,
                    modifier = Modifier.size(metrics.iconDp.dp)
                )
            }
            Text(
                text = text,
                style = TarisType.bodySmSemi.copy(fontSize = metrics.fontSizeSp.sp()),
                color = fg,
                maxLines = 1
            )
        }
    }
}

private fun Float.sp() = androidx.compose.ui.unit.TextUnit(this, androidx.compose.ui.unit.TextUnitType.Sp)

/** Disabled text color token for kit controls (RN textDisabled). */
@Composable
fun tarisTextDisabled(): Color {
    val dark = MaterialTheme.colorScheme.background.luminance() <= 0.5f
    return if (dark) DarkTextDisabled else LightTextDisabled
}

package org.pilss.mobile.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.theme.DarkTextDisabled
import org.pilss.mobile.ui.theme.LightTextDisabled
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing

/**
 * PILSS button hierarchy (Stage 13B RN parity):
 *  - primary   filled brand color, one per screen (major action), with
 *              the RN glow shadow (brand at 35% alpha, soft radius)
 *              and a 0.97 press scale spring.
 *  - secondary outlined, supporting actions; border primary, loading
 *              spinner plus optional loadingText swap.
 *
 * Disabled text uses the textDisabled token (not textSecondary):
 * light #65605A / dark #858079. All sizes meet the 52dp RN height.
 */
@Composable
fun PilssPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    loadingText: String? = null
) {
    val scheme = MaterialTheme.colorScheme
    val textDisabled = if (scheme.background.luminance() <= 0.5f) DarkTextDisabled else LightTextDisabled
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled && !loading) 0.97f else 1f,
        animationSpec = PilssMotion.springPress(),
        label = "primaryPressScale"
    )
    val isEnabled = enabled && !loading
    Button(
        onClick = onClick,
        enabled = isEnabled,
        interactionSource = interactionSource,
        modifier = modifier
            .defaultMinSize(minHeight = PilssSpacing.minTouchTarget)
            .height(PilssDimens.buttonHeight)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .then(
                if (isEnabled) {
                    Modifier.shadow(
                        elevation = PilssDimens.elevationRaised,
                        shape = MaterialTheme.shapes.medium,
                        clip = false,
                        ambientColor = scheme.primary.copy(alpha = 0.35f),
                        spotColor = scheme.primary.copy(alpha = 0.35f)
                    )
                } else {
                    Modifier
                }
            ),
        shape = MaterialTheme.shapes.medium,
        colors = ButtonDefaults.buttonColors(
            containerColor = scheme.primary,
            contentColor = scheme.onPrimary,
            disabledContainerColor = scheme.surfaceVariant,
            disabledContentColor = textDisabled
        ),
        contentPadding = PaddingValues(horizontal = PilssSpacing.lg, vertical = PilssSpacing.md)
    ) {
        if (loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = scheme.onPrimary
            )
            Spacer(modifier = Modifier.width(PilssSpacing.sm))
            Text(text = loadingText ?: text, style = MaterialTheme.typography.labelLarge)
        } else {
            Text(text = text, style = MaterialTheme.typography.labelLarge)
        }
    }
}

@Composable
fun PilssSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    loadingText: String? = null
) {
    val scheme = MaterialTheme.colorScheme
    val textDisabled = if (scheme.background.luminance() <= 0.5f) DarkTextDisabled else LightTextDisabled
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled && !loading) 0.97f else 1f,
        animationSpec = PilssMotion.springPress(),
        label = "secondaryPressScale"
    )
    val isEnabled = enabled && !loading
    OutlinedButton(
        onClick = onClick,
        enabled = isEnabled,
        interactionSource = interactionSource,
        modifier = modifier
            .defaultMinSize(minHeight = PilssSpacing.minTouchTarget)
            .height(PilssDimens.buttonHeight)
            .graphicsLayer { scaleX = scale; scaleY = scale },
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(
            PilssDimens.borderHairline,
            if (isEnabled) scheme.primary else scheme.outline
        ),
        colors = ButtonDefaults.outlinedButtonColors(
            contentColor = scheme.primary,
            disabledContentColor = textDisabled
        ),
        contentPadding = PaddingValues(horizontal = PilssSpacing.lg, vertical = PilssSpacing.md)
    ) {
        if (loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = scheme.primary
            )
            Spacer(modifier = Modifier.width(PilssSpacing.sm))
        }
        Text(text = loadingText ?: text, style = MaterialTheme.typography.labelLarge)
    }
}

/** Full-width convenience wrapper for primary calls-to-action. */
@Composable
fun PilssPrimaryButtonWide(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    loadingText: String? = null
) {
    PilssPrimaryButton(
        text = text,
        onClick = onClick,
        enabled = enabled,
        loading = loading,
        loadingText = loadingText,
        modifier = modifier.fillMaxWidth()
    )
}

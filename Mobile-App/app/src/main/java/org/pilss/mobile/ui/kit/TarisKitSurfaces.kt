package org.pilss.mobile.ui.kit

import androidx.compose.animation.core.EaseInOutQuad
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.DarkPrimaryPressed
import org.pilss.mobile.ui.theme.LightPrimaryPressed
import org.pilss.mobile.ui.theme.TarisColors

/** Theme-resolved tint color for a kit tone. */
@Composable
fun tarisToneColor(tone: TarisTone): Color {
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    return when (tone) {
        TarisTone.PRIMARY -> scheme.primary
        TarisTone.ONLINE -> semantics.success
        TarisTone.CONNECTING -> semantics.info
        TarisTone.OFFLINE -> semantics.error
        TarisTone.STALE -> semantics.warning
        TarisTone.MUTED -> if (scheme.background.luminance() <= 0.5f) {
            org.pilss.mobile.ui.theme.DarkTextDisabled
        } else {
            org.pilss.mobile.ui.theme.LightTextDisabled
        }
    }
}

/** Soft tint background for a kit tone (RN soft-tint system). */
@Composable
fun tarisToneSoft(tone: TarisTone): Color {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    return when (tone) {
        TarisTone.MUTED -> scheme.surfaceVariant
        TarisTone.PRIMARY -> scheme.primary.copy(alpha = TarisKitTokens.primarySoftAlpha(dark))
        else -> tarisToneColor(tone).copy(alpha = TarisKitTokens.softAlpha(dark))
    }
}

/**
 * Pulsing status dot (RN PulsingDot): solid core with a halo that
 * swells 1→2.1× while fading 0.9→0.15 over 900ms, resting 900ms
 * (1800ms cycle).
 */
@Composable
fun TarisPulsingDot(
    color: Color,
    modifier: Modifier = Modifier,
    sizeDp: Float = 8f,
    haloColor: Color = color
) {
    val transition = rememberInfiniteTransition(label = "pulsingDot")
    val phase = transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900, delayMillis = 900, easing = EaseInOutQuad),
            repeatMode = RepeatMode.Restart
        ),
        label = "pulsingDotPhase"
    ).value
    Box(
        modifier = modifier.size((sizeDp * 2.4f).dp),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .size((sizeDp * 2.2f).dp)
                .graphicsLayer {
                    val s = 1f + 1.1f * phase
                    scaleX = s
                    scaleY = s
                }
                .background(
                    color = haloColor.copy(alpha = (0.9f - 0.75f * phase) * 0.25f),
                    shape = CircleShape
                )
        )
        Box(
            modifier = Modifier
                .size(sizeDp.dp)
                .background(color, CircleShape)
        )
    }
}

/** RN UIIconTile: 44dp r16 tone-soft tile, icon at half size (22dp). */
@Composable
fun TarisIconTile(
    icon: ImageVector,
    tone: TarisTone,
    modifier: Modifier = Modifier,
    sizeDp: Float = 44f,
    iconSizeDp: Float = 22f,
    contentDescription: String? = null
) {
    Box(
        modifier = modifier
            .size(sizeDp.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(tarisToneSoft(tone)),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = tarisToneColor(tone),
            modifier = Modifier.size(iconSizeDp.dp)
        )
    }
}

/** RN UIAvatar: diagonal primary→primaryPressed gradient, r16. */
@Composable
fun TarisAvatar(
    text: String,
    modifier: Modifier = Modifier,
    sizeDp: Float = 44f
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val end = if (dark) DarkPrimaryPressed else LightPrimaryPressed
    Box(
        modifier = modifier
            .size(sizeDp.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(
                Brush.linearGradient(
                    colors = listOf(scheme.primary, end),
                    start = androidx.compose.ui.geometry.Offset(0f, 0f),
                    end = androidx.compose.ui.geometry.Offset(sizeDp.dp.value * 2f, sizeDp.dp.value * 2f)
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = text.uppercase(),
            style = TarisType.label,
            color = scheme.onPrimary,
            maxLines = 1
        )
    }
}

/** RN UICard: r24, surface bg, outline-soft border, pad 20 by default. */
@Composable
fun TarisCard(
    modifier: Modifier = Modifier,
    paddingDp: Float = 20f,
    content: @Composable ColumnScope.() -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = scheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, scheme.outlineVariant)
    ) {
        Column(
            modifier = Modifier.padding(paddingDp.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content
        )
    }
}

/**
 * RN UIListItem parity: r24 surface card, pad 16, gap 12, 44dp icon
 * tile (icon 22), title bodySm semi 1 line, subtitle caption 2
 * lines, optional trailing slot. Pressable rows get the glow press.
 */
@Composable
fun TarisListItem(
    icon: ImageVector,
    tone: TarisTone,
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    trailing: @Composable (() -> Unit)? = null,
    onClick: (() -> Unit)? = null
) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(24.dp)
    val interactionSource = remember { MutableInteractionSource() }
    var mod = modifier
        .fillMaxWidth()
        .clip(shape)
        .background(scheme.surface)
        .border(1.dp, scheme.outlineVariant, shape)
    if (onClick != null) {
        mod = mod
            .tarissGlowPress(interactionSource, enabled = true)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                role = Role.Button,
                onClick = onClick
            )
    }
    Row(
        modifier = mod.padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TarisIconTile(icon = icon, tone = tone)
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = title,
                style = TarisType.bodySmSemi,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (subtitle != null) {
                Text(
                    text = subtitle,
                    style = TarisType.caption,
                    color = scheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        trailing?.invoke()
    }
}

/** RN UIStatTile: r24 surface tile, icon + metric value + overline label. */
@Composable
fun TarisStatTile(
    icon: ImageVector,
    value: String,
    label: String,
    tone: TarisTone,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(24.dp),
        color = scheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, scheme.outlineVariant)
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = tarisToneColor(tone),
                modifier = Modifier.size(22.dp)
            )
            Text(text = value, style = TarisType.metricMd, color = tarisToneColor(tone), maxLines = 1)
            Text(
                text = label.uppercase(),
                style = TarisType.overline,
                color = scheme.onSurfaceVariant,
                maxLines = 1
            )
        }
    }
}

/**
 * RN UIBadge: soft-tint pill, dot 7 (pulsing for live tones), micro
 * uppercase text in the tone color.
 */
@Composable
fun TarisBadge(
    text: String,
    tone: TarisTone,
    modifier: Modifier = Modifier,
    pulsing: Boolean = false
) {
    val color = tarisToneColor(tone)
    Row(
        modifier = modifier
            .clip(CircleShape)
            .background(tarisToneSoft(tone))
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        if (pulsing && (tone == TarisTone.ONLINE || tone == TarisTone.CONNECTING)) {
            TarisPulsingDot(color = color, sizeDp = 7f)
        } else {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .background(color, CircleShape)
            )
        }
        Text(
            text = text.uppercase(),
            style = TarisType.micro,
            color = color,
            maxLines = 1
        )
    }
}

/**
 * RN UIStatusPill: dot 10 + "{label} {status}" label14 semi in
 * textPrimary (muted label variant for secondary rows via [muted]).
 */
@Composable
fun TarisStatusPill(
    label: String,
    statusText: String,
    dotColor: Color,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier.padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .background(dotColor, CircleShape)
        )
        Text(
            text = "$label ${statusText.lowercase()}",
            style = TarisType.label,
            color = scheme.onSurface,
            maxLines = 1
        )
    }
}

/** RN UISection: overline header with mt24/mb12 rhythm
 *  ([topPaddingDp] 4 for the first Appearance header, per RN). */
@Composable
fun TarisSection(title: String, modifier: Modifier = Modifier, topPaddingDp: Float = 24f) {
    Text(
        text = title.uppercase(),
        style = TarisType.overline,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier
            .fillMaxWidth()
            .padding(top = topPaddingDp.dp, bottom = 12.dp),
        maxLines = 1
    )
}

/** RN UIEmptyState: centered, 56dp muted icon tile, py40. */
@Composable
fun TarisEmptyState(
    icon: ImageVector,
    title: String,
    modifier: Modifier = Modifier,
    message: String? = null
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        TarisIconTile(icon = icon, tone = TarisTone.MUTED, sizeDp = 56f, iconSizeDp = 28f)
        Text(
            text = title,
            style = TarisType.subtitle,
            color = scheme.onSurface,
            textAlign = TextAlign.Center
        )
        if (message != null) {
            Text(
                text = message,
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )
        }
    }
}

/** RN UISkeleton: static h56 r24 tiles with outline-soft border. */
@Composable
fun TarisSkeletonRows(rows: Int = 4, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        repeat(rows.coerceIn(1, 8)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(scheme.surfaceVariant)
                    .border(1.dp, scheme.outlineVariant, RoundedCornerShape(24.dp))
            )
        }
    }
}

/** Row scope holder so callers can build trailing rows without imports. */
@Composable
fun TarisTrailingRow(content: @Composable RowScope.() -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        content = content
    )
}

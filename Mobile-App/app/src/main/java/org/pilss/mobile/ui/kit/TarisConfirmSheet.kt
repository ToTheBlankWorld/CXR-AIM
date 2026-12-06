package org.pilss.mobile.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.TarisColors

/**
 * RN UIConfirmSheet parity (Stage 13B): modal sheet, r24 top corners,
 * surface bg, 40×4 handle, pad 24 / bottom 40, gap 12 — icon 22
 * (offline tone for danger, primary otherwise), h3 title, bodySm
 * message, CANCEL outline + confirm (solid, or soft-danger when
 * [danger]) flex-1 buttons.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TarisConfirmSheet(
    show: Boolean,
    onDismiss: () -> Unit,
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    modifier: Modifier = Modifier,
    cancelLabel: String = "CANCEL",
    icon: ImageVector? = null,
    danger: Boolean = false,
    busy: Boolean = false
) {
    if (!show) return
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        modifier = modifier,
        sheetState = sheetState,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        containerColor = scheme.surface,
        contentColor = scheme.onSurface,
        scrimColor = Color.Black.copy(alpha = 0.5f),
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(top = 12.dp, bottom = 8.dp)
                    .size(width = 40.dp, height = 4.dp)
                    .clip(CircleShape)
                    .background(scheme.outline)
            )
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp)
                .padding(bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (danger) semantics.error else scheme.primary,
                    modifier = Modifier.size(22.dp)
                )
            }
            Text(text = title, style = TarisType.h3, color = scheme.onSurface)
            Text(text = message, style = TarisType.bodySm, color = scheme.onSurfaceVariant)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                TarisKitButton(
                    text = cancelLabel,
                    onClick = onDismiss,
                    modifier = Modifier.weight(1f),
                    variant = TarisButtonVariant.OUTLINE,
                    size = TarisButtonSize.MD,
                    enabled = !busy,
                    block = false
                )
                TarisKitButton(
                    text = confirmLabel,
                    onClick = onConfirm,
                    modifier = Modifier.weight(1f),
                    variant = if (danger) TarisButtonVariant.ERROR_SOFT else TarisButtonVariant.SOLID,
                    size = TarisButtonSize.MD,
                    enabled = !busy,
                    loading = busy,
                    block = false
                )
            }
        }
    }
}

package org.pilss.mobile.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.TarisColors

/**
 * RN UIInput parity (Stage 13B): micro uppercase label above (gap 6),
 * r16 field on surface with 1dp outline border (2dp primary when
 * focused, error color on error), leading icon 20 (primary when
 * focused, textDisabled otherwise), 16px text with py16, trailing
 * secure-eye 22, caption error below in the offline tone.
 */
@Composable
fun TarisKitInput(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    leadingIcon: ImageVector? = null,
    isError: Boolean = false,
    errorText: String? = null,
    enabled: Boolean = true,
    isPassword: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    onDone: (() -> Unit)? = null,
    singleLine: Boolean = true,
    maxLength: Int? = null,
    /** Extra modifiers for the inner text field (autofill semantics). */
    textFieldModifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    var focused by remember { mutableStateOf(false) }
    var passwordVisible by remember { mutableStateOf(false) }

    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = label.uppercase(),
            style = TarisType.micro,
            color = scheme.onSurfaceVariant
        )
        Box(modifier = Modifier.padding(top = 6.dp)) {
            val borderWidth = if (focused) 2.dp else 1.dp
            val borderColor = when {
                isError -> semantics.error
                focused -> scheme.primary
                else -> scheme.outline
            }
            val shape = RoundedCornerShape(16.dp)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .clip(shape)
                    .background(scheme.surface)
                    .border(borderWidth, borderColor, shape)
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (leadingIcon != null) {
                    Icon(
                        imageVector = leadingIcon,
                        contentDescription = null,
                        tint = if (focused) scheme.primary else tarisTextDisabled(),
                        modifier = Modifier.size(20.dp)
                    )
                }
                Box(modifier = Modifier.weight(1f)) {
                    BasicTextField(
                        value = value,
                        onValueChange = { next ->
                            onValueChange(if (maxLength != null) next.take(maxLength) else next)
                        },
                        enabled = enabled,
                        modifier = textFieldModifier
                            .fillMaxWidth()
                            .onFocusChanged { focused = it.isFocused },
                        textStyle = TarisType.body.copy(color = scheme.onSurface),
                        keyboardOptions = KeyboardOptions(
                            keyboardType = keyboardType,
                            imeAction = if (onDone != null) {
                                androidx.compose.ui.text.input.ImeAction.Done
                            } else {
                                androidx.compose.ui.text.input.ImeAction.Default
                            }
                        ),
                        keyboardActions = if (onDone != null) {
                            KeyboardActions(onDone = { onDone() })
                        } else {
                            keyboardActions
                        },
                        visualTransformation = if (isPassword && !passwordVisible) {
                            PasswordVisualTransformation()
                        } else {
                            VisualTransformation.None
                        },
                        singleLine = singleLine,
                        cursorBrush = SolidColor(scheme.primary),
                        decorationBox = { inner ->
                            Box(
                                modifier = Modifier.padding(vertical = 16.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (value.isEmpty()) {
                                    Text(
                                        text = placeholder,
                                        style = TarisType.body,
                                        color = tarisTextDisabled()
                                    )
                                }
                                inner()
                            }
                        }
                    )
                }
                if (isPassword) {
                    IconButton(
                        onClick = { passwordVisible = !passwordVisible },
                        modifier = Modifier.size(36.dp)
                    ) {
                        Icon(
                            imageVector = if (passwordVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                            contentDescription = if (passwordVisible) "Hide password" else "Show password",
                            tint = scheme.onSurfaceVariant,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
            }
        }
        if (isError && errorText != null) {
            Text(
                text = errorText,
                style = TarisType.caption,
                color = semantics.error,
                modifier = Modifier.padding(top = 6.dp)
            )
        }
    }
}

/**
 * RN switch row parity: min-h 44, py6, body16 label with optional
 * caption description; track outline→primary, thumb
 * onPrimary/textSecondary.
 */
@Composable
fun TarisSwitchRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    description: String? = null,
    enabled: Boolean = true
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 44.dp)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(
            modifier = Modifier.weight(1f).padding(end = 12.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = label,
                style = TarisType.body,
                color = if (enabled) scheme.onSurface else tarisTextDisabled()
            )
            if (description != null) {
                Text(
                    text = description,
                    style = TarisType.caption,
                    color = scheme.onSurfaceVariant
                )
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = if (enabled) onCheckedChange else null,
            enabled = enabled,
            colors = SwitchDefaults.colors(
                checkedTrackColor = scheme.primary,
                checkedThumbColor = scheme.onPrimary,
                checkedBorderColor = scheme.primary,
                uncheckedTrackColor = scheme.outline,
                uncheckedThumbColor = scheme.onSurfaceVariant,
                uncheckedBorderColor = scheme.outline,
                disabledCheckedTrackColor = scheme.primary.copy(alpha = 0.38f),
                disabledUncheckedTrackColor = scheme.outline.copy(alpha = 0.38f),
                disabledUncheckedThumbColor = scheme.onSurfaceVariant.copy(alpha = 0.38f)
            )
        )
    }
}

/** RN UIKeyRow: micro uppercase label ↔ value, py4, space-between. */
@Composable
fun TarisKeyRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    valueStyle: TextStyle = TarisType.metricSm,
    valueColor: Color? = null
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label.uppercase(),
            style = TarisType.micro,
            color = scheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = valueStyle,
            color = valueColor ?: scheme.onSurface,
            maxLines = 1
        )
    }
}

/** RN PilssStatusLine: labelSmall uppercase ↔ metric/body value. */
@Composable
fun TarisStatusLine(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    metricValue: Boolean = true
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = scheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = if (metricValue) TarisType.metricSm else TarisType.body,
            color = scheme.onSurface,
            maxLines = 1
        )
    }
}

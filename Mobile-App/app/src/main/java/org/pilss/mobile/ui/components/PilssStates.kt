package org.pilss.mobile.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.theme.PilssSpacing

/** Centered loading state with an optional label (RN metrics: pad 24, gap 16). */
@Composable
fun PilssLoadingIndicator(
    modifier: Modifier = Modifier,
    label: String? = null,
    /** Spinner accent — pass amber for in-flight connection work. */
    accent: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.primary
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(PilssSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        CircularProgressIndicator(
            modifier = Modifier.size(36.dp),
            color = accent
        )
        if (label != null) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

/** Empty state placeholder (RN metrics: wrap pad 24, gap 4, centered). */
@Composable
fun PilssEmptyState(
    title: String,
    message: String,
    modifier: Modifier = Modifier
) {
    PilssStateColumn(modifier = modifier, title = title, message = message)
}

/** Error state with optional retry action (RN retry is the primary button). */
@Composable
fun PilssErrorState(
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    retryLabel: String? = null,
    onRetry: (() -> Unit)? = null
) {
    PilssStateColumn(modifier = modifier, title = title, message = message) {
        if (retryLabel != null && onRetry != null) {
            PilssPrimaryButton(text = retryLabel, onClick = onRetry)
        }
    }
}

@Composable
private fun PilssStateColumn(
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit = {}
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(PilssSpacing.lg),
        contentAlignment = Alignment.Center
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            content()
        }
    }
}

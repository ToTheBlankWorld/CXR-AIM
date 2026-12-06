package org.pilss.mobile.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import org.pilss.mobile.core.camera.CameraStreamState
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * CAMERA MONITOR (Stage 13E RN parity frame): design-system card,
 * r12 4:3 preview well on surfaceSecondary, centered state overlays
 * (mono CONNECTING TO CAMERA text, WAITING FOR VIDEO / CAMERA
 * OFFLINE labels, error + hug RETRY inside the overlay). Read-only
 * MJPEG display only — never analyzed, stored, or proxied.
 */
@Composable
fun CameraMonitorCard(viewModel: CameraMonitorViewModel) {
    val state by viewModel.uiState.collectAsState()

    // Lifecycle rule (Stage 12): the stream runs ONLY while this card is
    // resumed (LIVE tab visible + app foreground).
    LifecycleResumeEffect(Unit) {
        viewModel.start()
        onPauseOrDispose { viewModel.stop() }
    }

    // Double-buffered frame: keep the last good bitmap on screen while
    // the next frame decodes (no blank flashes between MJPEG frames).
    var shownBitmap by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
    val decoded = state.decodedBitmap
    if (decoded != null) shownBitmap = decoded

    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "CAMERA MONITOR",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            PilssStatusIndicator(
                label = "Camera",
                status = when (state.streamState) {
                    CameraStreamState.STREAMING -> PilssStatus.ONLINE
                    CameraStreamState.CONNECTING, CameraStreamState.NO_FRAME -> PilssStatus.CONNECTING
                    CameraStreamState.OFFLINE, CameraStreamState.ERROR -> PilssStatus.OFFLINE
                    CameraStreamState.STOPPED -> PilssStatus.PENDING
                }
            )
        }

        Spacer(modifier = Modifier.height(8.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(4f / 3f)
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant)
                .semantics {
                    contentDescription = when (state.streamState) {
                        CameraStreamState.STREAMING -> "Live camera preview from TARIS workstation."
                        else -> "Camera preview not available. Status: ${state.streamState.name.lowercase()}."
                    }
                }
        ) {
            val bitmap = if (state.streamState == CameraStreamState.STREAMING) {
                decoded ?: shownBitmap
            } else {
                null
            }
            if (bitmap != null) {
                Image(
                    bitmap = bitmap.asImageBitmap(),
                    contentDescription = null,
                    modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Fit
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    when (state.streamState) {
                        CameraStreamState.CONNECTING -> Text(
                            text = "CONNECTING TO CAMERA",
                            style = PilssTextStyles.MetricSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        CameraStreamState.NO_FRAME -> Text(
                            text = "WAITING FOR VIDEO",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        CameraStreamState.OFFLINE -> Text(
                            text = "CAMERA OFFLINE",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        CameraStreamState.ERROR -> {
                            Text(
                                text = "CAMERA STREAM UNAVAILABLE",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.error
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                            PilssSecondaryButton(
                                text = "RETRY",
                                onClick = viewModel::retry
                            )
                        }
                        CameraStreamState.STOPPED, CameraStreamState.STREAMING -> Unit
                    }
                }
            }
        }
    }
}

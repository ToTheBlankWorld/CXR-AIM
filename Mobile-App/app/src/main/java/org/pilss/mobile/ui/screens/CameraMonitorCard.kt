package org.pilss.mobile.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.compose.ui.graphics.asImageBitmap
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.camera.CameraStreamState
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.RealtimeStatusBadge
import org.pilss.mobile.ui.components.ShotPlot
import org.pilss.mobile.ui.components.TargetVisualizer

/**
 * CAMERA MONITOR (Stage 11): read-only MJPEG preview from the workstation's
 * existing `/camera/stream` endpoint. DISPLAY ONLY — frames are decoded and
 * shown; never analyzed, stored, or proxied. The stream state is separate
 * from session authority.
 */
@Composable
fun CameraMonitorCard(viewModel: CameraMonitorViewModel) {
    val state by viewModel.uiState.collectAsState()

    // Lifecycle rule (Stage 12): the stream runs ONLY while this card is
    // resumed (LIVE tab visible + app foreground). Leaving the tab or
    // backgrounding stops the stream; returning restarts it. Lifecycle-aware
    // effects fire on both composable entry and activity resume/pause.
    LifecycleResumeEffect(Unit) {
        viewModel.start()
        onPauseOrDispose { viewModel.stop() }
    }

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
            when (state.streamState) {
                CameraStreamState.STREAMING -> org.pilss.mobile.ui.components.PilssStatusIndicator(
                    label = "Camera", status = org.pilss.mobile.ui.components.PilssStatus.ONLINE
                )
                CameraStreamState.CONNECTING, CameraStreamState.NO_FRAME ->
                    org.pilss.mobile.ui.components.PilssStatusIndicator(
                        label = "Camera",
                        status = org.pilss.mobile.ui.components.PilssStatus.CONNECTING
                    )
                CameraStreamState.OFFLINE, CameraStreamState.ERROR ->
                    org.pilss.mobile.ui.components.PilssStatusIndicator(
                        label = "Camera", status = org.pilss.mobile.ui.components.PilssStatus.OFFLINE
                    )
                CameraStreamState.STOPPED ->
                    org.pilss.mobile.ui.components.PilssStatusIndicator(
                        label = "Camera", status = org.pilss.mobile.ui.components.PilssStatus.PENDING
                    )
            }
        }

        Spacer(modifier = Modifier.height(org.pilss.mobile.ui.theme.PilssSpacing.sm))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(4f / 3f)
                .semantics {
                    contentDescription = when (state.streamState) {
                        CameraStreamState.STREAMING -> "Live camera preview from TARIS workstation."
                        else -> "Camera preview not available. Status: ${state.streamState.name.lowercase()}."
                    }
                }
        ) {
            val frame = state.latestFrame
            if (state.streamState == CameraStreamState.STREAMING && frame != null) {
                val bitmap = state.decodedBitmap
                if (bitmap != null) {
                    Image(
                        bitmap = bitmap.asImageBitmap(),
                        contentDescription = null,
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Fit
                    )
                }
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .align(Alignment.Center),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    when (state.streamState) {
                        CameraStreamState.CONNECTING ->
                            PilssLoadingIndicator(label = "CONNECTING TO CAMERA")
                        CameraStreamState.NO_FRAME ->
                            Text(
                                text = "WAITING FOR VIDEO",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        CameraStreamState.OFFLINE ->
                            Text(
                                text = "CAMERA OFFLINE",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        CameraStreamState.ERROR ->
                            Text(
                                text = "CAMERA STREAM UNAVAILABLE",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.error
                            )
                        CameraStreamState.STOPPED -> Unit
                        CameraStreamState.STREAMING -> Unit
                    }
                }
            }
        }

        if (state.streamState == CameraStreamState.ERROR) {
            org.pilss.mobile.ui.components.PilssSecondaryButton(
                text = "RETRY",
                onClick = viewModel::retry,
                modifier = Modifier.fillMaxWidth().padding(top = org.pilss.mobile.ui.theme.PilssSpacing.sm)
            )
        }
    }
}

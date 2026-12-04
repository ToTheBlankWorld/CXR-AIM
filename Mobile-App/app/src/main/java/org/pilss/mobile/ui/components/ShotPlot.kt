package org.pilss.mobile.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.data.dto.ShotDto

/**
 * Shot-position plot (Stage 8): renders AUTHORITATIVE backend coordinates
 * only. x_calibrated/y_calibrated are millimeters in the target frame with
 * the same orientation the web client uses on canvas (x → right,
 * y → down, LiveTargetView.tsx mapping). This is a position plot — it does
 * NOT draw scoring rings (ring geometry is backend/CV territory) and does
 * not compute anything.
 *
 * The plot is a pure function of the shots list: Compose only re-draws it
 * when the shot state actually changes.
 */
@Composable
fun ShotPlot(
    shots: List<ShotDto>,
    modifier: Modifier = Modifier
) {
    val plotShots = shots.filter { it.xCalibrated != null && it.yCalibrated != null }
    val frameColor = MaterialTheme.colorScheme.outline
    val gridColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
    // TARIS palette with preserved meaning: primary = latest shot,
    // success = valid shots, error = invalid shots.
    val latestColor = MaterialTheme.colorScheme.primary
    val validColor = MaterialTheme.colorScheme.secondary
    val invalidColor = MaterialTheme.colorScheme.error
    val latestId = plotShots.lastOrNull()?.id

    val description = buildString {
        append("Shot position plot with ${plotShots.size} plotted shots in millimeters from target center")
    }

    Box(modifier = modifier.semantics { contentDescription = description }) {
        Canvas(modifier = Modifier.fillMaxSize().aspectRatio(1f)) {
            val extent = plotShots.fold(100f) { acc, s ->
                maxOf(acc, kotlin.math.abs(s.xCalibrated!!.toFloat()), kotlin.math.abs(s.yCalibrated!!.toFloat()))
            } * 1.15f // padding
            val center = Offset(size.width / 2f, size.height / 2f)
            val scale = size.minDimension / 2f / extent

            // frame
            drawRoundRect(
                color = frameColor,
                topLeft = Offset(8f, 8f),
                size = androidx.compose.ui.geometry.Size(size.width - 16f, size.height - 16f),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(24f, 24f),
                style = Stroke(width = 3f)
            )
            // axes
            drawLine(gridColor, Offset(center.x, 8f), Offset(center.x, size.height - 8f), strokeWidth = 2f)
            drawLine(gridColor, Offset(8f, center.y), Offset(size.width - 8f, center.y), strokeWidth = 2f)

            plotShots.forEach { shot ->
                val x = center.x + shot.xCalibrated!!.toFloat() * scale
                val y = center.y + shot.yCalibrated!!.toFloat() * scale
                val isLatest = shot.id == latestId
                val color = when {
                    !shot.isValid -> invalidColor
                    isLatest -> latestColor
                    else -> validColor
                }
                val radius = if (isLatest) 10f else 6f
                if (shot.isValid) {
                    drawCircle(color = color, radius = radius, center = Offset(x, y))
                } else {
                    drawCircle(
                        color = color, radius = radius, center = Offset(x, y),
                        style = Stroke(width = 3f)
                    )
                }
                if (isLatest) {
                    drawCircle(
                        color = color, radius = radius + 6f, center = Offset(x, y),
                        style = Stroke(width = 2f)
                    )
                }
            }
        }
    }
}

package org.pilss.mobile.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.ui.theme.TarisColors
import kotlin.math.max

/**
 * ShotPlot — RN parity (Stage 13E). Backend x/y_calibrated are
 * millimetres from the target's TOP-LEFT corner (NOT its centre), so
 * the auto-fitted bounds map them straight into the rounded frame:
 * extent = max(100, max(x), max(y)) * 1.12 (signed), mapped from an
 * 8dp inset. Markers scale with plot size: valid filled success,
 * latest filled primary + ring, invalid error ring (even latest).
 * Frame: r24 stroke 3dp outline; axes outline@75% stroke 2dp.
 */
@Composable
fun ShotPlot(
    shots: List<ShotDto>,
    modifier: Modifier = Modifier
) {
    val plotShots = shots.filter { it.xCalibrated != null && it.yCalibrated != null }
    val frameColor = MaterialTheme.colorScheme.outline
    val gridColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
    val latestColor = MaterialTheme.colorScheme.primary
    val validColor = TarisColors.current.success
    val invalidColor = TarisColors.current.error
    val latestId = plotShots.lastOrNull()?.id

    val description =
        "Shot position plot with ${plotShots.size} plotted shots in millimeters from target center"

    Box(modifier = modifier.semantics { contentDescription = description }) {
        Canvas(modifier = Modifier.fillMaxSize().aspectRatio(1f)) {
            val extent = max(
                100f,
                max(
                    plotShots.maxOfOrNull { it.xCalibrated!!.toFloat() } ?: 0f,
                    plotShots.maxOfOrNull { it.yCalibrated!!.toFloat() } ?: 0f
                )
            ) * 1.12f
            val inset = 8.dp.toPx()
            val inner = size.minDimension - inset * 2f
            val half = size.minDimension / 2f
            fun toPx(v: Float): Float = inset + (v / extent) * inner
            val shotR = (size.minDimension * 0.02f).coerceIn(2.5.dp.toPx(), 5.dp.toPx())

            drawRoundRect(
                color = frameColor,
                topLeft = Offset(inset, inset),
                size = Size(inner, inner),
                cornerRadius = CornerRadius(24.dp.toPx(), 24.dp.toPx()),
                style = Stroke(width = 3.dp.toPx())
            )
            drawLine(gridColor, Offset(inset, half), Offset(size.minDimension - inset, half), strokeWidth = 2.dp.toPx())
            drawLine(gridColor, Offset(half, inset), Offset(half, size.minDimension - inset), strokeWidth = 2.dp.toPx())

            plotShots.forEach { shot ->
                val cx = toPx(shot.xCalibrated!!.toFloat())
                val cy = toPx(shot.yCalibrated!!.toFloat())
                val pos = Offset(cx, cy)
                when {
                    shot.isValid && shot.id == latestId -> {
                        drawCircle(color = latestColor, radius = shotR * 1.4f, center = pos)
                        drawCircle(
                            color = latestColor, radius = shotR * 2.2f, center = pos,
                            style = Stroke(width = 2.dp.toPx())
                        )
                    }
                    !shot.isValid -> {
                        drawCircle(
                            color = invalidColor, radius = shotR, center = pos,
                            style = Stroke(width = 2.dp.toPx())
                        )
                    }
                    else -> {
                        drawCircle(color = validColor, radius = shotR, center = pos)
                    }
                }
            }
        }
    }
}

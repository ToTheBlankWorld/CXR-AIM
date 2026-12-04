package org.pilss.mobile.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import org.pilss.mobile.data.dto.BullseyeDto
import org.pilss.mobile.data.dto.PolygonRegionDto
import org.pilss.mobile.data.dto.ScoringRegionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.TargetDefinitionDto

/**
 * Deterministic mm→canvas transform (Stage 11). Target-space millimeters
 * are relative to the sheet TOP-LEFT with x → right, y → down (the exact
 * convention the web virtual target uses: canvasX = x_mm * drawW/width_mm).
 *
 * The transform preserves aspect ratio: the target sheet is fit inside the
 * canvas (letterboxed), never stretched, and the scale is identical on
 * both axes.
 */
data class TargetTransform(val scale: Float, val offsetX: Float, val offsetY: Float) {
    fun toCanvas(xMm: Double, yMm: Double): Offset = Offset(
        offsetX + xMm.toFloat() * scale,
        offsetY + yMm.toFloat() * scale
    )

    companion object {
        fun forCanvas(
            canvasWidth: Float,
            canvasHeight: Float,
            widthMm: Double,
            heightMm: Double
        ): TargetTransform {
            val safeW = if (widthMm <= 0.0) 500.0 else widthMm
            val safeH = if (heightMm <= 0.0) 500.0 else heightMm
            val scale = minOf(canvasWidth / safeW.toFloat(), canvasHeight / safeH.toFloat())
            val offsetX = (canvasWidth - (safeW.toFloat() * scale)) / 2f
            val offsetY = (canvasHeight - (safeH.toFloat() * scale)) / 2f
            return TargetTransform(scale, offsetX, offsetY)
        }
    }
}

/**
 * Stage 11 authoritative target visualizer. Renders ONLY what the backend
 * provides via `GET /api/v1/targets/{target_type}`:
 * bullseye rings, rectangular scoring regions, polygon regions, plus shot
 * markers at their authoritative x/y_calibrated positions. No scoring, no
 * zone inference — the workstation remains the scoring authority.
 *
 * When [geometry] is null the caller should fall back to the truthful
 * position plot (no fabricated rings).
 */
@Composable
fun TargetVisualizer(
    geometry: TargetDefinitionDto?,
    shots: List<ShotDto>,
    modifier: Modifier = Modifier
) {
    // Domain meaning preserved on the TARIS palette: primary highlights
    // the latest shot/rings, success marks valid shots, error marks
    // invalid ones.
    val latestColor = MaterialTheme.colorScheme.primary
    val ringColor = latestColor.copy(alpha = 0.55f)
    val regionColor = MaterialTheme.colorScheme.outline
    val polygonFillColor = latestColor.copy(alpha = 0.20f)
    val validColor = MaterialTheme.colorScheme.secondary
    val invalidColor = MaterialTheme.colorScheme.error
    val latestId = shots.lastOrNull()?.id
    val plotted = shots.count { it.xCalibrated != null && it.yCalibrated != null }

    val description = buildString {
        append("Target visualization showing $plotted shots")
        if (geometry?.widthMm != null && geometry.heightMm != null) {
            append(" on a ${geometry.widthMm.toInt()} by ${geometry.heightMm.toInt()} millimeter target")
        }
        val latest = shots.lastOrNull()
        if (latest?.xCalibrated != null && latest.yCalibrated != null) {
            append(". Latest shot at X ${"%.1f".format(latest.xCalibrated)} and Y ${"%.1f".format(latest.yCalibrated)} millimeters")
        }
    }

    Box(modifier = modifier.semantics { contentDescription = description }) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val geometryToUse = geometry
            if (geometryToUse == null || geometryToUse.widthMm == null || geometryToUse.heightMm == null) {
                return@Canvas // caller renders the fallback plot
            }
            val transform = TargetTransform.forCanvas(
                size.width, size.height, geometryToUse.widthMm!!, geometryToUse.heightMm!!
            )

            // Polygon regions (filled subtly)
            geometryToUse.polygonRegions.forEach { polygon: PolygonRegionDto ->
                val points = polygon.polygonMm.mapNotNull { pt ->
                    if (pt.size >= 2) transform.toCanvas(pt[0], pt[1]) else null
                }
                if (points.size >= 3) {
                    drawPath(
                        color = polygonFillColor,
                        path = androidx.compose.ui.graphics.Path().apply {
                            moveTo(points.first().x, points.first().y)
                            points.drop(1).forEach { lineTo(it.x, it.y) }
                            close()
                        }
                    )
                    drawPath(
                        color = regionColor,
                        path = androidx.compose.ui.graphics.Path().apply {
                            moveTo(points.first().x, points.first().y)
                            points.drop(1).forEach { lineTo(it.x, it.y) }
                            close()
                        },
                        style = Stroke(width = 2f)
                    )
                }
            }

            // Rectangular scoring regions
            geometryToUse.scoringRegions.forEach { region: ScoringRegionDto ->
                val p1 = transform.toCanvas(region.xMinMm, region.yMinMm)
                val p2 = transform.toCanvas(region.xMaxMm, region.yMaxMm)
                drawRect(
                    color = regionColor,
                    topLeft = p1,
                    size = Size(p2.x - p1.x, p2.y - p1.y),
                    style = Stroke(width = 2f)
                )
            }

            // Bullseye rings (largest → smallest for correct layering)
            geometryToUse.bullseyes.forEach { bullseye: BullseyeDto ->
                val center = transform.toCanvas(bullseye.centerXmm, bullseye.centerYmm)
                bullseye.rings.sortedByDescending { it.outerRadiusMm }.forEach { ring ->
                    drawCircle(
                        color = ringColor,
                        radius = (ring.outerRadiusMm * transform.scale).toFloat(),
                        center = center,
                        style = Stroke(width = 2f)
                    )
                }
                // Center dot
                drawCircle(color = ringColor, radius = 3f, center = center)
            }

            // Shot markers (authoritative coordinates)
            shots.forEach { shot ->
                val x = shot.xCalibrated ?: return@forEach
                val y = shot.yCalibrated ?: return@forEach
                val pos = transform.toCanvas(x, y)
                val isLatest = shot.id == latestId
                val color = when {
                    !shot.isValid -> invalidColor
                    isLatest -> latestColor
                    else -> validColor
                }
                val radius = if (isLatest) 9f else 5.5f
                if (shot.isValid) {
                    drawCircle(color = color, radius = radius, center = pos)
                } else {
                    drawCircle(color = color, radius = radius, center = pos, style = Stroke(width = 3f))
                }
                if (isLatest) {
                    drawCircle(color = color, radius = radius + 6f, center = pos, style = Stroke(width = 2f))
                    drawCircle(color = color.copy(alpha = 0.25f), radius = radius + 12f, center = pos)
                }
            }
        }
    }
}

package org.pilss.mobile.ui.components

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.pilss.mobile.data.dto.BullseyeDto
import org.pilss.mobile.data.dto.PolygonRegionDto
import org.pilss.mobile.data.dto.ScoringRegionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.ui.theme.TarisColors
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Deterministic mm→canvas transform. Target-space millimeters are
 * relative to the sheet TOP-LEFT with x → right, y → down. The
 * transform preserves aspect ratio (letterboxed, never stretched).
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
            val scale = min(canvasWidth / safeW.toFloat(), canvasHeight / safeH.toFloat())
            val offsetX = (canvasWidth - (safeW.toFloat() * scale)) / 2f
            val offsetY = (canvasHeight - (safeH.toFloat() * scale)) / 2f
            return TargetTransform(scale, offsetX, offsetY)
        }
    }
}

/** RN TargetOrPlot: geometry → visualizer, otherwise the shot plot. */
@Composable
fun TargetOrPlot(
    geometry: TargetDefinitionDto?,
    shots: List<ShotDto>,
    modifier: Modifier = Modifier,
    maxHeightDp: Float? = null,
    imageUrl: String? = null
) {
    if (geometry == null) {
        ShotPlot(shots = shots, modifier = modifier)
    } else {
        TargetVisualizer(
            geometry = geometry,
            shots = shots,
            modifier = modifier,
            maxHeightDp = maxHeightDp,
            imageUrl = imageUrl
        )
    }
}

/**
 * TargetVisualizer — RN parity (Stage 13E). Letterbox-fits
 * widthMm/heightMm (safe default 500mm). When a rectified target
 * photo loads it becomes the background (stretch-fill) and schematic
 * regions are skipped; shot holes then use warped image pixels
 * normalized to the photo size (±2% pad rejection). Schematic mode:
 * polygons fill primary@20% + stroke primary 2dp, rects normalized
 * stroke primary 2dp, bullseye rings primary@55% sorted desc +
 * center dot r3dp. Markers are screen-relative (unit = width/100):
 * valid success dot with black micro-stroke, latest primary dot +
 * ring + halo@25%, invalid error ring.
 */
@Composable
fun TargetVisualizer(
    geometry: TargetDefinitionDto?,
    shots: List<ShotDto>,
    modifier: Modifier = Modifier,
    maxHeightDp: Float? = null,
    imageUrl: String? = null
) {
    if (geometry == null) {
        ShotPlot(shots = shots, modifier = modifier)
        return
    }
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    val primary = scheme.primary
    val ringColor = primary.copy(alpha = 0.55f)
    val polygonFillColor = primary.copy(alpha = 0.20f)
    val validColor = semantics.success
    val invalidColor = semantics.error
    val latestId = shots.lastOrNull()?.id

    val safeW = geometry.widthMm?.takeIf { it > 0 } ?: 500.0
    val safeH = geometry.heightMm?.takeIf { it > 0 } ?: 500.0

    val description = buildString {
        append("Target visualization showing ${shots.size} shots")
        append(" on a ${fmtNum(safeW)} by ${fmtNum(safeH)} millimeter target")
        val latest = shots.lastOrNull()
        if (latest != null) {
            append(
                ". Latest shot at ${latest.xCalibrated?.let { fmtNum(it) } ?: "?"} x and " +
                    "${latest.yCalibrated?.let { fmtNum(it) } ?: "?"} y millimeters"
            )
        }
    }

    // --- Rectified photo double-buffer (shown swaps only after load) ---
    val imageBase = imageUrl?.substringBefore('?')
    var shownBitmap by remember(imageBase) { mutableStateOf<Bitmap?>(null) }
    var shownUrl by remember(imageBase) { mutableStateOf<String?>(null) }
    var pendingBitmap by remember(imageUrl) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(imageUrl) {
        if (imageUrl == null) {
            shownBitmap = null
            shownUrl = null
            pendingBitmap = null
            return@LaunchedEffect
        }
        val decoded = withContext(Dispatchers.IO) {
            decodeBitmap(imageUrl)
        }
        if (decoded != null) {
            if (shownBitmap == null || shownUrl?.substringBefore('?') != imageBase) {
                shownBitmap = decoded
                shownUrl = imageUrl
            } else {
                pendingBitmap = decoded
            }
        }
    }
    // Safety net: take a decoded pending photo after 3s regardless.
    LaunchedEffect(pendingBitmap) {
        if (pendingBitmap != null) {
            delay(3000)
            shownBitmap = pendingBitmap
            shownUrl = imageUrl
            pendingBitmap = null
        }
    }
    LaunchedEffect(pendingBitmap) {
        if (pendingBitmap != null && shownBitmap == null) {
            shownBitmap = pendingBitmap
            shownUrl = imageUrl
            pendingBitmap = null
        }
    }

    BoxWithConstraints(
        modifier = modifier.semantics { contentDescription = description }
    ) {
        val frameWidthDp = maxWidth.value
        val fittedHeightDp = if (maxHeightDp != null) {
            min(frameWidthDp * (safeH / safeW).toFloat(), maxHeightDp)
        } else {
            maxHeight.value
        }
        val frameModifier = if (maxHeightDp != null) {
            Modifier.fillMaxWidth().height(fittedHeightDp.dp)
        } else {
            Modifier.fillMaxSize()
        }
        Box(modifier = frameModifier) {
            val bitmap = shownBitmap
            Canvas(modifier = Modifier.fillMaxSize()) {
                val transform = TargetTransform.forCanvas(size.width, size.height, safeW, safeH)
                val unitDp = (size.width / density) / 100f
                val shotR = (unitDp * 1.1f).coerceIn(1.8f, 3.2f).dp.toPx()
                val strokeW = (unitDp * 0.55f).coerceIn(1f, 2.5f).dp.toPx()

                if (bitmap != null && imageUrl != null) {
                    // Photo mode: rectified photo stretch-filled as the
                    // background, then shots only in warped-pixel space.
                    drawImage(
                        image = bitmap.asImageBitmap(),
                        dstOffset = androidx.compose.ui.unit.IntOffset(0, 0),
                        dstSize = androidx.compose.ui.unit.IntSize(
                            size.width.roundToInt(), size.height.roundToInt()
                        )
                    )
                    val iw = bitmap.width.toFloat()
                    val ih = bitmap.height.toFloat()
                    shots.forEach { shot ->
                        val wx = shot.xWarped ?: return@forEach
                        val wy = shot.yWarped ?: return@forEach
                        val px = (wx / iw * size.width).toFloat()
                        val py = (wy / ih * size.height).toFloat()
                        if (px < -size.width * 0.02f || px > size.width * 1.02f ||
                            py < -size.height * 0.02f || py > size.height * 1.02f
                        ) {
                            return@forEach
                        }
                        drawShotMarker(
                            pos = Offset(px, py),
                            shot = shot,
                            isLatest = shot.id == latestId,
                            latestColor = primary,
                            validColor = validColor,
                            invalidColor = invalidColor,
                            shotR = shotR,
                            strokeW = strokeW
                        )
                    }
                } else {
                    // Schematic mode.
                    geometry.polygonRegions.forEach { polygon: PolygonRegionDto ->
                        val points = polygon.polygonMm.mapNotNull { pt ->
                            if (pt.size >= 2) transform.toCanvas(pt[0], pt[1]) else null
                        }
                        if (points.size >= 3) {
                            val path = Path().apply {
                                moveTo(points.first().x, points.first().y)
                                points.drop(1).forEach { lineTo(it.x, it.y) }
                                close()
                            }
                            drawPath(color = polygonFillColor, path = path)
                            drawPath(color = primary, path = path, style = Stroke(width = 2.dp.toPx()))
                        }
                    }
                    geometry.scoringRegions.forEach { region: ScoringRegionDto ->
                        val xMin = min(region.xMinMm, region.xMaxMm)
                        val xMax = max(region.xMinMm, region.xMaxMm)
                        val yMin = min(region.yMinMm, region.yMaxMm)
                        val yMax = max(region.yMinMm, region.yMaxMm)
                        val p1 = transform.toCanvas(xMin, yMin)
                        drawRect(
                            color = primary,
                            topLeft = p1,
                            size = Size(
                                abs((xMax - xMin) * transform.scale).toFloat(),
                                abs((yMax - yMin) * transform.scale).toFloat()
                            ),
                            style = Stroke(width = 2.dp.toPx())
                        )
                    }
                    geometry.bullseyes.forEach { bullseye: BullseyeDto ->
                        val center = transform.toCanvas(bullseye.centerXmm, bullseye.centerYmm)
                        bullseye.rings.sortedByDescending { it.outerRadiusMm }.forEach { ring ->
                            drawCircle(
                                color = ringColor,
                                radius = (ring.outerRadiusMm * transform.scale).toFloat(),
                                center = center,
                                style = Stroke(width = 2.dp.toPx())
                            )
                        }
                        drawCircle(color = ringColor, radius = 3.dp.toPx(), center = center)
                    }
                    shots.forEach { shot ->
                        val x = shot.xCalibrated ?: return@forEach
                        val y = shot.yCalibrated ?: return@forEach
                        drawShotMarker(
                            pos = transform.toCanvas(x, y),
                            shot = shot,
                            isLatest = shot.id == latestId,
                            latestColor = primary,
                            validColor = validColor,
                            invalidColor = invalidColor,
                            shotR = shotR,
                            strokeW = strokeW
                        )
                    }
                }
            }
        }
    }
}

private fun DrawScope.drawShotMarker(
    pos: Offset,
    shot: ShotDto,
    isLatest: Boolean,
    latestColor: Color,
    validColor: Color,
    invalidColor: Color,
    shotR: Float,
    strokeW: Float
) {
    when {
        shot.isValid && isLatest -> {
            drawCircle(color = latestColor.copy(alpha = 0.25f), radius = shotR * 3f, center = pos)
            drawCircle(color = latestColor, radius = shotR * 1.4f, center = pos)
            drawCircle(
                color = latestColor, radius = shotR * 2.2f, center = pos,
                style = Stroke(width = strokeW)
            )
        }
        shot.isValid -> {
            drawCircle(color = validColor, radius = shotR, center = pos)
            drawCircle(
                color = Color.Black.copy(alpha = 0.45f), radius = shotR, center = pos,
                style = Stroke(width = 1.dp.toPx())
            )
        }
        else -> {
            drawCircle(
                color = invalidColor, radius = shotR, center = pos,
                style = Stroke(width = maxOf(1.5.dp.toPx(), strokeW))
            )
        }
    }
}

private fun decodeBitmap(url: String): Bitmap? = runCatching {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 10_000
    connection.readTimeout = 15_000
    connection.inputStream.use { BitmapFactory.decodeStream(it) }
}.getOrNull()

/** JS-style number formatting for accessibility copy (500 not 500.0). */
private fun fmtNum(v: Double): String =
    if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()

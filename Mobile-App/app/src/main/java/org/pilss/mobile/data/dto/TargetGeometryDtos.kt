package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

/**
 * Authoritative target geometry (Stage 11) — mirrors the backend
 * TargetDefinition model served by `GET /api/v1/targets/{target_id}`
 * (the same JSON the web virtual target renders). All coordinates are in
 * target-space millimeters relative to the sheet TOP-LEFT, x right,
 * y down. Parsing is tolerant: the backend definition evolves.
 */
@Serializable
data class TargetDefinitionDto(
    val name: String? = null,
    @SerialName("width_mm") val widthMm: Double? = null,
    @SerialName("height_mm") val heightMm: Double? = null,
    val bullseyes: List<BullseyeDto> = emptyList(),
    @SerialName("scoring_regions") val scoringRegions: List<ScoringRegionDto> = emptyList(),
    @SerialName("polygon_regions") val polygonRegions: List<PolygonRegionDto> = emptyList()
)

@Serializable
data class BullseyeDto(
    val id: Int,
    @SerialName("center_x_mm") val centerXmm: Double,
    @SerialName("center_y_mm") val centerYmm: Double,
    val rings: List<TargetRingDto> = emptyList()
)

@Serializable
data class TargetRingDto(
    val value: Int,
    @SerialName("outer_radius_mm") val outerRadiusMm: Double,
    val color: String? = null
)

@Serializable
data class ScoringRegionDto(
    val id: Int,
    val name: String? = null,
    val value: Int,
    @SerialName("x_min_mm") val xMinMm: Double,
    @SerialName("y_min_mm") val yMinMm: Double,
    @SerialName("x_max_mm") val xMaxMm: Double,
    @SerialName("y_max_mm") val yMaxMm: Double
)

@Serializable
data class PolygonRegionDto(
    val id: Int,
    val name: String? = null,
    val value: Int,
    @SerialName("polygon_mm") val polygonMm: List<List<Double>> = emptyList()
)

/** Tolerant parsing for the target definition JSON. */
object TargetGeometryJson {
    val json: Json = Json { ignoreUnknownKeys = true }

    fun parse(element: JsonElement): TargetDefinitionDto? = try {
        json.decodeFromJsonElement(TargetDefinitionDto.serializer(), element)
    } catch (e: Exception) {
        null
    }
}

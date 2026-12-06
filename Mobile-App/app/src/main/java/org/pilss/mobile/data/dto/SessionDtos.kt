/**
 * Data layer — DTOs (kotlinx-serialization models mirroring backend
 * response schemas; see docs/mobile/API_CONTRACT.md).
 */
package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Real PILSS session (backend SessionResponse). Parsing is TOLERANT to
 * unknown fields: data DTOs must not crash when the backend adds fields.
 */
@Serializable
data class SessionDto(
    val id: String,
    val name: String,
    val status: String,
    val description: String? = null,
    @SerialName("target_type") val targetType: String? = null,
    @SerialName("unit_number") val unitNumber: String? = null,
    @SerialName("session_date") val sessionDate: String? = null,
    @SerialName("target_count") val targetCount: Int? = null,
    @SerialName("session_range") val sessionRange: String? = null,
    @SerialName("drill_type") val drillType: String? = null,
    @SerialName("bullets_per_drill") val bulletsPerDrill: Int? = null,
    @SerialName("bullet_caliber") val bulletCaliber: Double? = null,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null
)

/**
 * Real PILSS shot (backend ShotResponse, SessionPoint-backed). Coordinate
 * units are millimeters from target center as produced by the CV pipeline
 * — mobile NEVER recomputes scores.
 */
@Serializable
data class ShotDto(
    val id: String,
    @SerialName("session_id") val sessionId: String,
    @SerialName("shot_number") val shotNumber: Int,
    @SerialName("x_calibrated") val xCalibrated: Double? = null,
    @SerialName("y_calibrated") val yCalibrated: Double? = null,
    @SerialName("x_warped") val xWarped: Double? = null,
    @SerialName("y_warped") val yWarped: Double? = null,
    val score: Int? = null,
    @SerialName("decimal_score") val decimalScore: Double? = null,
    @SerialName("distance_to_center_mm") val distanceToCenterMm: Double? = null,
    @SerialName("zone_name") val zoneName: String? = null,
    @SerialName("is_valid") val isValid: Boolean = true,
    val lane: Int? = null,
    @SerialName("shooter_id") val shooterId: String? = null,
    @SerialName("created_at") val createdAt: String? = null
)

/** Real PILSS statistics (backend StatisticsResponse). */
@Serializable
data class StatisticsDto(
    @SerialName("total_shots") val totalShots: Int,
    @SerialName("average_diameter_px") val averageDiameterPx: Double? = null,
    @SerialName("largest_diameter_px") val largestDiameterPx: Double? = null,
    @SerialName("smallest_diameter_px") val smallestDiameterPx: Double? = null,
    @SerialName("last_shot_time") val lastShotTime: String? = null,
    @SerialName("session_status") val sessionStatus: String? = null,
    @SerialName("camera_status") val cameraStatus: String? = null
)

/** Real camera status from `GET /api/v1/camera/ping` (Stage 9). */
@Serializable
data class CameraPingDto(
    val online: Boolean,
    val width: Int? = null,
    val height: Int? = null
)

/** AI verifier configuration state from `GET /api/v1/config/ai-verifier`. */
@Serializable
data class AiVerifierDto(
    val enabled: Boolean
)

/** Developer audit-log entry from `GET /admin/audit-logs` (Stage 9). */
@Serializable
data class AuditLogDto(
    val id: String,
    val username: String? = null,
    val action: String,
    val detail: String? = null,
    @SerialName("ip_address") val ipAddress: String? = null,
    @SerialName("created_at") val createdAt: String? = null
)

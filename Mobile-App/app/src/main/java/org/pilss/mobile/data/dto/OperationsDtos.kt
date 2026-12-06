/**
 * Data layer — DTOs for the instructor operations surface (units,
 * candidates, candidate profile/image, session start, shot validity).
 *
 * Mirrors backend/app/routers/operations.py and the existing
 * /api/v1/units, /api/v1/shooters and /api/v1/shots contracts. Parsing is
 * tolerant: unknown fields never crash older/newer app builds.
 */
package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class UnitSummaryDto(
    @SerialName("unit_number") val unitNumber: String,
    @SerialName("display_name") val displayName: String? = null,
    @SerialName("is_display_only") val isDisplayOnly: Boolean = false,
    @SerialName("personnel_count") val personnelCount: Int = 0,
    @SerialName("active_count") val activeCount: Int = 0,
    @SerialName("unit_avg_score") val unitAvgScore: Double? = null,
    @SerialName("attendance_rate") val attendanceRate: String? = null,
    @SerialName("top_shooter_name") val topShooterName: String? = null,
    @SerialName("top_shooter_score") val topShooterScore: Double? = null
)

@Serializable
data class CandidateDto(
    val id: String? = null,
    @SerialName("shooter_id") val shooterId: String,
    @SerialName("shooter_name") val shooterName: String? = null,
    val rank: String? = null,
    @SerialName("badge_number") val badgeNumber: String? = null,
    @SerialName("unit_number") val unitNumber: String? = null,
    val status: String? = null,
    @SerialName("current_weapon") val currentWeapon: String? = null,
    @SerialName("joined_date") val joinedDate: String? = null,
    @SerialName("avatar_url") val avatarUrl: String? = null,
    @SerialName("overall_avg_score") val overallAvgScore: Double? = null,
    @SerialName("sessions_conducted") val sessionsConducted: Int? = null,
    @SerialName("sessions_present") val sessionsPresent: Int? = null,
    @SerialName("sessions_absent") val sessionsAbsent: Int? = null
) {
    val displayName: String
        get() = shooterName?.takeIf { it.isNotBlank() } ?: shooterId
}

@Serializable
data class ShooterProfileIdentityDto(
    @SerialName("shooter_id") val shooterId: String? = null,
    val name: String? = null,
    val rank: String? = null,
    @SerialName("badge_number") val badgeNumber: String? = null,
    @SerialName("unit_number") val unitNumber: String? = null,
    @SerialName("current_weapon") val currentWeapon: String? = null,
    @SerialName("joined_date") val joinedDate: String? = null,
    val status: String? = null,
    @SerialName("avatar_url") val avatarUrl: String? = null
)

@Serializable
data class ShooterProfileStatsDto(
    @SerialName("overall_avg_score") val overallAvgScore: Double? = null,
    @SerialName("sessions_conducted") val sessionsConducted: Int? = null,
    @SerialName("sessions_present") val sessionsPresent: Int? = null,
    @SerialName("sessions_absent") val sessionsAbsent: Int? = null,
    @SerialName("trend_delta") val trendDelta: Double? = null,
    @SerialName("unit_rank") val unitRank: Int? = null,
    @SerialName("total_unit_shooters") val totalUnitShooters: Int? = null
)

@Serializable
data class ShooterSessionLogDto(
    val id: String? = null,
    @SerialName("session_date") val sessionDate: String? = null,
    val status: String? = null,
    @SerialName("grouping_score") val groupingScore: Int? = null,
    @SerialName("application_score") val applicationScore: Int? = null,
    @SerialName("moving_score") val movingScore: Int? = null,
    @SerialName("snap_score") val snapScore: Int? = null,
    @SerialName("total_score") val totalScore: Int? = null
)

@Serializable
data class ShooterProfileDto(
    val profile: ShooterProfileIdentityDto? = null,
    val stats: ShooterProfileStatsDto? = null,
    @SerialName("session_log") val sessionLog: List<ShooterSessionLogDto> = emptyList()
) {
    /** Newest present record that actually carries drill scores. */
    val latestScoredSession: ShooterSessionLogDto?
        get() = sessionLog.firstOrNull {
            it.status?.equals("Present", ignoreCase = true) == true &&
                (it.groupingScore != null || it.applicationScore != null)
        }
}

@Serializable
data class CandidateImageDto(
    @SerialName("image_url") val imageUrl: String? = null,
    @SerialName("image_type") val imageType: String? = null,
    @SerialName("session_id") val sessionId: String? = null,
    @SerialName("session_date") val sessionDate: String? = null,
    @SerialName("created_at") val createdAt: String? = null
)

@Serializable
data class CreateUnitRequest(
    @SerialName("unit_number") val unitNumber: String,
    @SerialName("display_name") val displayName: String? = null,
    @SerialName("is_display_only") val isDisplayOnly: Boolean = false
)

@Serializable
data class AddShooterRequest(
    @SerialName("shooter_id") val shooterId: String,
    @SerialName("shooter_name") val shooterName: String,
    val rank: String = "Pvt",
    val status: String = "Ready",
    @SerialName("badge_number") val badgeNumber: String? = null
)

@Serializable
data class MoveShooterRequest(
    @SerialName("unit_number") val unitNumber: String
)

@Serializable
data class StartSessionRequest(
    @SerialName("unit_number") val unitNumber: String,
    val name: String? = null,
    @SerialName("target_type") val targetType: String? = "figure_eleven",
    @SerialName("target_count") val targetCount: Int? = 20,
    @SerialName("bullets_per_drill") val bulletsPerDrill: Int? = null,
    @SerialName("session_range") val sessionRange: String? = null,
    @SerialName("drill_type") val drillType: String? = null
)

@Serializable
data class ShotValidityRequest(
    @SerialName("is_valid") val isValid: Boolean
)

@Serializable
data class OperationResultDto(
    val success: Boolean = true,
    @SerialName("shooter_id") val shooterId: String? = null
)

/** POST /api/v1/camera/before_fire response (RN parity, Stage 13D). */
@Serializable
data class BeforeFireResponseDto(
    val success: Boolean = true,
    val method: String? = null,
    @SerialName("file_path") val filePath: String? = null
)

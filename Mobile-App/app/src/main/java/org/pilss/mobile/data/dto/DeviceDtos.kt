/**
 * Data layer — DTOs for the developer device registry (Stage 5 backend,
 * consumed by the Stage 7 developer shell).
 */
package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class MobileDeviceDto(
    @SerialName("device_id") val deviceId: String,
    @SerialName("display_name") val displayName: String? = null,
    val platform: String,
    @SerialName("app_version") val appVersion: String? = null,
    val status: String,
    @SerialName("paired_at") val pairedAt: String? = null,
    @SerialName("last_seen_at") val lastSeenAt: String? = null,
    @SerialName("last_ip") val lastIp: String? = null,
    @SerialName("last_username") val lastUsername: String? = null,
    @SerialName("last_role") val lastRole: String? = null,
    @SerialName("revoked_at") val revokedAt: String? = null,
    @SerialName("revoked_by") val revokedBy: String? = null
)

@Serializable
data class MobileDeviceListDto(
    val devices: List<MobileDeviceDto>,
    val total: Int,
    val limit: Int,
    val offset: Int,
    @SerialName("stale_after_minutes") val staleAfterMinutes: Int = 2,
    @SerialName("max_active_devices") val maxActiveDevices: Int = 0
)

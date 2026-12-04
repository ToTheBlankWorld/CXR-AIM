/**
 * Data layer — DTOs (kotlinx-serialization models mirroring backend
 * response schemas; see docs/mobile/API_CONTRACT.md).
 */
package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Request body of `POST /api/v1/mobile/auth/login` (Stage 4). */
@Serializable
data class MobileLoginRequest(
    val username: String,
    val password: String,
    @SerialName("device_id") val deviceId: String,
    val platform: String = "android",
    @SerialName("app_version") val appVersion: String? = null
)

/**
 * Request body of `POST /api/v1/mobile/auth/manual-login`: credentials
 * only, no device binding. The server issues a device-unbound session
 * (same strength: Argon2, rate limit, bearer token, TTL, audit) without
 * requiring or creating a MobileDevice row.
 */
@Serializable
data class MobileManualLoginRequest(
    val username: String,
    val password: String,
    val platform: String = "android",
    @SerialName("app_version") val appVersion: String? = null
)

/** Response of a successful mobile login. The token is opaque; the server
 *  stores only its SHA-256 hash. */
@Serializable
data class MobileLoginResponse(
    val authenticated: Boolean,
    @SerialName("access_token") val accessToken: String,
    @SerialName("token_type") val tokenType: String = "Bearer",
    @SerialName("expires_at") val expiresAt: String? = null,
    val user: AuthUserResponse
)

/** Authoritative user profile from `GET /auth/me` (Stage 4). */
@Serializable
data class AuthUserResponse(
    val id: String,
    val username: String,
    val role: String,
    @SerialName("is_active") val isActive: Boolean = true
)

/** Body of `POST /api/v1/mobile/devices/heartbeat` (Stage 5). */
@Serializable
data class MobileHeartbeatRequest(
    @SerialName("app_version") val appVersion: String? = null
)

/** Response of a successful heartbeat. */
@Serializable
data class MobileHeartbeatResponse(
    val status: String,
    @SerialName("last_seen_at") val lastSeenAt: String? = null,
    @SerialName("stale_after_minutes") val staleAfterMinutes: Int = 2
)

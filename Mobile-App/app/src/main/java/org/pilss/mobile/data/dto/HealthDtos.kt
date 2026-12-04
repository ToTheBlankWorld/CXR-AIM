/**
 * Data layer — DTOs (kotlinx-serialization models mirroring backend
 * response schemas; see docs/mobile/API_CONTRACT.md).
 */
package org.pilss.mobile.data.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Response of `GET /api/v1/mobile/health` (Stage 2, IMPLEMENTED). */
@Serializable
data class ServerHealthResponse(
    val service: String,
    val status: String,
    val version: String? = null,
    @SerialName("protocol_version") val protocolVersion: Int = 0
)

/**
 * Payload encoded in the workstation's pairing QR (Stage 3). The pairing
 * token is a short-lived ONE-TIME bootstrap authorization — never a
 * credential. It expires quickly and is consumed on first use.
 */
@Serializable
data class PairingQrPayload(
    val type: String,
    @SerialName("protocol_version") val protocolVersion: Int,
    val host: String,
    val port: Int,
    @SerialName("pairing_id") val pairingId: String,
    @SerialName("pairing_token") val pairingToken: String,
    @SerialName("expires_at") val expiresAt: String
)

/** Body of `POST /api/v1/mobile/pairing/complete` (Stage 3). */
@Serializable
data class PairingCompleteRequest(
    @SerialName("pairing_id") val pairingId: String,
    @SerialName("pairing_token") val pairingToken: String,
    @SerialName("device_id") val deviceId: String,
    val platform: String = "android",
    @SerialName("app_version") val appVersion: String? = null,
    @SerialName("protocol_version") val protocolVersion: Int = 1
)

/** Response of a successful pairing completion. Contains no credentials. */
@Serializable
data class PairingCompleteResponse(
    val status: String,
    @SerialName("device_id") val deviceId: String,
    val server: PairingServerInfo,
    @SerialName("protocol_version") val protocolVersion: Int
)

@Serializable
data class PairingServerInfo(
    val host: String,
    val port: Int
)

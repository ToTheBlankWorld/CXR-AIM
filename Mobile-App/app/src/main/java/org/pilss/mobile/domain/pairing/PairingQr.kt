/**
 * Domain — QR pairing use cases (Stage 3): validate pairing payloads,
 * register the device, hold the device lifecycle per
 * docs/mobile/DEVICE_LIFECYCLE.md.
 */
package org.pilss.mobile.domain.pairing

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.PairingQrPayload
import java.time.Instant
import java.time.format.DateTimeParseException

/** Distinct QR validation failures — the UI maps these to fixed messages
 *  (never raw parser exceptions). */
enum class PairingQrError {
    MALFORMED,
    WRONG_TYPE,
    UNSUPPORTED_VERSION,
    INVALID_ENDPOINT,
    EXPIRED
}

sealed interface PairingQrValidation {
    data class Valid(val payload: PairingQrPayload, val address: WorkstationAddress) : PairingQrValidation
    data class Invalid(val error: PairingQrError) : PairingQrValidation
}

object PairingQrContract {
    const val TYPE = "TARIS_PAIRING"
    const val LEGACY_TYPE = "PILSS_PAIRING"
    const val SUPPORTED_PROTOCOL_VERSION = 1

    val json: Json = Json { ignoreUnknownKeys = false }
}

/**
 * Parses and fully validates a scanned QR payload:
 * schema → type → protocol version → host/port → expiration.
 * [nowMs] is injectable so expiry handling is unit-testable.
 */
fun parsePairingQr(raw: String, nowMs: Long): PairingQrValidation {
    val payload = try {
        PairingQrContract.json.decodeFromString<PairingQrPayload>(raw.trim())
    } catch (e: SerializationException) {
        return PairingQrValidation.Invalid(PairingQrError.MALFORMED)
    } catch (e: IllegalArgumentException) {
        return PairingQrValidation.Invalid(PairingQrError.MALFORMED)
    }

    if (payload.type != PairingQrContract.TYPE && payload.type != PairingQrContract.LEGACY_TYPE) {
        return PairingQrValidation.Invalid(PairingQrError.WRONG_TYPE)
    }
    if (payload.protocolVersion != PairingQrContract.SUPPORTED_PROTOCOL_VERSION) {
        return PairingQrValidation.Invalid(PairingQrError.UNSUPPORTED_VERSION)
    }
    if (WorkstationAddress.validateHost(payload.host) != null ||
        WorkstationAddress.validatePort(payload.port) != null
    ) {
        return PairingQrValidation.Invalid(PairingQrError.INVALID_ENDPOINT)
    }
    val expiresAt = try {
        Instant.parse(payload.expiresAt)
    } catch (e: DateTimeParseException) {
        return PairingQrValidation.Invalid(PairingQrError.MALFORMED)
    }
    if (!expiresAt.toEpochMilli().let { it > nowMs }) {
        return PairingQrValidation.Invalid(PairingQrError.EXPIRED)
    }

    return PairingQrValidation.Valid(
        payload = payload,
        address = WorkstationAddress(host = payload.host, port = payload.port)
    )
}

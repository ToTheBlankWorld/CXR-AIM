package org.pilss.mobile.core.common

/**
 * Minimal result vocabulary for the future repository/data layers
 * (Stage 4+). Repositories return this instead of throwing across layer
 * boundaries; ViewModels map it to UI state.
 */
sealed interface PilssResult<out T> {
    data class Success<T>(val data: T) : PilssResult<T>
    data class Failure(val error: PilssError) : PilssResult<Nothing>
    data object Loading : PilssResult<Nothing>
}

/** Error categories the UI can react to without knowing transport details. */
enum class PilssErrorKind {
    NETWORK_UNREACHABLE,
    CONNECTION_TIMEOUT,
    SERVER_UNAVAILABLE,
    INVALID_SERVER,
    HTTP_ERROR,
    MALFORMED_RESPONSE,
    UNAUTHORIZED,
    FORBIDDEN,
    /** 403 with "Device revoked": the DEVICE was disabled server-side —
     *  distinct from UNAUTHORIZED (the USER session is invalid). */
    DEVICE_REVOKED,
    UNKNOWN
}

data class PilssError(
    val kind: PilssErrorKind,
    val message: String? = null
)

/** Maps the result or returns null on failure/loading; convenience for UI. */
inline fun <T> PilssResult<T>.dataOrNull(): T? = (this as? PilssResult.Success)?.data

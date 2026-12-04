/**
 * Data layer — repository implementations. Repositories are the single
 * source of UI truth: they combine data sources and return
 * [org.pilss.mobile.core.common.PilssResult] values.
 */
package org.pilss.mobile.data.repository

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.api.TarisApi
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.net.SocketTimeoutException

/** Maps transport-layer failures onto clean application errors. */
fun transportError(e: Exception): PilssError = when (e) {
    is SocketTimeoutException -> PilssError(PilssErrorKind.CONNECTION_TIMEOUT)
    is HttpException -> PilssError(PilssErrorKind.HTTP_ERROR, "HTTP ${e.code()}")
    is SerializationException -> PilssError(PilssErrorKind.MALFORMED_RESPONSE)
    is IllegalArgumentException -> PilssError(PilssErrorKind.INVALID_SERVER)
    is IOException -> PilssError(PilssErrorKind.NETWORK_UNREACHABLE)
    else -> PilssError(PilssErrorKind.UNKNOWN, e.javaClass.simpleName)
}

/** Maps an HTTP status onto an error kind (UNAUTHORIZED is load-bearing:
 *  it is the only signal that the SESSION — not the pairing — is gone). */
fun httpStatusToErrorKind(code: Int): PilssErrorKind = when (code) {
    401 -> PilssErrorKind.UNAUTHORIZED
    403 -> PilssErrorKind.FORBIDDEN
    429 -> PilssErrorKind.SERVER_UNAVAILABLE
    in 500..599 -> PilssErrorKind.SERVER_UNAVAILABLE
    else -> PilssErrorKind.HTTP_ERROR
}

/** Shared API JSON config. Tolerant to UNKNOWN FIELDS so the client keeps
 *  working when the backend adds fields (e.g. timestamps on UserResponse);
 *  workstation identity is guarded by payload value checks (e.g. the
 *  health `service` field), not by field-set matching. */
val pilssJson: Json = Json {
    ignoreUnknownKeys = true
    coerceInputValues = false
}

/** Shared Retrofit factory: ONE network stack for the whole app. */
internal fun apiFor(address: WorkstationAddress, client: OkHttpClient, json: Json): TarisApi =
    Retrofit.Builder()
        .baseUrl(address.baseUrl)
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(TarisApi::class.java)

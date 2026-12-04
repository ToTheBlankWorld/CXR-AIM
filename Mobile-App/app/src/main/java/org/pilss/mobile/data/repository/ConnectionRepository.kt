/**
 * Data layer — repository implementations. Repositories are the single
 * source of UI truth: they combine data sources and return
 * [org.pilss.mobile.core.common.PilssResult] values.
 */
package org.pilss.mobile.data.repository

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.api.TarisApi
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.dto.PairingCompleteResponse
import org.pilss.mobile.data.dto.ServerHealthResponse

/** Connection checks against the workstation (Stage 2). */
interface ConnectionRepository {
    suspend fun checkHealth(address: WorkstationAddress): PilssResult<ServerHealthResponse>
}

class RetrofitConnectionRepository(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : ConnectionRepository {

    override suspend fun checkHealth(address: WorkstationAddress): PilssResult<ServerHealthResponse> =
        withContext(Dispatchers.IO) {
            val hostError = WorkstationAddress.validateHost(address.host)
            if (hostError != null) {
                return@withContext PilssResult.Failure(
                    PilssError(PilssErrorKind.INVALID_SERVER, hostError)
                )
            }
            val portError = WorkstationAddress.validatePort(address.port)
            if (portError != null) {
                return@withContext PilssResult.Failure(
                    PilssError(PilssErrorKind.INVALID_SERVER, portError)
                )
            }
            try {
                val response = apiFor(address, client, json).health()
                if (!response.isSuccessful) {
                    PilssResult.Failure(
                        PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                    )
                } else {
                    val body = response.body()
                    when {
                        body == null -> PilssResult.Failure(
                            PilssError(PilssErrorKind.MALFORMED_RESPONSE, "Empty response body")
                        )
                        body.service != EXPECTED_SERVICE && body.service != LEGACY_SERVICE -> PilssResult.Failure(
                            PilssError(
                                PilssErrorKind.INVALID_SERVER,
                                "Service '${body.service}' is not TARIS"
                            )
                        )
                        else -> PilssResult.Success(body)
                    }
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    companion object {
        const val EXPECTED_SERVICE = "TARIS"
        const val LEGACY_SERVICE = "PILSS"
    }
}

/** One-time QR pairing completion against the workstation (Stage 3). */
interface PairingRepository {
    suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse>
}

class RetrofitPairingRepository(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : PairingRepository {

    override suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse> = withContext(Dispatchers.IO) {
        try {
            val response = apiFor(address, client, json).completePairing(request)
            if (!response.isSuccessful) {
                PilssResult.Failure(
                    PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                )
            } else {
                val body = response.body()
                if (body == null || body.status != "paired") {
                    PilssResult.Failure(
                        PilssError(PilssErrorKind.MALFORMED_RESPONSE, "Unexpected pairing response")
                    )
                } else {
                    PilssResult.Success(body)
                }
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }
}

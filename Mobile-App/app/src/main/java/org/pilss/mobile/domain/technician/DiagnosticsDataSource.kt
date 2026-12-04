/**
 * Domain — technician diagnostics data source (Stage 9). Read-only views of
 * real workstation endpoints; the laptop owns all camera/CV processing.
 */
package org.pilss.mobile.domain.technician

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.api.TarisApi
import org.pilss.mobile.data.dto.AiVerifierDto
import org.pilss.mobile.data.dto.CameraPingDto
import org.pilss.mobile.data.repository.apiFor
import org.pilss.mobile.data.repository.httpStatusToErrorKind
import org.pilss.mobile.data.repository.pilssJson
import org.pilss.mobile.data.repository.transportError

interface DiagnosticsDataSource {
    suspend fun cameraPing(address: WorkstationAddress): PilssResult<CameraPingDto>
    suspend fun aiVerifier(address: WorkstationAddress): PilssResult<AiVerifierDto>
}

class RetrofitDiagnosticsDataSource(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : DiagnosticsDataSource {

    override suspend fun cameraPing(address: WorkstationAddress): PilssResult<CameraPingDto> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).cameraPing()
                if (response.isSuccessful && response.body() != null) {
                    PilssResult.Success(response.body()!!)
                } else {
                    PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun aiVerifier(address: WorkstationAddress): PilssResult<AiVerifierDto> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).aiVerifier()
                if (response.isSuccessful && response.body() != null) {
                    PilssResult.Success(response.body()!!)
                } else {
                    PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }
}

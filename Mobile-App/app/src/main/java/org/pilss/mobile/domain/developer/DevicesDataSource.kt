/**
 * Domain — developer device registry access (Stage 7 shell entry point).
 * The backend enforces developer-only authorization; this data source just
 * consumes the existing Stage 5 endpoints.
 */
package org.pilss.mobile.domain.developer

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.api.TarisApi
import org.pilss.mobile.data.dto.MobileDeviceListDto
import org.pilss.mobile.data.repository.apiFor
import org.pilss.mobile.data.repository.httpStatusToErrorKind
import org.pilss.mobile.data.repository.pilssJson
import org.pilss.mobile.data.repository.transportError

interface DevicesDataSource {
    suspend fun devices(
        address: WorkstationAddress,
        limit: Int = 200,
        offset: Int = 0
    ): PilssResult<MobileDeviceListDto>

    suspend fun revoke(address: WorkstationAddress, deviceId: String): PilssResult<Unit>
}

class RetrofitDevicesDataSource(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : DevicesDataSource {

    override suspend fun devices(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<MobileDeviceListDto> = withContext(Dispatchers.IO) {
        try {
            val response = apiFor(address, client, json).devices(limit, offset)
            if (response.isSuccessful && response.body() != null) {
                PilssResult.Success(response.body()!!)
            } else {
                PilssResult.Failure(
                    PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                )
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }

    override suspend fun revoke(address: WorkstationAddress, deviceId: String): PilssResult<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).revokeDevice(deviceId)
                if (response.isSuccessful) {
                    PilssResult.Success(Unit)
                } else {
                    PilssResult.Failure(
                        PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                    )
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }
}

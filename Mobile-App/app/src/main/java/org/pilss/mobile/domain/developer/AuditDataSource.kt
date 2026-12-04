/**
 * Domain — developer audit-log data source (Stage 9) over the existing
 * developer-only `/admin/audit-logs` endpoint.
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
import org.pilss.mobile.data.dto.AuditLogDto
import org.pilss.mobile.data.repository.apiFor
import org.pilss.mobile.data.repository.httpStatusToErrorKind
import org.pilss.mobile.data.repository.pilssJson
import org.pilss.mobile.data.repository.transportError

interface AuditDataSource {
    suspend fun auditLogs(address: WorkstationAddress, limit: Int = 100): PilssResult<List<AuditLogDto>>
}

class RetrofitAuditDataSource(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : AuditDataSource {

    override suspend fun auditLogs(address: WorkstationAddress, limit: Int): PilssResult<List<AuditLogDto>> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).auditLogs(limit)
                if (response.isSuccessful) {
                    PilssResult.Success(response.body() ?: emptyList())
                } else {
                    PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }
}

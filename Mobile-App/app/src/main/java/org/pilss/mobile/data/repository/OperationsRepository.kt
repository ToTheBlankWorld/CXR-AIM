/**
 * Data layer — instructor operations (units, candidates, session start,
 * shot validity). Stateless: every call resolves the workstation endpoint
 * from the paired/manual address passed by the caller, and the shared
 * OkHttp client supplies bearer auth.
 */
package org.pilss.mobile.data.repository

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.api.PilssApi
import org.pilss.mobile.data.dto.AddShooterRequest
import org.pilss.mobile.data.dto.BeforeFireResponseDto
import org.pilss.mobile.data.dto.CameraPingDto
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.CandidateImageDto
import org.pilss.mobile.data.dto.CreateUnitRequest
import org.pilss.mobile.data.dto.MoveShooterRequest
import org.pilss.mobile.data.dto.ShooterProfileDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.ShotValidityRequest
import org.pilss.mobile.data.dto.StartSessionRequest
import org.pilss.mobile.data.dto.UnitSummaryDto
import org.pilss.mobile.data.dto.SessionDto
import retrofit2.Response

interface OperationsDataSource {
    suspend fun units(address: WorkstationAddress): PilssResult<List<UnitSummaryDto>>
    suspend fun candidates(
        address: WorkstationAddress,
        unitNumber: String
    ): PilssResult<List<CandidateDto>>

    suspend fun profile(
        address: WorkstationAddress,
        shooterId: String
    ): PilssResult<ShooterProfileDto>

    suspend fun latestImage(
        address: WorkstationAddress,
        shooterId: String
    ): PilssResult<CandidateImageDto>

    suspend fun startSession(
        address: WorkstationAddress,
        request: StartSessionRequest
    ): PilssResult<SessionDto>

    suspend fun updateShotValidity(
        address: WorkstationAddress,
        shotId: String,
        isValid: Boolean
    ): PilssResult<ShotDto>

    suspend fun createUnit(
        address: WorkstationAddress,
        request: CreateUnitRequest
    ): PilssResult<UnitSummaryDto>

    suspend fun addCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        request: AddShooterRequest
    ): PilssResult<CandidateDto>

    suspend fun moveCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        shooterId: String,
        targetUnit: String
    ): PilssResult<CandidateDto>

    suspend fun removeCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        shooterId: String
    ): PilssResult<Boolean>

    /** Lane-camera reachability for the live console (RN parity). */
    suspend fun cameraPing(address: WorkstationAddress): PilssResult<CameraPingDto>

    /** Capture + calibrate the round baseline for [sessionId]. */
    suspend fun captureBeforeFire(
        address: WorkstationAddress,
        sessionId: String
    ): PilssResult<BeforeFireResponseDto>

    /** Capture a fresh frame and run shot detection for [sessionId]. */
    suspend fun triggerShot(
        address: WorkstationAddress,
        sessionId: String
    ): PilssResult<Boolean>
}

class RetrofitOperationsDataSource(
    private val client: okhttp3.OkHttpClient
) : OperationsDataSource {

    private fun api(address: WorkstationAddress): PilssApi =
        apiFor(address, client, pilssJson)

    private suspend fun <T> execute(
        address: WorkstationAddress,
        block: suspend PilssApi.() -> Response<T>
    ): PilssResult<T> = withContext(Dispatchers.IO) {
        try {
            val response = api(address).block()
            val body = response.body()
            if (response.isSuccessful) {
                @Suppress("UNCHECKED_CAST")
                if (body == null) {
                    PilssResult.Failure(
                        PilssError(
                            org.pilss.mobile.core.common.PilssErrorKind.MALFORMED_RESPONSE,
                            "Empty response"
                        )
                    )
                } else {
                    PilssResult.Success(body)
                }
            } else {
                PilssResult.Failure(
                    PilssError(
                        httpStatusToErrorKind(response.code()),
                        "HTTP ${response.code()}"
                    )
                )
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }

    override suspend fun units(address: WorkstationAddress): PilssResult<List<UnitSummaryDto>> =
        execute(address) { units() }

    override suspend fun candidates(
        address: WorkstationAddress,
        unitNumber: String
    ): PilssResult<List<CandidateDto>> =
        execute(address) { unitPersonnel(unitNumber) }

    override suspend fun profile(
        address: WorkstationAddress,
        shooterId: String
    ): PilssResult<ShooterProfileDto> =
        execute(address) { shooterProfile(shooterId) }

    override suspend fun latestImage(
        address: WorkstationAddress,
        shooterId: String
    ): PilssResult<CandidateImageDto> =
        execute(address) { latestCandidateImage(shooterId) }

    override suspend fun startSession(
        address: WorkstationAddress,
        request: StartSessionRequest
    ): PilssResult<SessionDto> =
        execute(address) { startSessionNow(request) }

    override suspend fun updateShotValidity(
        address: WorkstationAddress,
        shotId: String,
        isValid: Boolean
    ): PilssResult<ShotDto> =
        execute(address) { updateShot(shotId, ShotValidityRequest(isValid)) }

    override suspend fun createUnit(
        address: WorkstationAddress,
        request: CreateUnitRequest
    ): PilssResult<UnitSummaryDto> =
        execute(address) { createUnit(request) }

    override suspend fun addCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        request: AddShooterRequest
    ): PilssResult<CandidateDto> =
        execute(address) { addShooter(unitNumber, request) }

    override suspend fun moveCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        shooterId: String,
        targetUnit: String
    ): PilssResult<CandidateDto> =
        execute(address) {
            moveShooter(unitNumber, shooterId, MoveShooterRequest(targetUnit))
        }

    override suspend fun removeCandidate(
        address: WorkstationAddress,
        unitNumber: String,
        shooterId: String
    ): PilssResult<Boolean> {
        val result = execute(address) { removeShooter(unitNumber, shooterId) }
        return when (result) {
            is PilssResult.Success -> PilssResult.Success(true)
            is PilssResult.Failure -> result
            PilssResult.Loading -> PilssResult.Loading
        }
    }

    override suspend fun cameraPing(address: WorkstationAddress): PilssResult<CameraPingDto> =
        execute(address) { cameraPing() }

    // Capture endpoints run real camera work: RN allows 60s per call
    // while the shared client caps calls at 8s, so they get a cloned
    // client with capture-sized timeouts (auth interceptors preserved).
    private val captureClient: okhttp3.OkHttpClient by lazy {
        client.newBuilder()
            .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
            .callTimeout(65, java.util.concurrent.TimeUnit.SECONDS)
            .build()
    }

    private fun captureApi(address: WorkstationAddress): PilssApi =
        apiFor(address, captureClient, pilssJson)

    private suspend fun <T> executeCapture(
        address: WorkstationAddress,
        block: suspend PilssApi.() -> Response<T>
    ): PilssResult<T> = withContext(Dispatchers.IO) {
        try {
            val response = captureApi(address).block()
            val body = response.body()
            if (response.isSuccessful) {
                @Suppress("UNCHECKED_CAST")
                if (body == null) {
                    PilssResult.Failure(
                        PilssError(
                            org.pilss.mobile.core.common.PilssErrorKind.MALFORMED_RESPONSE,
                            "Empty response"
                        )
                    )
                } else {
                    PilssResult.Success(body)
                }
            } else {
                PilssResult.Failure(
                    PilssError(
                        httpStatusToErrorKind(response.code()),
                        "HTTP ${response.code()}"
                    )
                )
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }

    override suspend fun captureBeforeFire(
        address: WorkstationAddress,
        sessionId: String
    ): PilssResult<BeforeFireResponseDto> =
        executeCapture(address) { captureBeforeFire(sessionId) }

    override suspend fun triggerShot(
        address: WorkstationAddress,
        sessionId: String
    ): PilssResult<Boolean> {
        val result = executeCapture(address) { triggerShot(sessionId) }
        return when (result) {
            is PilssResult.Success -> PilssResult.Success(true)
            is PilssResult.Failure -> result
            PilssResult.Loading -> PilssResult.Loading
        }
    }
}

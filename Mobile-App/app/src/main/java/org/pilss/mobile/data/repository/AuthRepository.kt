/**
 * Data layer — repository implementations (authentication, Stage 4).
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
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest

/**
 * Mobile authentication against the workstation. Credentials go ONLY to
 * `/mobile/auth/login`; the token is returned once and persisted by the
 * AuthManager through SecureSessionStore (never here).
 */
interface AuthRepository {
    suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse>

    suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse>

    suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse>

    suspend fun logout(address: WorkstationAddress): PilssResult<Unit>

    /** Device heartbeat (Stage 5); the device is resolved from the session. */
    suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse>
}

/**
 * Classifies a non-2xx response. 403 is ambiguous by status alone: a body
 * of "Device revoked" means the DEVICE was disabled (distinct from a plain
 * user-permission 403) — that distinction drives the Android revoked
 * flow, so it must never be swallowed.
 */
private fun classifyFailure(response: retrofit2.Response<*>): PilssError {
    val kind = when (response.code()) {
        401 -> PilssErrorKind.UNAUTHORIZED
        else -> httpStatusToErrorKind(response.code())
    }
    if (response.code() == 403) {
        val body = try {
            response.errorBody()?.string()
        } catch (e: Exception) {
            null
        }
        if (body?.contains("Device revoked", ignoreCase = true) == true) {
            return PilssError(PilssErrorKind.DEVICE_REVOKED, "Device revoked")
        }
    }
    return PilssError(kind, "HTTP ${response.code()}")
}

class RetrofitAuthRepository(
    private val client: OkHttpClient,
    private val json: Json = pilssJson
) : AuthRepository {

    override suspend fun login(
        address: WorkstationAddress,
        request: MobileLoginRequest
    ): PilssResult<MobileLoginResponse> = withContext(Dispatchers.IO) {
        try {
            val response = apiFor(address, client, json).mobileLogin(request)
            if (!response.isSuccessful) {
                PilssResult.Failure(
                    PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                )
            } else {
                val body = response.body()
                if (body == null || !body.authenticated) {
                    PilssResult.Failure(
                        PilssError(PilssErrorKind.MALFORMED_RESPONSE, "Unexpected login response")
                    )
                } else {
                    PilssResult.Success(body)
                }
            }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
    }

    override suspend fun manualLogin(
        address: WorkstationAddress,
        request: MobileManualLoginRequest
    ): PilssResult<MobileLoginResponse> = withContext(Dispatchers.IO) {
        try {
            val response = apiFor(address, client, json).manualLogin(request)
            if (!response.isSuccessful) {
                PilssResult.Failure(
                    PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}")
                )
            } else {
                val body = response.body()
                if (body == null || !body.authenticated) {
                    PilssResult.Failure(
                        PilssError(PilssErrorKind.MALFORMED_RESPONSE, "Unexpected login response")
                    )
                } else {
                    PilssResult.Success(body)
                }
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }

    override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).me()
                if (!response.isSuccessful) {
                    PilssResult.Failure(classifyFailure(response))
                } else {
                    val body = response.body()
                    if (body == null) {
                        PilssResult.Failure(PilssError(PilssErrorKind.MALFORMED_RESPONSE))
                    } else {
                        PilssResult.Success(body)
                    }
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun heartbeat(
        address: WorkstationAddress,
        request: MobileHeartbeatRequest
    ): PilssResult<MobileHeartbeatResponse> = withContext(Dispatchers.IO) {
        try {
            val response = apiFor(address, client, json).heartbeat(request)
            if (!response.isSuccessful) {
                PilssResult.Failure(classifyFailure(response))
            } else {
                val body = response.body()
                if (body == null) {
                    PilssResult.Failure(PilssError(PilssErrorKind.MALFORMED_RESPONSE))
                } else {
                    PilssResult.Success(body)
                }
            }
        } catch (e: Exception) {
            PilssResult.Failure(transportError(e))
        }
    }

    override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val response = apiFor(address, client, json).mobileLogout()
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

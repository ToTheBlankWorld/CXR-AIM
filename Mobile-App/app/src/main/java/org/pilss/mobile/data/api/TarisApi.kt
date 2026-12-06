/**
 * Data layer — remote API definitions (Retrofit/OkHttp).
 *
 * Defines the standardized REST API surface for the TARIS workstation.
 * Follows the canonical /api/v1/ routing structure defined in the TARIS
 * API Standardization Specification.
 */
package org.pilss.mobile.data.api

import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileDeviceListDto
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.dto.AiVerifierDto
import org.pilss.mobile.data.dto.AuditLogDto
import org.pilss.mobile.data.dto.CameraPingDto
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.StatisticsDto
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.dto.PairingCompleteResponse
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.dto.AddShooterRequest
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.CandidateImageDto
import org.pilss.mobile.data.dto.CreateUnitRequest
import org.pilss.mobile.data.dto.MoveShooterRequest
import org.pilss.mobile.data.dto.OperationResultDto
import org.pilss.mobile.data.dto.ShooterProfileDto
import org.pilss.mobile.data.dto.ShotValidityRequest
import org.pilss.mobile.data.dto.StartSessionRequest
import org.pilss.mobile.data.dto.UnitSummaryDto
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/** Endpoints of the TARIS workstation reachable over the LAN. */
interface TarisApi {

    /** Stateless reachability probe; unauthenticated by design. */
    @GET("api/v1/mobile/health")
    suspend fun health(): Response<ServerHealthResponse>

    /**
     * Consumes a one-time pairing session and registers this device.
     * Unauthenticated by design — the short-lived pairing token is the bootstrap authorization.
     */
    @POST("api/v1/mobile/pairing/complete")
    suspend fun completePairing(
        @Body request: PairingCompleteRequest
    ): Response<PairingCompleteResponse>

    /**
     * Login for an already-paired device. Shares the web login's
     * password path and rate limiter server-side. Returns the bearer token in the body.
     */
    @POST("api/v1/mobile/auth/login")
    suspend fun mobileLogin(
        @Body request: MobileLoginRequest
    ): Response<MobileLoginResponse>

    /**
     * Explicit manual-workstation login (no QR pairing required).
     */
    @POST("api/v1/mobile/auth/manual-login")
    suspend fun manualLogin(
        @Body request: MobileManualLoginRequest
    ): Response<MobileLoginResponse>

    /** Revokes the caller's bearer session. Device stays paired. */
    @POST("api/v1/mobile/auth/logout")
    suspend fun mobileLogout(): Response<Unit>

    /** Authoritative user + role. Cookie OR bearer session. */
    @GET("api/v1/auth/me")
    suspend fun me(): Response<AuthUserResponse>

    /**
     * Lifecycle-aware device heartbeat. The device is identified
     * SERVER-SIDE from the bearer session — never from a client-supplied id.
     */
    @POST("api/v1/mobile/devices/heartbeat")
    suspend fun heartbeat(
        @Body request: MobileHeartbeatRequest
    ): Response<MobileHeartbeatResponse>

    // --- Live session data: REST is the source of truth ---

    /** All currently active sessions. */
    @GET("api/v1/sessions/active/all")
    suspend fun activeSessions(): Response<List<SessionDto>>

    /** Session history, newest first (paginated). */
    @GET("api/v1/sessions")
    suspend fun sessionHistory(
        @Query("limit") limit: Int? = 50,
        @Query("offset") offset: Int? = 0
    ): Response<List<SessionDto>>

    /**
     * Full authoritative target geometry — the same JSON the web
     * virtual target renders: width/height in mm, bullseyes with rings,
     * scoring + polygon regions (target-space mm, top-left origin).
     */
    @GET("api/v1/targets/{target_id}")
    suspend fun targetDefinition(
        @Path("target_id") targetId: String
    ): Response<TargetDefinitionDto>

    /** Authoritative single-session state. */
    @GET("api/v1/sessions/{session_id}")
    suspend fun session(
        @Path("session_id") sessionId: String
    ): Response<SessionDto>

    /**
     * Authoritative shots for a session, ordered by shot_number asc.
     * Optional offset paging (limit ≤ 500); omitting both returns the full list.
     */
    @GET("api/v1/sessions/{session_id}/shots")
    suspend fun shots(
        @Path("session_id") sessionId: String,
        @Query("limit") limit: Int? = null,
        @Query("offset") offset: Int? = null
    ): Response<List<ShotDto>>

    /** Authoritative session statistics. */
    @GET("api/v1/sessions/{session_id}/statistics")
    suspend fun statistics(
        @Path("session_id") sessionId: String
    ): Response<StatisticsDto>

    // --- Developer device registry (backend-enforced developer-only) ---

    /** Paginated device registry (developer). */
    @GET("api/v1/mobile/devices")
    suspend fun devices(
        @Query("limit") limit: Int? = 200,
        @Query("offset") offset: Int? = 0
    ): Response<MobileDeviceListDto>

    /** Real camera status (technician diagnostics). */
    @GET("api/v1/camera/ping")
    suspend fun cameraPing(): Response<CameraPingDto>

    /** AI verifier configuration state (technician diagnostics). */
    @GET("api/v1/config/ai-verifier")
    suspend fun aiVerifier(): Response<AiVerifierDto>

    /** Developer audit log (developer-only server-side). */
    @GET("api/v1/admin/audit-logs")
    suspend fun auditLogs(
        @Query("limit") limit: Int? = 100
    ): Response<List<AuditLogDto>>

    /** Revokes a device; kills its sessions server-side (developer). */
    @POST("api/v1/mobile/devices/{device_id}/revoke")
    suspend fun revokeDevice(
        @Path("device_id") deviceId: String
    ): Response<Unit>

    // --- Instructor operations (units, candidates, session start) ---

    /** Unit catalog with candidate counts and display-only flags. */
    @GET("api/v1/units")
    suspend fun units(): Response<List<UnitSummaryDto>>

    /** Candidates assigned to one unit. */
    @GET("api/v1/units/personnel")
    suspend fun unitPersonnel(
        @Query("unit_number") unitNumber: String
    ): Response<List<CandidateDto>>

    /** Candidate score profile (grouping/application drill history). */
    @GET("api/v1/shooters/{shooter_id}/profile")
    suspend fun shooterProfile(
        @Path("shooter_id") shooterId: String
    ): Response<ShooterProfileDto>

    /** Latest captured target image for a candidate's unit (null URL when none). */
    @GET("api/v1/shooters/{shooter_id}/latest-image")
    suspend fun latestCandidateImage(
        @Path("shooter_id") shooterId: String
    ): Response<CandidateImageDto>

    /** Create an editable unit (developer/admin). */
    @POST("api/v1/units")
    suspend fun createUnit(
        @Body request: CreateUnitRequest
    ): Response<UnitSummaryDto>

    /** Add a candidate to an editable unit (instructor/developer). */
    @POST("api/v1/units/{unit_number}/shooters")
    suspend fun addShooter(
        @Path("unit_number") unitNumber: String,
        @Body request: AddShooterRequest
    ): Response<CandidateDto>

    /** Move a candidate to another editable unit (instructor/developer). */
    @PATCH("api/v1/units/{unit_number}/shooters/{shooter_id}")
    suspend fun moveShooter(
        @Path("unit_number") unitNumber: String,
        @Path("shooter_id") shooterId: String,
        @Body request: MoveShooterRequest
    ): Response<CandidateDto>

    /** Remove a candidate from an editable unit (instructor/developer). */
    @DELETE("api/v1/units/{unit_number}/shooters/{shooter_id}")
    suspend fun removeShooter(
        @Path("unit_number") unitNumber: String,
        @Path("shooter_id") shooterId: String
    ): Response<OperationResultDto>

    /** Create and immediately activate a session (session operator). */
    @POST("api/v1/sessions/start-now")
    suspend fun startSessionNow(
        @Body request: StartSessionRequest
    ): Response<SessionDto>

    /** Enable/disable one recorded shot (false-positive review). */
    @PATCH("api/v1/shots/{shot_id}")
    suspend fun updateShot(
        @Path("shot_id") shotId: String,
        @Body request: ShotValidityRequest
    ): Response<ShotDto>

    /** Capture + calibrate the round baseline (lane control, RN parity). */
    @POST("api/v1/camera/before_fire")
    suspend fun captureBeforeFire(
        @Query("session_id") sessionId: String
    ): Response<org.pilss.mobile.data.dto.BeforeFireResponseDto>

    /**
     * Capture a fresh frame and run shot detection. The backend returns
     * the created shot records; authoritative state is re-read with a
     * REST resync afterwards, so the payload is not parsed here.
     */
    @POST("api/v1/camera/trigger")
    suspend fun triggerShot(
        @Query("session_id") sessionId: String
    ): Response<kotlinx.serialization.json.JsonElement>
}

/** Backward-compatibility alias for legacy code and binary compatibility. */
typealias PilssApi = TarisApi

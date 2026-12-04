/**
 * Domain — live session state (Stage 6).
 *
 * SessionRepository is the single source of UI truth for realtime data:
 *
 *   REST  = authoritative state (initial load + resync after reconnect)
 *   WS    = notifications that something changed (never authoritative)
 *
 * Reconciliation strategy: the backend event protocol has no event ids or
 * sequencing, so the repository (1) applies WS events idempotently
 * (shots are upserted by id — duplicates cannot double-append), and
 * (2) fully REPLACES state from REST after every reconnect/foreground
 * return. A resync never loses newer WS data catastrophically because
 * REST state is authoritative by definition; any event that arrived
 * during the resync window is reflected by the next resync or superseded
 * by REST truth (documented limitation in docs/mobile/API_CONTRACT.md).
 */
package org.pilss.mobile.data.repository

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.core.websocket.PilssWebSocketClient
import org.pilss.mobile.core.websocket.RealtimeClient
import org.pilss.mobile.core.websocket.RealtimeEvent
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.data.api.TarisApi
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.StatisticsDto
import org.pilss.mobile.data.local.PairingStore

/** Authoritative session bundle for the detail screen (REST only). */
data class SessionDetail(
    val session: SessionDto,
    val shots: List<ShotDto>,
    val statistics: StatisticsDto?
)

/** Authoritative live-session state exposed to ViewModels. */
data class SessionUiState(
    val session: SessionDto? = null,
    val shots: List<ShotDto> = emptyList(),
    val statistics: StatisticsDto? = null,
    val baselineFilePath: String? = null,
    val targetGeometry: TargetDefinitionDto? = null,
    val connectionState: RealtimeState = RealtimeState.DISCONNECTED,
    val loading: Boolean = false,
    val lastSyncEpochMs: Long? = null,
    val sessionClosed: Boolean = false
)

/** REST data source (interface for testability; Retrofit-backed impl). */
interface SessionDataSource {
    suspend fun activeSessions(address: WorkstationAddress): PilssResult<List<SessionDto>>
    suspend fun session(address: WorkstationAddress, sessionId: String): PilssResult<SessionDto>
    suspend fun shots(
        address: WorkstationAddress,
        sessionId: String,
        limit: Int? = null,
        offset: Int? = null
    ): PilssResult<List<ShotDto>>

    suspend fun statistics(address: WorkstationAddress, sessionId: String): PilssResult<StatisticsDto>

    suspend fun history(
        address: WorkstationAddress,
        limit: Int = 50,
        offset: Int = 0
    ): PilssResult<List<SessionDto>>

    /** Full authoritative target geometry; null when not retrievable. */
    suspend fun targetDefinition(address: WorkstationAddress, targetId: String): PilssResult<TargetDefinitionDto?>

    /** Workstation identity probe (Stage 9 technician diagnostics). */
    suspend fun health(address: WorkstationAddress): PilssResult<org.pilss.mobile.data.dto.ServerHealthResponse>
}

class RetrofitSessionDataSource(
    private val client: OkHttpClient,
    private val json: Json = sessionJson
) : SessionDataSource {

    private fun api(address: WorkstationAddress): TarisApi =
        apiFor(address, client, json)

    override suspend fun activeSessions(address: WorkstationAddress): PilssResult<List<SessionDto>> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).activeSessions()
                if (response.isSuccessful) PilssResult.Success(response.body() ?: emptyList())
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun session(address: WorkstationAddress, sessionId: String): PilssResult<SessionDto> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).session(sessionId)
                if (response.isSuccessful && response.body() != null) PilssResult.Success(response.body()!!)
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun shots(
        address: WorkstationAddress,
        sessionId: String,
        limit: Int?,
        offset: Int?
    ): PilssResult<List<ShotDto>> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).shots(sessionId, limit, offset)
                if (response.isSuccessful) PilssResult.Success(response.body() ?: emptyList())
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun statistics(address: WorkstationAddress, sessionId: String): PilssResult<StatisticsDto> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).statistics(sessionId)
                if (response.isSuccessful && response.body() != null) PilssResult.Success(response.body()!!)
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun history(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<List<SessionDto>> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).sessionHistory(limit, offset)
                if (response.isSuccessful) PilssResult.Success(response.body() ?: emptyList())
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun targetDefinition(address: WorkstationAddress, targetId: String): PilssResult<TargetDefinitionDto?> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).targetDefinition(targetId)
                if (response.isSuccessful) PilssResult.Success(response.body())
                else PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    override suspend fun health(address: WorkstationAddress): PilssResult<org.pilss.mobile.data.dto.ServerHealthResponse> =
        withContext(Dispatchers.IO) {
            try {
                val response = api(address).health()
                if (response.isSuccessful && response.body() != null) {
                    PilssResult.Success(response.body()!!)
                } else {
                    PilssResult.Failure(PilssError(httpStatusToErrorKind(response.code()), "HTTP ${response.code()}"))
                }
            } catch (e: Exception) {
                PilssResult.Failure(transportError(e))
            }
        }

    companion object {
        /** Data DTOs parse tolerantly: unknown fields are forward-compatible. */
        val sessionJson: Json = Json { ignoreUnknownKeys = true }
    }
}

class SessionRepository(
    private val dataSource: SessionDataSource,
    private val wsClient: RealtimeClient,
    private val pairingStore: PairingStore,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) {
    private val _state = MutableStateFlow(SessionUiState())
    val state: StateFlow<SessionUiState> = _state.asStateFlow()

    private var currentSessionId: String? = null
    private var realtimeOpen = false

    init {
        // Realtime events update local state; they are NEVER authoritative.
        scope.launch {
            wsClient.events.collect { event -> onEvent(event) }
        }
        scope.launch {
            wsClient.state.collect { connectionState ->
                val wasConnected = _state.value.connectionState == RealtimeState.CONNECTED
                _state.value = _state.value.copy(connectionState = connectionState)
                // After every successful (re)connect: REST resync. The WS is
                // notification-only — reconnect windows lose events.
                if (connectionState == RealtimeState.CONNECTED && !wasConnected) {
                    resync()
                }
            }
        }
    }

    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { return WorkstationAddress(it.host, it.port) }
        // A MANUAL session is device-unbound: the explicit workstation
        // configuration is the endpoint, and backend bearer auth is the
        // security boundary (no pairing required).
        return configStore?.load()
    }

    /** Loads one session's authoritative state via REST and opens realtime.
     *  Duplicate prevention: re-opening the SAME session while its realtime
     *  connection is already up only resyncs — it never tears down a
     *  healthy socket (Stage 12). */
    fun openSession(sessionId: String) {
        if (realtimeOpen && currentSessionId == sessionId) {
            resync()
            return
        }
        currentSessionId = sessionId
        _state.value = SessionUiState(loading = true)
        scope.launch {
            fetchAuthoritative(sessionId)
            // Authoritative target geometry (Stage 11) for the visualizer.
            val geometry = fetchTargetGeometry(_state.value.session?.targetType)
            _state.value = _state.value.copy(targetGeometry = geometry)
            wsClient.connect(sessionId)
            realtimeOpen = true
        }
    }

    /** Full REST reconciliation (initial load, reconnect, foreground). */
    suspend fun fetchAuthoritative(sessionId: String) {
        val address = workstationAddress() ?: return
        val session = (dataSource.session(address, sessionId) as? PilssResult.Success)?.data
        val shots = (dataSource.shots(address, sessionId) as? PilssResult.Success)?.data
        val stats = (dataSource.statistics(address, sessionId) as? PilssResult.Success)?.data
        _state.value = _state.value.copy(
            session = session ?: _state.value.session,
            shots = shots ?: _state.value.shots,
            statistics = stats ?: _state.value.statistics,
            sessionClosed = (session?.status ?: "active") != "active",
            loading = false,
            lastSyncEpochMs = System.currentTimeMillis()
        )
        if (_state.value.targetGeometry == null) {
            val geometry = fetchTargetGeometry(_state.value.session?.targetType)
            _state.value = _state.value.copy(targetGeometry = geometry)
        }
    }

    /** REST resync — replaces local state with authoritative state. */
    fun resync() {
        val sessionId = currentSessionId ?: return
        scope.launch { fetchAuthoritative(sessionId) }
    }

    /** Workstation identity probe (Stage 9 technician diagnostics). */
    suspend fun health(address: WorkstationAddress): PilssResult<org.pilss.mobile.data.dto.ServerHealthResponse> =
        dataSource.health(address)

    /** Authoritative target geometry (Stage 11); null when unavailable. */
    suspend fun fetchTargetGeometry(targetType: String?): TargetDefinitionDto? {
        if (targetType.isNullOrBlank()) return null
        val address = workstationAddress() ?: return null
        return (dataSource.targetDefinition(address, targetType) as? PilssResult.Success)?.data
    }

    /** Session history (newest first, paginated) — stateless REST fetch
     *  for the history screen; does NOT touch live-session state. */
    suspend fun fetchHistory(limit: Int = 50, offset: Int = 0): PilssResult<List<SessionDto>> {
        val address = workstationAddress() ?: return PilssResult.Failure(
            PilssError(PilssErrorKind.INVALID_SERVER, "Not paired")
        )
        return dataSource.history(address, limit, offset)
    }

    /** One session's authoritative data bundle for the detail screen
     *  (REST only — completed sessions never open a WebSocket). */
    suspend fun fetchSessionDetail(sessionId: String): PilssResult<SessionDetail> {
        val address = workstationAddress() ?: return PilssResult.Failure(
            PilssError(PilssErrorKind.INVALID_SERVER, "Not paired")
        )
        val session = (dataSource.session(address, sessionId) as? PilssResult.Success)?.data
            ?: return PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "Session not found"))
        val shots = (dataSource.shots(address, sessionId, limit = 500) as? PilssResult.Success)?.data ?: emptyList()
        val stats = (dataSource.statistics(address, sessionId) as? PilssResult.Success)?.data
        return PilssResult.Success(
            SessionDetail(session = session, shots = shots, statistics = stats)
        )
    }

    fun closeRealtime() {
        realtimeOpen = false
        wsClient.disconnect()
        currentSessionId = null
        _state.value = SessionUiState()
    }

    /** App foregrounded: reconnect realtime + resync (Stage 6 lifecycle).
     *  Duplicate prevention: a healthy CONNECTED/CONNECTING socket is never
     *  torn down — only reconnect from a genuinely down state. */
    fun onAppForeground() {
        val sessionId = currentSessionId ?: return
        if (!realtimeOpen) return
        when (wsClient.state.value) {
            RealtimeState.CONNECTED, RealtimeState.CONNECTING -> {
                // Socket healthy (foreground fired twice, or never dropped):
                // resync missed events instead of recycling the connection.
                resync()
            }
            else -> wsClient.connect(sessionId) // also resets backoff
        }
    }

    /** App backgrounded: suspend realtime traffic (no background loops). */
    fun onAppBackground() {
        if (!realtimeOpen) return
        wsClient.disconnect()
        _state.value = _state.value.copy(connectionState = RealtimeState.DISCONNECTED)
    }

    // --- WS event application (idempotent; never authoritative) ---

    fun onEvent(event: RealtimeEvent) {
        when (event) {
            is RealtimeEvent.ShotDetected -> upsertShot(event.shot)
            is RealtimeEvent.ShotUpdated -> upsertShot(event.shot)
            is RealtimeEvent.ShotsCleared ->
                _state.value = _state.value.copy(
                    shots = emptyList(),
                    statistics = null,
                    lastSyncEpochMs = System.currentTimeMillis()
                )
            is RealtimeEvent.BaselineUploaded ->
                _state.value = _state.value.copy(baselineFilePath = event.imagePath)
            is RealtimeEvent.RoundStarted ->
                _state.value = _state.value.copy(baselineFilePath = event.filePath)
            is RealtimeEvent.SessionClosed -> {
                val closedId = event.sessionId ?: currentSessionId
                // Apply when untracked (shell state) or when it closes THE
                // tracked session; ignore closes for other sessions.
                if (currentSessionId == null || closedId == null || closedId == currentSessionId) {
                    _state.value = _state.value.copy(
                        sessionClosed = true,
                        session = _state.value.session?.copy(status = "completed")
                    )
                    // A closed session is permanent: stop reconnecting.
                    wsClient.disconnect()
                    realtimeOpen = false
                }
            }
            // Unknown future events and malformed frames are ignored safely.
            is RealtimeEvent.Unknown, is RealtimeEvent.Malformed -> Unit
        }
    }

    /** Upsert by shot id: duplicate deliveries can never double-append. */
    private fun upsertShot(shot: ShotDto) {
        val current = _state.value.shots
        val updated = if (current.any { it.id == shot.id }) {
            current.map { if (it.id == shot.id) shot else it }
        } else {
            current + shot
        }.sortedBy { it.shotNumber }
        _state.value = _state.value.copy(shots = updated)
    }
}

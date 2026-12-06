package org.pilss.mobile.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.CandidateImageDto
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShooterProfileDto
import org.pilss.mobile.data.dto.StartSessionRequest
import org.pilss.mobile.data.dto.UnitSummaryDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.repository.OperationsDataSource
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.data.repository.SessionRepository
import org.pilss.mobile.data.repository.SessionUiState

data class LiveSessionUiState(
    val activeSessions: List<SessionDto> = emptyList(),
    val loadingSessions: Boolean = false,
    val sessionsError: Boolean = false,
    val selectedSessionId: String? = null,
    val sessionState: SessionUiState = SessionUiState(),
    // Start-session surface (shown when no session is running).
    val units: List<UnitSummaryDto> = emptyList(),
    val unitsLoading: Boolean = false,
    val selectedUnit: String? = null,
    val previousSession: SessionDto? = null,
    val startingSession: Boolean = false,
    val startSessionError: String? = null,
    // Candidate surface (shown once a session is open).
    val candidates: List<CandidateDto> = emptyList(),
    val candidatesLoading: Boolean = false,
    val candidatesError: Boolean = false,
    val selectedCandidate: CandidateDto? = null,
    val profileLoading: Boolean = false,
    val profileError: Boolean = false,
    val profile: ShooterProfileDto? = null,
    val latestImageUrl: String? = null,
    val imageLoading: Boolean = false,
    val imageError: Boolean = false,
    val shotUpdateFailed: Boolean = false,
    val updatingShotIds: Set<String> = emptySet(),
    // Lane camera + capture actions (RN console parity, Stage 13D).
    val cameraOnline: Boolean? = null,
    val cameraDims: String? = null,
    val captureAction: CaptureActionState = CaptureActionState.Idle
)

private data class LiveExtras(
    val units: List<UnitSummaryDto> = emptyList(),
    val unitsLoading: Boolean = false,
    val selectedUnit: String? = null,
    val previousSession: SessionDto? = null,
    val startingSession: Boolean = false,
    val startSessionError: String? = null,
    val candidates: List<CandidateDto> = emptyList(),
    val candidatesLoading: Boolean = false,
    val candidatesError: Boolean = false,
    val selectedCandidate: CandidateDto? = null,
    val profileLoading: Boolean = false,
    val profileError: Boolean = false,
    val profile: ShooterProfileDto? = null,
    val latestImageUrl: String? = null,
    val imageLoading: Boolean = false,
    val imageError: Boolean = false,
    val shotUpdateFailed: Boolean = false,
    val updatingShotIds: Set<String> = emptySet(),
    val cameraOnline: Boolean? = null,
    val cameraDims: String? = null,
    val captureAction: CaptureActionState = CaptureActionState.Idle
)

/**
 * Live-tab state for the instructor workflow:
 *
 *  - no active session  → pick a unit and start one with the previous
 *    session's settings,
 *  - active session     → candidate roster, candidate score/image detail,
 *    and false-positive controls on the shot list.
 *
 * The backend remains the authorization boundary; this view model only
 * mirrors what the workstation returns.
 */
class LiveSessionViewModel(
    private val dataSource: SessionDataSource,
    private val pairingStore: PairingStore,
    private val sessionRepository: SessionRepository,
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null,
    private val operationsDataSource: OperationsDataSource? = null
) : ViewModel() {

    private val activeSessions = MutableStateFlow<List<SessionDto>>(emptyList())
    private val loadingSessions = MutableStateFlow(false)
    private val sessionsError = MutableStateFlow(false)
    private val extras = MutableStateFlow(LiveExtras())

    val uiState: StateFlow<LiveSessionUiState> = runCombinedState()

    init {
        loadActiveSessions()
        loadStartOptions()
    }

    private fun runCombinedState(): StateFlow<LiveSessionUiState> {
        val sessionAndExtras = combine(sessionRepository.state, extras) { state, extra ->
            state to extra
        }
        return combine(
            activeSessions,
            loadingSessions,
            sessionsError,
            sessionAndExtras
        ) { sessions, loading, error, pair ->
            val sessionState = pair.first
            val extra = pair.second
            LiveSessionUiState(
                activeSessions = sessions,
                loadingSessions = loading,
                sessionsError = error,
                selectedSessionId = sessionState.session?.id,
                sessionState = sessionState,
                units = extra.units,
                unitsLoading = extra.unitsLoading,
                selectedUnit = extra.selectedUnit,
                previousSession = extra.previousSession,
                startingSession = extra.startingSession,
                startSessionError = extra.startSessionError,
                candidates = extra.candidates,
                candidatesLoading = extra.candidatesLoading,
                candidatesError = extra.candidatesError,
                selectedCandidate = extra.selectedCandidate,
                profileLoading = extra.profileLoading,
                profileError = extra.profileError,
                profile = extra.profile,
                latestImageUrl = extra.latestImageUrl,
                imageLoading = extra.imageLoading,
                imageError = extra.imageError,
                shotUpdateFailed = extra.shotUpdateFailed,
                updatingShotIds = extra.updatingShotIds,
                cameraOnline = extra.cameraOnline,
                cameraDims = extra.cameraDims,
                captureAction = extra.captureAction
            )
        }.stateIn(viewModelScope, SharingStarted.Eagerly, LiveSessionUiState())
    }

    fun loadActiveSessions() {
        val address = workstationAddress() ?: return
        loadingSessions.value = true
        sessionsError.value = false
        viewModelScope.launch {
            when (val result = dataSource.activeSessions(address)) {
                is PilssResult.Success -> {
                    loadingSessions.value = false
                    activeSessions.value = result.data
                    // Show the running session immediately; no extra tap needed.
                    result.data.firstOrNull()?.let { running ->
                        sessionRepository.openSession(running.id)
                        loadCandidatesFor(running)
                    }
                }
                is PilssResult.Failure -> {
                    loadingSessions.value = false
                    sessionsError.value = true
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /** Previous settings + editable unit choices for a phone-started session. */
    fun loadStartOptions() {
        val address = workstationAddress() ?: return
        extras.update { it.copy(unitsLoading = true) }
        viewModelScope.launch {
            val history = dataSource.history(address, limit = 1)
            if (history is PilssResult.Success) {
                extras.update { it.copy(previousSession = history.data.firstOrNull()) }
            }
            val operations = operationsDataSource
            if (operations == null) {
                extras.update { it.copy(unitsLoading = false) }
                return@launch
            }
            when (val units = operations.units(address)) {
                is PilssResult.Success -> extras.update { current ->
                    current.copy(
                        units = units.data,
                        unitsLoading = false,
                        selectedUnit = current.selectedUnit ?: units.data
                            .firstOrNull { !it.isDisplayOnly }
                            ?.unitNumber
                    )
                }
                is PilssResult.Failure -> extras.update {
                    it.copy(unitsLoading = false)
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun selectUnit(unitNumber: String) {
        extras.update { it.copy(selectedUnit = unitNumber, startSessionError = null) }
    }

    fun startSession() {
        val address = workstationAddress()
        val operations = operationsDataSource
        val extra = extras.value
        val unit = extra.selectedUnit
        if (address == null || operations == null || unit == null) {
            extras.update {
                it.copy(startSessionError = "Select a unit before starting a session.")
            }
            return
        }
        val previous = extra.previousSession
        extras.update { it.copy(startingSession = true, startSessionError = null) }
        viewModelScope.launch {
            val request = StartSessionRequest(
                unitNumber = unit,
                name = "Session $unit",
                targetType = previous?.targetType ?: "figure_eleven",
                targetCount = previous?.targetCount ?: 20,
                bulletsPerDrill = previous?.bulletsPerDrill,
                sessionRange = previous?.sessionRange,
                drillType = previous?.drillType
            )
            when (val result = operations.startSession(address, request)) {
                is PilssResult.Success -> {
                    extras.update {
                        it.copy(startingSession = false, startSessionError = null)
                    }
                    activeSessions.value = listOf(result.data)
                    sessionRepository.openSession(result.data.id)
                    loadCandidatesFor(result.data)
                }
                is PilssResult.Failure -> extras.update {
                    it.copy(
                        startingSession = false,
                        startSessionError = userMessage(result.error)
                    )
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun dismissStartError() {
        extras.update { it.copy(startSessionError = null) }
    }

    /** Reload the roster for the open session (also used after management). */
    fun reloadCandidates() {
        sessionRepository.state.value.session?.let { loadCandidatesFor(it) }
    }

    private fun loadCandidatesFor(session: SessionDto) {
        val address = workstationAddress() ?: return
        val operations = operationsDataSource ?: return
        val unitNumber = session.unitNumber ?: return
        extras.update { it.copy(candidatesLoading = true, candidatesError = false) }
        viewModelScope.launch {
            when (val result = operations.candidates(address, unitNumber)) {
                is PilssResult.Success -> extras.update { current ->
                    current.copy(
                        candidates = result.data,
                        candidatesLoading = false,
                        candidatesError = false,
                        selectedCandidate = current.selectedCandidate?.let { selected ->
                            result.data.firstOrNull {
                                it.shooterId == selected.shooterId
                            }
                        }
                    )
                }
                is PilssResult.Failure -> extras.update {
                    it.copy(candidatesLoading = false, candidatesError = true)
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun selectCandidate(candidate: CandidateDto) {
        extras.update {
            it.copy(
                selectedCandidate = candidate,
                profile = null,
                profileError = false,
                profileLoading = true,
                latestImageUrl = null,
                imageError = false,
                imageLoading = true
            )
        }
        val address = workstationAddress() ?: return
        val operations = operationsDataSource ?: return
        viewModelScope.launch {
            when (val result = operations.profile(address, candidate.shooterId)) {
                is PilssResult.Success -> extras.update { current ->
                    if (current.selectedCandidate?.shooterId == candidate.shooterId) {
                        current.copy(profile = result.data, profileLoading = false)
                    } else current
                }
                is PilssResult.Failure -> extras.update { current ->
                    if (current.selectedCandidate?.shooterId == candidate.shooterId) {
                        current.copy(profileLoading = false, profileError = true)
                    } else current
                }
                PilssResult.Loading -> Unit
            }
        }
        viewModelScope.launch {
            when (val result = operations.latestImage(address, candidate.shooterId)) {
                is PilssResult.Success -> extras.update { current ->
                    if (current.selectedCandidate?.shooterId == candidate.shooterId) {
                        current.copy(
                            latestImageUrl = result.data.imageUrl,
                            imageLoading = false,
                            imageError = false
                        )
                    } else current
                }
                is PilssResult.Failure -> extras.update { current ->
                    if (current.selectedCandidate?.shooterId == candidate.shooterId) {
                        current.copy(imageLoading = false, imageError = true)
                    } else current
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun clearSelectedCandidate() {
        extras.update {
            it.copy(
                selectedCandidate = null,
                profile = null,
                profileLoading = false,
                profileError = false,
                latestImageUrl = null,
                imageLoading = false,
                imageError = false
            )
        }
    }

    /** Mark a detected shot as a false positive (or restore it). */
    fun setShotValidity(shotId: String, isValid: Boolean) {
        val address = workstationAddress() ?: return
        val operations = operationsDataSource ?: return
        if (shotId in extras.value.updatingShotIds) return
        extras.update {
            it.copy(
                shotUpdateFailed = false,
                updatingShotIds = it.updatingShotIds + shotId
            )
        }
        viewModelScope.launch {
            val result = operations.updateShotValidity(address, shotId, isValid)
            extras.update {
                it.copy(updatingShotIds = it.updatingShotIds - shotId)
            }
            when (result) {
                is PilssResult.Success -> sessionRepository.resync()
                is PilssResult.Failure -> extras.update {
                    it.copy(shotUpdateFailed = true)
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun dismissShotError() {
        extras.update { it.copy(shotUpdateFailed = false) }
    }

    /** Paired endpoint wins; otherwise the explicit manual configuration. */
    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { return WorkstationAddress(it.host, it.port) }
        return configStore?.load()
    }

    fun openSession(sessionId: String) {
        activeSessions.value = activeSessions.value.filter { it.id != sessionId }
        sessionRepository.openSession(sessionId)
        viewModelScope.launch {
            // Wait for the authoritative session exactly once. Collecting
            // continuously here used to reload the roster on every state
            // emission (including every shot), which hammered the backend.
            val resolved = withTimeoutOrNull(15_000) {
                sessionRepository.state.first { state ->
                    !state.loading && state.session?.id == sessionId
                }
            }
            resolved?.session?.let { loadCandidatesFor(it) }
        }
    }

    fun resync() = sessionRepository.resync()

    fun closeSession() {
        sessionRepository.closeRealtime()
        extras.update {
            it.copy(
                candidates = emptyList(),
                selectedCandidate = null,
                profile = null,
                latestImageUrl = null,
                imageError = false,
                cameraOnline = null,
                cameraDims = null,
                captureAction = CaptureActionState.Idle
            )
        }
        // Deliberately do NOT auto-reload: a running session still exists
        // server-side, and re-opening it immediately would make CLOSE VIEW
        // a no-op. The start panel lists it with an explicit OPEN action.
    }


    /** Lane-camera reachability for the console camera card. */
    fun loadCameraPing() {
        val address = workstationAddress() ?: return
        val operations = operationsDataSource ?: return
        viewModelScope.launch {
            when (val result = operations.cameraPing(address)) {
                is PilssResult.Success -> {
                    val ping = result.data
                    extras.update {
                        it.copy(
                            cameraOnline = ping.online,
                            cameraDims = ping.width?.let { w ->
                                ping.height?.let { h -> "$w \u00d7 $h" }
                            }
                        )
                    }
                }
                is PilssResult.Failure -> extras.update {
                    it.copy(cameraOnline = null, cameraDims = null)
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /**
     * Before Fire / Trigger capture (RN parity): offline cameras are
     * refused before any capture call; success resyncs authoritative
     * REST state so shots/geometry/baseline refresh immediately.
     */
    fun runCaptureAction(which: CaptureAction) {
        val address = workstationAddress() ?: return
        val operations = operationsDataSource ?: return
        val sessionId = sessionRepository.state.value.session?.id ?: return
        viewModelScope.launch {
            var online = extras.value.cameraOnline
            if (online == null) {
                val ping = operations.cameraPing(address)
                if (ping is PilssResult.Success) {
                    online = ping.data.online
                    val dims = ping.data.width?.let { w -> ping.data.height?.let { h -> "$w \u00d7 $h" } }
                    extras.update { it.copy(cameraOnline = online, cameraDims = dims) }
                }
            }
            if (online != true) {
                extras.update {
                    it.copy(
                        captureAction = CaptureActionState.Error(
                            which,
                            "Camera is offline. Start the lane camera on the workstation."
                        )
                    )
                }
                return@launch
            }
            extras.update { it.copy(captureAction = CaptureActionState.Busy(which)) }
            when (which) {
                CaptureAction.BEFORE -> when (val r = operations.captureBeforeFire(address, sessionId)) {
                    is PilssResult.Success -> {
                        sessionRepository.resync()
                        loadCameraPing()
                        extras.update {
                            it.copy(
                                captureAction = CaptureActionState.Ok(
                                    which,
                                    r.data.method?.let { method -> "Baseline captured \u00b7 $method" }
                                        ?: "Baseline captured and calibrated."
                                )
                            )
                        }
                    }
                    is PilssResult.Failure -> extras.update {
                        it.copy(captureAction = CaptureActionState.Error(which, captureActionErrorMessage(r.error.kind)))
                    }
                    PilssResult.Loading -> Unit
                }
                CaptureAction.TRIGGER -> when (val r = operations.triggerShot(address, sessionId)) {
                    is PilssResult.Success -> {
                        sessionRepository.resync()
                        extras.update {
                            it.copy(
                                captureAction = CaptureActionState.Ok(
                                    which,
                                    "Trigger processed \u2014 shot captured and scored."
                                )
                            )
                        }
                    }
                    is PilssResult.Failure -> extras.update {
                        it.copy(captureAction = CaptureActionState.Error(which, captureActionErrorMessage(r.error.kind)))
                    }
                    PilssResult.Loading -> Unit
                }
            }
        }
    }

    private fun userMessage(error: PilssError): String = when (error.kind) {
        PilssErrorKind.FORBIDDEN -> "Your role cannot perform this action."
        PilssErrorKind.UNAUTHORIZED -> "Session expired. Sign in again."
        PilssErrorKind.NETWORK_UNREACHABLE, PilssErrorKind.CONNECTION_TIMEOUT ->
            "Workstation unreachable. Check the connection."
        else -> error.message ?: "The workstation rejected the request."
    }
}

/** Which lane-capture action is in flight (RN Before Fire / Trigger). */
enum class CaptureAction { BEFORE, TRIGGER }

/** Capture feedback state for the lane-control cards. */
sealed interface CaptureActionState {
    data object Idle : CaptureActionState
    data class Busy(val action: CaptureAction) : CaptureActionState
    data class Ok(val action: CaptureAction, val message: String) : CaptureActionState
    data class Error(val action: CaptureAction, val message: String) : CaptureActionState
}

/** RN actionError mapping (Stage 13D): fixed user-safe copy per kind. */
internal fun captureActionErrorMessage(kind: PilssErrorKind): String = when (kind) {
    PilssErrorKind.UNAUTHORIZED -> "Session expired. Sign in again to capture."
    PilssErrorKind.FORBIDDEN -> "This account cannot operate the lane camera."
    PilssErrorKind.CONNECTION_TIMEOUT -> "The workstation did not answer in time. Try again."
    PilssErrorKind.NETWORK_UNREACHABLE -> "Workstation unreachable. Check the Wi-Fi connection."
    else -> "The workstation rejected the capture request."
}

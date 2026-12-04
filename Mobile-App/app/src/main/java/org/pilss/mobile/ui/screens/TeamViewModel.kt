package org.pilss.mobile.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AddShooterRequest
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.CreateUnitRequest
import org.pilss.mobile.data.dto.UnitSummaryDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.OperationsDataSource

/**
 * Team / unit management state.
 *
 * The backend owns authorization: a shooter or technician will receive a
 * 403 from the unit-management endpoints even if this screen is reachable.
 * The screen itself is only offered to instructor/developer roles.
 */
data class TeamUiState(
    val units: List<UnitSummaryDto> = emptyList(),
    val unitsLoading: Boolean = false,
    val unitsError: String? = null,
    val selectedUnit: String? = null,
    val candidates: List<CandidateDto> = emptyList(),
    val candidatesLoading: Boolean = false,
    val candidatesError: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val addFormResetToken: Int = 0,
    val createFormResetToken: Int = 0
) {
    val selectedUnitSummary: UnitSummaryDto?
        get() = units.firstOrNull { it.unitNumber == selectedUnit }

    val editableUnits: List<UnitSummaryDto>
        get() = units.filterNot { it.isDisplayOnly }
}

class TeamViewModel(
    private val operations: OperationsDataSource,
    private val pairingStore: PairingStore,
    private val configStore: WorkstationConfigStore? = null
) : ViewModel() {

    private val _uiState = MutableStateFlow(TeamUiState())
    val uiState: StateFlow<TeamUiState> = _uiState.asStateFlow()

    init {
        loadUnits()
    }

    fun loadUnits() {
        val address = workstationAddress()
        if (address == null) {
            _uiState.update {
                it.copy(
                    unitsLoading = false,
                    unitsError = "Not connected to a workstation."
                )
            }
            return
        }
        _uiState.update { it.copy(unitsLoading = true, unitsError = null) }
        viewModelScope.launch {
            when (val result = operations.units(address)) {
                is PilssResult.Success -> _uiState.update { current ->
                    val selected = current.selectedUnit
                        ?.takeIf { number -> result.data.any { it.unitNumber == number } }
                        ?: result.data.firstOrNull()?.unitNumber
                    current.copy(
                        units = result.data,
                        unitsLoading = false,
                        unitsError = null,
                        selectedUnit = selected
                    )
                }
                is PilssResult.Failure -> _uiState.update {
                    it.copy(
                        unitsLoading = false,
                        unitsError = userMessage(result.error)
                    )
                }
                PilssResult.Loading -> Unit
            }
            val selected = _uiState.value.selectedUnit
            if (selected != null && _uiState.value.candidates.isEmpty()) {
                loadCandidates(selected)
            }
        }
    }

    fun selectUnit(unitNumber: String) {
        if (_uiState.value.selectedUnit == unitNumber) return
        _uiState.update {
            it.copy(
                selectedUnit = unitNumber,
                candidates = emptyList(),
                candidatesError = null,
                error = null,
                notice = null
            )
        }
        loadCandidates(unitNumber)
    }

    fun loadCandidates(unitNumber: String) {
        val address = workstationAddress()
        if (address == null) {
            _uiState.update {
                it.copy(candidatesError = "Not connected to a workstation.")
            }
            return
        }
        _uiState.update {
            it.copy(candidatesLoading = true, candidatesError = null)
        }
        viewModelScope.launch {
            when (val result = operations.candidates(address, unitNumber)) {
                is PilssResult.Success -> _uiState.update { current ->
                    if (current.selectedUnit != unitNumber) current
                    else current.copy(
                        candidates = result.data,
                        candidatesLoading = false,
                        candidatesError = null
                    )
                }
                is PilssResult.Failure -> _uiState.update { current ->
                    if (current.selectedUnit != unitNumber) current
                    else current.copy(
                        candidatesLoading = false,
                        candidatesError = userMessage(result.error)
                    )
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    fun createUnit(unitNumber: String, displayName: String) {
        val address = workstationAddress() ?: return notConnected()
        val number = unitNumber.trim()
        if (number.isBlank()) {
            _uiState.update { it.copy(error = "Enter a unit number.") }
            return
        }
        mutate {
            when (
                val result = operations.createUnit(
                    address,
                    CreateUnitRequest(
                        unitNumber = number,
                        displayName = displayName.trim().ifBlank { number }
                    )
                )
            ) {
                is PilssResult.Success -> {
                    _uiState.update {
                        it.copy(
                            busy = false,
                            error = null,
                            notice = "Unit ${result.data.unitNumber} created.",
                            createFormResetToken = it.createFormResetToken + 1
                        )
                    }
                    refreshAfterMutation(selectUnit = result.data.unitNumber)
                }
                is PilssResult.Failure -> fail(result.error)
                PilssResult.Loading -> Unit
            }
        }
    }

    fun addCandidate(
        unitNumber: String,
        shooterId: String,
        shooterName: String,
        rank: String
    ) {
        val address = workstationAddress() ?: return notConnected()
        val id = shooterId.trim()
        val name = shooterName.trim()
        if (id.isBlank() || name.isBlank()) {
            _uiState.update {
                it.copy(error = "Candidate ID and name are required.")
            }
            return
        }
        mutate {
            when (
                val result = operations.addCandidate(
                    address,
                    unitNumber,
                    AddShooterRequest(
                        shooterId = id,
                        shooterName = name,
                        rank = rank.trim().ifBlank { "Pvt" }
                    )
                )
            ) {
                is PilssResult.Success -> {
                    _uiState.update {
                        it.copy(
                            busy = false,
                            error = null,
                            notice = "${result.data.displayName} added to $unitNumber.",
                            addFormResetToken = it.addFormResetToken + 1
                        )
                    }
                    refreshAfterMutation(selectUnit = unitNumber)
                }
                is PilssResult.Failure -> fail(result.error)
                PilssResult.Loading -> Unit
            }
        }
    }

    fun moveCandidate(unitNumber: String, shooterId: String, targetUnit: String) {
        val address = workstationAddress() ?: return notConnected()
        if (targetUnit == unitNumber) return
        mutate {
            when (
                val result = operations.moveCandidate(
                    address,
                    unitNumber,
                    shooterId,
                    targetUnit
                )
            ) {
                is PilssResult.Success -> {
                    _uiState.update {
                        it.copy(
                            busy = false,
                            error = null,
                            notice = "${result.data.displayName} moved to $targetUnit."
                        )
                    }
                    refreshAfterMutation(selectUnit = targetUnit)
                }
                is PilssResult.Failure -> fail(result.error)
                PilssResult.Loading -> Unit
            }
        }
    }

    fun removeCandidate(unitNumber: String, shooterId: String) {
        val address = workstationAddress() ?: return notConnected()
        mutate {
            when (val result = operations.removeCandidate(address, unitNumber, shooterId)) {
                is PilssResult.Success -> {
                    _uiState.update {
                        it.copy(
                            busy = false,
                            error = null,
                            notice = "Candidate removed from $unitNumber."
                        )
                    }
                    refreshAfterMutation(selectUnit = unitNumber)
                }
                is PilssResult.Failure -> fail(result.error)
                PilssResult.Loading -> Unit
            }
        }
    }

    fun dismissMessage() {
        _uiState.update { it.copy(error = null, notice = null) }
    }

    private fun mutate(block: suspend () -> Unit) {
        if (_uiState.value.busy) return
        _uiState.update { it.copy(busy = true, error = null, notice = null) }
        viewModelScope.launch { block() }
    }

    private fun fail(error: PilssError) {
        _uiState.update {
            it.copy(busy = false, error = userMessage(error), notice = null)
        }
    }

    private fun notConnected() {
        _uiState.update {
            it.copy(busy = false, error = "Not connected to a workstation.")
        }
    }

    private fun refreshAfterMutation(selectUnit: String) {
        val address = workstationAddress() ?: return
        viewModelScope.launch {
            when (val units = operations.units(address)) {
                is PilssResult.Success -> _uiState.update {
                    it.copy(units = units.data, unitsLoading = false)
                }
                else -> Unit
            }
            _uiState.update { it.copy(selectedUnit = selectUnit) }
            loadCandidates(selectUnit)
        }
    }

    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let {
            return WorkstationAddress(it.host, it.port)
        }
        return configStore?.load()
    }

    private fun userMessage(error: PilssError): String = when (error.kind) {
        PilssErrorKind.FORBIDDEN ->
            "Your role cannot manage units or candidates."
        PilssErrorKind.UNAUTHORIZED -> "Session expired. Sign in again."
        PilssErrorKind.NETWORK_UNREACHABLE, PilssErrorKind.CONNECTION_TIMEOUT ->
            "Workstation unreachable. Check the connection."
        PilssErrorKind.HTTP_ERROR -> when (error.message) {
            "HTTP 404" -> "Unit or candidate not found."
            "HTTP 409" -> "That unit or candidate already exists."
            else -> error.message ?: "The workstation rejected the request."
        }
        else -> error.message ?: "The workstation rejected the request."
    }
}

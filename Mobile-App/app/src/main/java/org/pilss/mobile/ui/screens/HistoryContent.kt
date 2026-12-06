package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.repository.SessionDetail
import org.pilss.mobile.data.repository.SessionRepository
import org.pilss.mobile.ui.components.ShotPlot
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.ui.unit.sp
import org.pilss.mobile.ui.kit.TarisBackButton
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisEmptyState
import org.pilss.mobile.ui.kit.TarisKeyRow
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisSkeletonRows
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType

/**
 * HISTORY tab (Stage 8): paginated session history (REST only) with a
 * REST-only detail view (session + final shots + authoritative statistics).
 * Completed sessions NEVER open a WebSocket.
 */
data class HistoryUiState(
    val loading: Boolean = false,
    val error: Boolean = false,
    val sessions: List<org.pilss.mobile.data.dto.SessionDto> = emptyList(),
    val endReached: Boolean = false,
    val detailLoading: Boolean = false,
    val detailNotFound: Boolean = false,
    val detail: SessionDetail? = null
)

class HistoryViewModel(
    private val repository: SessionRepository
) : ViewModel() {

    private val _loading = MutableStateFlow(false)
    private val _error = MutableStateFlow(false)
    private val _sessions = MutableStateFlow<List<org.pilss.mobile.data.dto.SessionDto>>(emptyList())
    private val _endReached = MutableStateFlow(false)
    private val _detail = MutableStateFlow<SessionDetail?>(null)
    private val _detailLoading = MutableStateFlow(false)
    private val _detailNotFound = MutableStateFlow(false)

    private var offset = 0
    private val pageSize = 50

    val uiState: StateFlow<HistoryUiState> = combine(
        _loading, _error, _sessions, _endReached, combine(_detail, _detailLoading, _detailNotFound) { d, dl, dn ->
            Triple(d, dl, dn)
        }
    ) { loading, error, sessions, endReached, (detail, detailLoading, detailNotFound) ->
        HistoryUiState(
            loading = loading,
            error = error,
            sessions = sessions,
            endReached = endReached,
            detail = detail,
            detailLoading = detailLoading,
            detailNotFound = detailNotFound
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, HistoryUiState())

    init {
        loadMore()
    }

    fun refresh() {
        offset = 0
        _endReached.value = false
        _sessions.value = emptyList()
        loadMore()
    }

    /** Paged history — never downloads unbounded history. */
    fun loadMore() {
        if (_loading.value || _endReached.value) return
        _loading.value = true
        _error.value = false
        viewModelScope.launch {
            when (val result = repository.fetchHistory(limit = pageSize, offset = offset)) {
                is PilssResult.Success -> {
                    val page = result.data
                    _sessions.value = _sessions.value + page
                    _endReached.value = page.size < pageSize
                    offset += page.size
                }
                is PilssResult.Failure -> _error.value = true
                PilssResult.Loading -> Unit
            }
            _loading.value = false
        }
    }

    fun openDetail(sessionId: String) {
        _detailLoading.value = true
        _detailNotFound.value = false
        viewModelScope.launch {
            when (val result = repository.fetchSessionDetail(sessionId)) {
                is PilssResult.Success -> _detail.value = result.data
                is PilssResult.Failure -> _detailNotFound.value = true
                PilssResult.Loading -> Unit
            }
            _detailLoading.value = false
        }
    }

    fun closeDetail() {
        _detail.value = null
        _detailNotFound.value = false
    }
}

@Composable
fun HistoryContent() {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: HistoryViewModel = viewModel(
        factory = viewModelFactory {
            initializer { HistoryViewModel(app.container.sessionRepository) }
        }
    )
    val state by viewModel.uiState.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 600.dp)
        ) {
            val detail = state.detail
            when {
                detail != null -> SessionDetailContent(
                    detail = detail,
                    onBack = viewModel::closeDetail
                )
                state.detailNotFound -> {
                    DetailBackHeader(label = "Session detail", onBack = viewModel::closeDetail)
                    TarisListItem(
                        icon = Icons.Rounded.ErrorOutline,
                        tone = TarisTone.OFFLINE,
                        title = "SESSION UNAVAILABLE",
                        subtitle = "This session could not be loaded from the workstation.",
                        trailing = {
                            TarisKitChipButton(
                                text = "BACK",
                                onClick = viewModel::closeDetail,
                                variant = TarisButtonVariant.SOFT
                            )
                        }
                    )
                }
                state.detailLoading -> {
                    DetailBackHeader(label = "Loading session\u2026", onBack = viewModel::closeDetail, loadingStyle = true)
                    TarisSkeletonRows(rows = 4)
                }
                else -> {
                    when {
                        state.loading && state.sessions.isEmpty() -> TarisSkeletonRows(rows = 4)
                        state.error && state.sessions.isEmpty() -> TarisListItem(
                            icon = Icons.Rounded.WifiOff,
                            tone = TarisTone.OFFLINE,
                            title = "Unable to load session history",
                            subtitle = "The workstation did not respond.",
                            trailing = {
                                TarisKitChipButton(
                                    text = "RETRY",
                                    onClick = viewModel::refresh,
                                    variant = TarisButtonVariant.SOFT
                                )
                            }
                        )
                        !state.error && state.sessions.isEmpty() && !state.loading -> TarisEmptyState(
                            icon = Icons.Rounded.History,
                            title = "NO SESSION HISTORY",
                            message = "Sessions recorded by the workstation will appear here."
                        )
                        else -> {
                            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                state.sessions.forEach { session ->
                                    TarisListItem(
                                        icon = Icons.Rounded.GpsFixed,
                                        tone = TarisTone.PRIMARY,
                                        title = session.name,
                                        subtitle = "${session.status.uppercase()} \u00b7 ${session.sessionDate ?: session.createdAt?.take(10) ?: "\u2014"}",
                                        trailing = {
                                            TarisKitChipButton(
                                                text = "OPEN",
                                                onClick = { viewModel.openDetail(session.id) },
                                                variant = TarisButtonVariant.SOFT
                                            )
                                        }
                                    )
                                }
                            }
                            if (!state.endReached) {
                                Spacer(modifier = Modifier.height(12.dp))
                                TarisKitButton(
                                    text = "LOAD MORE",
                                    onClick = viewModel::loadMore,
                                    variant = TarisButtonVariant.OUTLINE,
                                    size = TarisButtonSize.MD,
                                    icon = Icons.Rounded.ExpandMore,
                                    loading = state.loading,
                                    block = true
                                )
                            }
                        }
                    }
                    if (state.error && state.sessions.isNotEmpty()) {
                        Text(
                            text = "Some history could not be loaded.",
                            style = TarisType.caption,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailBackHeader(label: String, onBack: () -> Unit, loadingStyle: Boolean = false) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 4.dp)
            .padding(top = 4.dp, bottom = if (loadingStyle) 16.dp else 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TarisBackButton(onClick = onBack, contentDescription = "Back to history")
        if (loadingStyle) {
            Text(
                text = label,
                style = TarisType.subtitle,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            Text(
                text = label.uppercase(),
                style = TarisType.micro.copy(letterSpacing = 1.2.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun SessionDetailContent(
    detail: SessionDetail,
    onBack: () -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    DetailBackHeader(label = "Session detail", onBack = onBack)
    Text(
        text = detail.session.name,
        style = TarisType.h3,
        color = scheme.onSurface,
        modifier = Modifier.padding(bottom = 4.dp)
    )
    Text(
        text = "${detail.session.status.uppercase()} \u00b7 unit ${detail.session.unitNumber ?: "\u2014"}",
        style = TarisType.metricSm,
        color = scheme.onSurfaceVariant
    )

    TarisSection(title = "Final statistics")
    TarisCard(paddingDp = 16f) {
        val stats = detail.statistics
        TarisKeyRow(
            label = "Total shots",
            value = (stats?.totalShots ?: detail.shots.size).toString()
        )
        stats?.averageDiameterPx?.let { avg ->
            TarisKeyRow(label = "Avg diameter", value = "$avg px")
        }
        if (!stats?.cameraStatus.isNullOrBlank()) {
            TarisKeyRow(label = "Camera", value = stats!!.cameraStatus!!, valueStyle = TarisType.bodySm)
        }
    }

    TarisSection(title = "Shot positions")
    TarisCard(paddingDp = 16f) {
        ShotPlot(shots = detail.shots, modifier = Modifier.fillMaxWidth())
    }

    TarisSection(title = "Shots (${detail.shots.size})")
    if (detail.shots.isEmpty()) {
        Text(
            text = "No shots recorded in this session.",
            style = TarisType.bodySm,
            color = scheme.onSurfaceVariant
        )
    } else {
        TarisCard(paddingDp = 16f) {
            detail.shots.takeLast(10).reversed().forEach { shot ->
                DetailShotRow(shot = shot)
            }
        }
    }

    Spacer(modifier = Modifier.height(24.dp))
    TarisKitButton(
        text = "BACK TO HISTORY",
        onClick = onBack,
        variant = TarisButtonVariant.OUTLINE,
        size = TarisButtonSize.MD,
        icon = Icons.AutoMirrored.Rounded.ArrowBack,
        block = true
    )
}

@Composable
private fun DetailShotRow(shot: ShotDto) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = "#${shot.shotNumber}${if (shot.isValid) "" else " (invalid)"}",
            style = TarisType.metricSm,
            color = scheme.onSurface
        )
        Text(
            text = if (shot.zoneName != null) {
                "${shot.zoneName} \u00b7 ${shot.score ?: "\u2014"} pts"
            } else {
                "zone \u2014"
            },
            style = TarisType.metricSm,
            color = scheme.onSurfaceVariant
        )
    }
}

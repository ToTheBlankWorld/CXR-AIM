package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssSkeletonRows
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.ShotPlot
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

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

    Column(modifier = Modifier.fillMaxWidth()) {
        state.detail?.let { detail ->
            SessionDetailContent(
                detail = detail,
                onBack = viewModel::closeDetail
            )
            return@Column
        }
        if (state.detailNotFound) {
            PilssCard {
                Text(
                    text = "SESSION UNAVAILABLE",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "This session could not be loaded from the workstation.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                PilssSecondaryButton(text = "BACK TO HISTORY", onClick = viewModel::closeDetail, modifier = Modifier.fillMaxWidth())
            }
            return@Column
        }
        if (state.detailLoading) {
            PilssLoadingIndicator(label = "Loading session…")
            return@Column
        }

        when {
            state.loading && state.sessions.isEmpty() -> PilssSkeletonRows(rows = 4)
            state.error && state.sessions.isEmpty() -> PilssCard {
                Text(
                    text = "Unable to load session history from the workstation.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
                PilssSecondaryButton(text = "RETRY", onClick = viewModel::refresh, modifier = Modifier.fillMaxWidth())
            }
            !state.error && state.sessions.isEmpty() -> PilssCard {
                Text(
                    text = "NO SESSION HISTORY",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "Sessions recorded by the workstation will appear here.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            else -> LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = org.pilss.mobile.ui.theme.PilssDimens.registryListMaxHeight)
            ) {
                items(state.sessions, key = { it.id }) { session ->
                    PilssCard(modifier = Modifier.padding(vertical = PilssSpacing.xs)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = session.name,
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = "${session.status.uppercase()} · ${session.sessionDate ?: session.createdAt?.take(10) ?: "—"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            PilssSecondaryButton(
                                text = "OPEN",
                                onClick = { viewModel.openDetail(session.id) }
                            )
                        }
                    }
                }
                item {
                    if (!state.endReached) {
                        PilssSecondaryButton(
                            text = "LOAD MORE",
                            onClick = viewModel::loadMore,
                            modifier = Modifier.fillMaxWidth().padding(vertical = PilssSpacing.sm)
                        )
                    }
                }
            }
        }
        if (state.error && state.sessions.isNotEmpty()) {
            Text(
                text = "Some history could not be loaded.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(PilssSpacing.sm)
            )
        }
    }
}

@Composable
private fun SessionDetailContent(
    detail: SessionDetail,
    onBack: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
    ) {
        PilssCard {
            Text(
                text = detail.session.name,
                style = MaterialTheme.typography.headlineSmall,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = "${detail.session.status.uppercase()} · unit ${detail.session.unitNumber ?: "—"}",
                style = PilssTextStyles.MetricSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        PilssSectionHeader(text = "Final statistics")
        PilssCard {
            val stats = detail.statistics
            if (stats == null) {
                Text(
                    text = "No statistics available for this session.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                Text(
                    text = "TOTAL SHOTS ${stats.totalShots}",
                    style = PilssTextStyles.MetricMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = "Avg diameter ${stats.averageDiameterPx ?: "—"} px",
                    style = PilssTextStyles.MetricSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = "Camera ${stats.cameraStatus ?: "—"}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (detail.shots.isNotEmpty()) {
            PilssSectionHeader(text = "Shot positions")
            PilssCard {
                ShotPlot(shots = detail.shots, modifier = Modifier.fillMaxWidth())
            }
            PilssSectionHeader(text = "Shots (${detail.shots.size})")
            PilssCard {
                Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)) {
                    detail.shots.takeLast(10).reversed().forEach { shot ->
                        DetailShotRow(shot = shot)
                    }
                }
            }
        } else {
            PilssSectionHeader(text = "Shots")
            PilssCard {
                Text(
                    text = "No shots recorded in this session.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        PilssSecondaryButton(text = "BACK TO HISTORY", onClick = onBack, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun DetailShotRow(shot: ShotDto) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = "#${shot.shotNumber}${if (shot.isValid) "" else " (invalid)"}",
            style = PilssTextStyles.MetricSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
        Text(
            text = buildString {
                append(shot.zoneName ?: "zone —")
                shot.score?.let { append(" · ")
                    append(it)
                    append(" pts") }
            },
            style = PilssTextStyles.MetricSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

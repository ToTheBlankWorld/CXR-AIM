package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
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
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AuditLogDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.theme.PilssSpacing

data class AuditUiState(
    val loading: Boolean = false,
    val errorMessage: String? = null,
    val entries: List<AuditLogDto> = emptyList()
)

/**
 * AUDIT tab (developer, Stage 9): read-only view of the workstation audit
 * log via the existing developer-only `/admin/audit-logs` endpoint.
 * Backend authorization is the security boundary.
 */
class AuditViewModel(
    private val dataSource: org.pilss.mobile.domain.developer.AuditDataSource,
    private val pairingStore: PairingStore,
    private val configStore: org.pilss.mobile.data.local.WorkstationConfigStore? = null
) : ViewModel() {

    private val _loading = MutableStateFlow(false)
    private val _errorMessage = MutableStateFlow<String?>(null)
    private val _entries = MutableStateFlow<List<AuditLogDto>>(emptyList())

    val uiState: StateFlow<AuditUiState> = combine(
        _loading, _errorMessage, _entries
    ) { loading, errorMessage, entries ->
        AuditUiState(loading = loading, errorMessage = errorMessage, entries = entries)
    }.stateIn(viewModelScope, SharingStarted.Eagerly, AuditUiState())

    fun load() {
        val address = workstationAddress() ?: return
        _loading.value = true
        _errorMessage.value = null
        viewModelScope.launch {
            when (val result = dataSource.auditLogs(address)) {
                is PilssResult.Success -> _entries.value = result.data
                is PilssResult.Failure -> _errorMessage.value =
                    registryLoadErrorMessage(result.error.kind, "audit log")
                PilssResult.Loading -> Unit
            }
            _loading.value = false
        }
    }

    /** Paired endpoint wins; otherwise the explicit manual configuration. */
    private fun workstationAddress(): WorkstationAddress? {
        pairingStore.loadPaired()?.let { return WorkstationAddress(it.host, it.port) }
        return configStore?.load()
    }
}

@Composable
fun AuditContent() {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: AuditViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                AuditViewModel(app.container.auditDataSource, app.container.pairingStore, app.container.configStore)
            }
        }
    )
    val state by viewModel.uiState.collectAsState()

    androidx.compose.runtime.LaunchedEffect(Unit) { viewModel.load() }

    Column(modifier = Modifier.fillMaxWidth()) {
        when {
            state.loading && state.entries.isEmpty() ->
                PilssLoadingIndicator(label = "Loading audit log…")
            state.errorMessage != null && state.entries.isEmpty() -> PilssCard {
                Text(
                    text = state.errorMessage!!,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
                PilssSecondaryButton(text = "RETRY", onClick = viewModel::load, modifier = Modifier.fillMaxWidth())
            }
            state.entries.isEmpty() -> PilssCard {
                Text(
                    text = "No audit events yet.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            else -> LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = org.pilss.mobile.ui.theme.PilssDimens.registryListMaxHeight)
            ) {
                items(state.entries, key = { it.id }) { entry ->
                    PilssCard(modifier = Modifier.padding(vertical = PilssSpacing.xs)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = entry.action,
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                text = entry.createdAt?.replace("T", " ")?.take(19) ?: "—",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        entry.detail?.let {
                            Text(
                                text = it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        entry.username?.let {
                            Text(
                                text = "user: $it",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }
        if (state.entries.isNotEmpty()) {
            PilssSecondaryButton(
                text = "REFRESH",
                onClick = viewModel::load,
                modifier = Modifier.fillMaxWidth().padding(top = PilssSpacing.sm)
            )
        }
    }
}

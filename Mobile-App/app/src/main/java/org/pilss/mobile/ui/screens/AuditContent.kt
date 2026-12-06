package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisEmptyState
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisTextDisabled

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
                .widthIn(max = 600.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (state.loading) {
                TarisListItem(
                    icon = Icons.Rounded.Schedule,
                    tone = TarisTone.MUTED,
                    title = "Loading audit log\u2026"
                )
            }
            when {
                state.errorMessage != null && state.entries.isEmpty() -> TarisListItem(
                    icon = Icons.Rounded.Storage,
                    tone = TarisTone.OFFLINE,
                    title = "Audit log unavailable",
                    subtitle = state.errorMessage,
                    trailing = {
                        TarisKitChipButton(
                            text = "RETRY",
                            onClick = viewModel::load,
                            variant = TarisButtonVariant.SOFT
                        )
                    }
                )
                !state.loading && state.entries.isEmpty() && state.errorMessage == null -> TarisEmptyState(
                    icon = Icons.AutoMirrored.Rounded.FactCheck,
                    title = "No audit events yet."
                )
                else -> state.entries.forEach { entry ->
                    TarisListItem(
                        icon = Icons.AutoMirrored.Rounded.FactCheck,
                        tone = TarisTone.PRIMARY,
                        title = entry.action,
                        subtitle = listOfNotNull(
                            entry.detail,
                            entry.username?.let { user -> "user: $user" }
                        ).joinToString(" \u00b7 ").ifEmpty { null },
                        trailing = entry.createdAt?.let { created ->
                            {
                                Text(
                                    text = created.replace("T", " ").take(19),
                                    style = TarisType.micro,
                                    color = tarisTextDisabled(),
                                    maxLines = 1
                                )
                            }
                        }
                    )
                }
            }
            TarisKitButton(
                text = "REFRESH",
                onClick = viewModel::load,
                variant = TarisButtonVariant.OUTLINE,
                size = TarisButtonSize.MD,
                icon = Icons.Rounded.Refresh,
                loading = state.loading,
                block = true
            )
        }
    }
}

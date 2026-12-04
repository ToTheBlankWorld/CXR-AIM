package org.pilss.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.UnitSummaryDto
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * TEAM tab (instructor/developer).
 *
 * Unit catalog + candidate roster management. Display-only units are
 * visible for reference but never offer mutations; the backend enforces
 * the same rule, so a stale screen cannot bypass it.
 */
@Composable
fun TeamContent(viewModel: TeamViewModel, isDeveloper: Boolean) {
    val state by viewModel.uiState.collectAsState()
    var pendingMove by remember { mutableStateOf<CandidateDto?>(null) }
    var pendingRemove by remember { mutableStateOf<CandidateDto?>(null) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(PilssSpacing.screenPadding),
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
    ) {
        state.error?.let { message ->
            MessageCard(text = message, isError = true, onDismiss = viewModel::dismissMessage)
        }
        state.notice?.let { message ->
            MessageCard(text = message, isError = false, onDismiss = viewModel::dismissMessage)
        }

        if (state.unitsLoading && state.units.isEmpty()) {
            PilssLoadingIndicator(label = "Loading units…")
        } else if (state.units.isEmpty()) {
            PilssCard {
                Text(
                    text = state.unitsError ?: "No units available.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                PilssSecondaryButton(text = "RETRY", onClick = viewModel::loadUnits)
            }
        } else {
            PilssSectionHeader(
                text = "Units (${state.units.size})",
                trailing = {
                    TextButton(onClick = viewModel::loadUnits) { Text("REFRESH") }
                }
            )
            Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
                state.units.forEach { unit ->
                    UnitCard(
                        unit = unit,
                        selected = unit.unitNumber == state.selectedUnit,
                        onClick = { viewModel.selectUnit(unit.unitNumber) }
                    )
                }
            }

            val selected = state.selectedUnitSummary
            if (selected != null) {
                SelectedUnitPanel(
                    unit = selected,
                    state = state,
                    onAddCandidate = { id, name, rank ->
                        viewModel.addCandidate(selected.unitNumber, id, name, rank)
                    },
                    onMove = { candidate -> pendingMove = candidate },
                    onRemove = { candidate -> pendingRemove = candidate }
                )
            }
        }

        if (isDeveloper) {
            CreateUnitSection(state = state, onCreate = viewModel::createUnit)
        }
    }

    pendingMove?.let { candidate ->
        val unit = state.selectedUnitSummary
        if (unit != null) {
            val targets = state.editableUnits.filter { it.unitNumber != unit.unitNumber }
            AlertDialog(
                onDismissRequest = { pendingMove = null },
                title = { Text("Move ${candidate.displayName}") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
                        if (targets.isEmpty()) {
                            Text(
                                text = "No other editable unit is available. Create one first.",
                                style = MaterialTheme.typography.bodyMedium
                            )
                        } else {
                            Text(
                                text = "Choose the destination unit.",
                                style = MaterialTheme.typography.bodyMedium
                            )
                            targets.forEach { target ->
                                PilssSecondaryButton(
                                    text = target.displayName ?: target.unitNumber,
                                    onClick = {
                                        viewModel.moveCandidate(
                                            unit.unitNumber,
                                            candidate.shooterId,
                                            target.unitNumber
                                        )
                                        pendingMove = null
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { pendingMove = null }) { Text("CANCEL") }
                }
            )
        }
    }

    pendingRemove?.let { candidate ->
        val unit = state.selectedUnitSummary
        if (unit != null) {
            AlertDialog(
                onDismissRequest = { pendingRemove = null },
                title = { Text("Remove ${candidate.displayName}?") },
                text = {
                    Text(
                        "This removes the candidate from ${unit.displayName ?: unit.unitNumber} " +
                            "and deletes their existing session records. This cannot be undone."
                    )
                },
                confirmButton = {
                    TextButton(
                        onClick = {
                            viewModel.removeCandidate(unit.unitNumber, candidate.shooterId)
                            pendingRemove = null
                        }
                    ) { Text("REMOVE") }
                },
                dismissButton = {
                    TextButton(onClick = { pendingRemove = null }) { Text("CANCEL") }
                }
            )
        }
    }
}

@Composable
private fun UnitCard(
    unit: UnitSummaryDto,
    selected: Boolean,
    onClick: () -> Unit
) {
    PilssCard(
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
                ) {
                    Text(
                        text = unit.displayName ?: unit.unitNumber,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    if (unit.isDisplayOnly) {
                        Badge(text = "READ-ONLY")
                    }
                    if (selected) {
                        Badge(text = "SELECTED")
                    }
                }
                Text(
                    text = buildString {
                        append("${unit.personnelCount} candidates")
                        unit.unitAvgScore?.let { append(" · avg $it") }
                        unit.topShooterName?.let { append(" · top $it") }
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Text(
                text = if (unit.isDisplayOnly) "VIEW" else "MANAGE",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@Composable
private fun SelectedUnitPanel(
    unit: UnitSummaryDto,
    state: TeamUiState,
    onAddCandidate: (String, String, String) -> Unit,
    onMove: (CandidateDto) -> Unit,
    onRemove: (CandidateDto) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        PilssSectionHeader(
            text = "${unit.displayName ?: unit.unitNumber} roster (${state.candidates.size})"
        )

        when {
            state.candidatesLoading -> PilssLoadingIndicator(label = "Loading candidates…")
            state.candidatesError != null -> PilssCard {
                Text(
                    text = state.candidatesError,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
            }
            state.candidates.isEmpty() -> PilssCard {
                Text(
                    text = if (unit.isDisplayOnly) {
                        "No candidates in this reference unit."
                    } else {
                        "No candidates yet. Add the first one below."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            else -> state.candidates.forEach { candidate ->
                CandidateRow(
                    candidate = candidate,
                    editable = !unit.isDisplayOnly,
                    onMove = { onMove(candidate) },
                    onRemove = { onRemove(candidate) }
                )
            }
        }

        if (!unit.isDisplayOnly) {
            AddCandidateForm(
                busy = state.busy,
                resetToken = state.addFormResetToken,
                onAdd = onAddCandidate
            )
        }
    }
}

@Composable
private fun CandidateRow(
    candidate: CandidateDto,
    editable: Boolean,
    onMove: () -> Unit,
    onRemove: () -> Unit
) {
    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = candidate.displayName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = buildString {
                        candidate.rank?.let { append("$it · ") }
                        append(candidate.shooterId)
                        candidate.unitNumber?.let { append(" · $it") }
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(PilssSpacing.xs))
                Row(horizontalArrangement = Arrangement.spacedBy(PilssSpacing.md)) {
                    Metric(label = "AVG", value = candidate.overallAvgScore?.let { "%.1f".format(it) } ?: "—")
                    Metric(label = "SESSIONS", value = candidate.sessionsConducted?.toString() ?: "—")
                    Metric(label = "STATUS", value = candidate.status ?: "—")
                }
            }
        }
        if (editable) {
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            Row(horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
                PilssSecondaryButton(text = "MOVE", onClick = onMove)
                PilssSecondaryButton(text = "REMOVE", onClick = onRemove)
            }
        }
    }
}

@Composable
private fun AddCandidateForm(
    busy: Boolean,
    resetToken: Int,
    onAdd: (String, String, String) -> Unit
) {
    var shooterId by rememberSaveable { mutableStateOf("") }
    var shooterName by rememberSaveable { mutableStateOf("") }
    var rank by rememberSaveable { mutableStateOf("Pvt") }

    LaunchedEffect(resetToken) {
        if (resetToken > 0) {
            shooterId = ""
            shooterName = ""
            rank = "Pvt"
        }
    }

    PilssCard {
        Text(
            text = "ADD CANDIDATE",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(modifier = Modifier.height(PilssSpacing.sm))
        OutlinedTextField(
            value = shooterId,
            onValueChange = { shooterId = it },
            label = { Text("Candidate ID / service number") },
            singleLine = true,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(PilssSpacing.sm))
        OutlinedTextField(
            value = shooterName,
            onValueChange = { shooterName = it },
            label = { Text("Name") },
            singleLine = true,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(PilssSpacing.sm))
        OutlinedTextField(
            value = rank,
            onValueChange = { rank = it },
            label = { Text("Rank") },
            singleLine = true,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(PilssSpacing.md))
        PilssPrimaryButtonWide(
            text = "ADD TO UNIT",
            onClick = { onAdd(shooterId, shooterName, rank) },
            enabled = !busy && shooterId.isNotBlank() && shooterName.isNotBlank(),
            loading = busy
        )
    }
}

@Composable
private fun CreateUnitSection(
    state: TeamUiState,
    onCreate: (String, String) -> Unit
) {
    var unitNumber by rememberSaveable { mutableStateOf("") }
    var displayName by rememberSaveable { mutableStateOf("") }

    LaunchedEffect(state.createFormResetToken) {
        if (state.createFormResetToken > 0) {
            unitNumber = ""
            displayName = ""
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        PilssSectionHeader(text = "Create unit (developer)")
        PilssCard {
            Text(
                text = "New units are editable. Existing Tamil reference units stay read-only.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            OutlinedTextField(
                value = unitNumber,
                onValueChange = { unitNumber = it },
                label = { Text("Unit number") },
                singleLine = true,
                enabled = !state.busy,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it },
                label = { Text("Display name (optional)") },
                singleLine = true,
                enabled = !state.busy,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(PilssSpacing.md))
            PilssPrimaryButtonWide(
                text = "CREATE UNIT",
                onClick = { onCreate(unitNumber, displayName) },
                enabled = !state.busy && unitNumber.isNotBlank(),
                loading = state.busy
            )
        }
    }
}

@Composable
private fun MessageCard(text: String, isError: Boolean, onDismiss: () -> Unit) {
    val color = if (isError) MaterialTheme.colorScheme.error
    else MaterialTheme.colorScheme.secondary
    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = text,
                style = MaterialTheme.typography.bodyMedium,
                color = color,
                modifier = Modifier.weight(1f)
            )
            TextButton(onClick = onDismiss) { Text("DISMISS") }
        }
    }
}

@Composable
private fun Badge(text: String) {
    Box(
        modifier = Modifier
            .background(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(4.dp)
            )
            .padding(horizontal = 6.dp, vertical = 2.dp)
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun Metric(label: String, value: String) {
    Column {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = PilssTextStyles.MetricSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

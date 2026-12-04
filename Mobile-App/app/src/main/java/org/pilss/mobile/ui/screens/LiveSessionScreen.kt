package org.pilss.mobile.ui.screens

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.data.dto.CandidateDto
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.ui.components.AnimatedCounter
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.RealtimeStatusBadge
import org.pilss.mobile.ui.components.ShotPlot
import org.pilss.mobile.ui.components.TargetVisualizer
import org.pilss.mobile.ui.components.rememberPilssHaptics
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles
import java.net.HttpURLConnection
import java.net.URL

/**
 * LIVE tab.
 *
 * Instructor flow:
 *  1. a running session is opened automatically,
 *  2. otherwise the instructor starts one with the previous session's
 *     settings and chooses the unit,
 *  3. the candidate roster shows names + scores; selecting a candidate
 *     reveals the latest target image and grouping/application scores,
 *  4. every detected shot can be excluded as a false positive.
 *
 * Technical panels (camera monitor, REST diagnostics, raw statistics) are
 * reserved for technician/developer roles so the instructor view stays
 * focused on the squad.
 */
@Composable
fun LiveSessionContent(
    viewModel: LiveSessionViewModel,
    canManageShots: Boolean = false,
    showTechnicalPanels: Boolean = false
) {
    val state by viewModel.uiState.collectAsState()
    val haptics = rememberPilssHaptics()
    val appContext = LocalContext.current.applicationContext as PilssApplication
    val cameraViewModel: CameraMonitorViewModel? = if (showTechnicalPanels) {
        viewModel(
            factory = viewModelFactory {
                initializer {
                    CameraMonitorViewModel(appContext.container.cameraStreamDataSource)
                }
            }
        )
    } else {
        null
    }

    val shotCount = state.sessionState.shots.size
    LaunchedEffect(shotCount) {
        if (shotCount > 0) haptics.tick()
    }
    LaunchedEffect(state.sessionState.sessionClosed) {
        if (state.sessionState.sessionClosed) haptics.confirm()
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(PilssSpacing.screenPadding),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 640.dp),
            verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
        ) {
            if (state.shotUpdateFailed) {
                ErrorCard(
                    text = "Could not update the shot. Check the connection and try again.",
                    onDismiss = viewModel::dismissShotError
                )
            }
            val session = state.sessionState.session
            when {
                session != null -> SessionLiveContent(
                    state = state,
                    viewModel = viewModel,
                    canManageShots = canManageShots,
                    showTechnicalPanels = showTechnicalPanels,
                    cameraViewModel = cameraViewModel
                )
                state.loadingSessions -> PilssLoadingIndicator(label = "Loading live session…")
                else -> SessionStartContent(state = state, viewModel = viewModel)
            }
        }
    }
}

@Composable
private fun SessionStartContent(
    state: LiveSessionUiState,
    viewModel: LiveSessionViewModel
) {
    PilssSectionHeader(
        text = "Session control",
        trailing = {
            TextButton(onClick = viewModel::loadActiveSessions) { Text("REFRESH") }
        }
    )

    if (state.sessionsError) {
        ErrorCard(
            text = "Unable to reach the workstation. Check the connection, then refresh.",
            onDismiss = viewModel::loadActiveSessions
        )
    }

    if (state.activeSessions.isNotEmpty()) {
        PilssCard {
            Text(
                text = "RUNNING SESSION",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            state.activeSessions.forEach { session ->
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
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
                            text = sessionSubtitle(session),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    PilssSecondaryButton(
                        text = "OPEN",
                        onClick = { viewModel.openSession(session.id) }
                    )
                }
            }
        }
    }

    PilssCard {
        Text(
            text = if (state.activeSessions.isEmpty()) {
                "NO SESSION RUNNING"
            } else {
                "START ANOTHER SESSION"
            },
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(modifier = Modifier.height(PilssSpacing.xs))
        Text(
            text = "Select the unit on the firing point. The new session uses the " +
                "previous session's settings unless noted.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        Text(
            text = "UNIT",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(modifier = Modifier.height(PilssSpacing.xs))

        when {
            state.unitsLoading && state.units.isEmpty() ->
                PilssLoadingIndicator(label = "Loading units…")
            state.units.isEmpty() -> Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "No units available from the workstation.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.weight(1f)
                )
                TextButton(onClick = viewModel::loadStartOptions) { Text("RETRY") }
            }
            else -> {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
                ) {
                    state.units.filterNot { it.isDisplayOnly }.forEach { unit ->
                        FilterChip(
                            selected = state.selectedUnit == unit.unitNumber,
                            onClick = { viewModel.selectUnit(unit.unitNumber) },
                            label = {
                                Text(
                                    text = unit.displayName ?: unit.unitNumber,
                                    maxLines = 1
                                )
                            }
                        )
                    }
                }
                val readOnlyUnits = state.units.filter { it.isDisplayOnly }
                if (readOnlyUnits.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    Text(
                        text = "Read-only reference: " +
                            readOnlyUnits.joinToString { it.displayName ?: it.unitNumber },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        PreviousSettings(state.previousSession)

        state.startSessionError?.let { message ->
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error
            )
        }

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        PilssPrimaryButtonWide(
            text = "START SESSION",
            onClick = viewModel::startSession,
            enabled = state.selectedUnit != null && !state.startingSession,
            loading = state.startingSession,
            loadingText = "STARTING SESSION…"
        )
    }
}

@Composable
private fun PreviousSettings(previous: SessionDto?) {
    Text(
        text = "PREVIOUS SESSION SETTINGS",
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    Spacer(modifier = Modifier.height(PilssSpacing.xs))
    if (previous == null) {
        Text(
            text = "No previous session recorded. Default target and 20 targets will be used.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)) {
        InfoLine(label = "SOURCE", value = previous.name)
        InfoLine(label = "TARGET", value = previous.targetType ?: "—")
        InfoLine(label = "RANGE", value = previous.sessionRange ?: "—")
        InfoLine(label = "DRILL", value = previous.drillType ?: "—")
        InfoLine(
            label = "ROUNDS / DRILL",
            value = previous.bulletsPerDrill?.toString() ?: "—"
        )
        InfoLine(label = "TARGETS", value = previous.targetCount?.toString() ?: "—")
        InfoLine(
            label = "CALIBER",
            value = previous.bulletCaliber?.let { "%.2f mm".format(it) } ?: "—"
        )
    }
}

@Composable
private fun SessionLiveContent(
    state: LiveSessionUiState,
    viewModel: LiveSessionViewModel,
    canManageShots: Boolean,
    showTechnicalPanels: Boolean,
    cameraViewModel: CameraMonitorViewModel?
) {
    val sessionState = state.sessionState
    val session = sessionState.session ?: return

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = session.name,
                style = MaterialTheme.typography.headlineSmall,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = sessionSubtitle(session),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        RealtimeStatusBadge(sessionState.connectionState)
    }

    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "SHOTS DETECTED",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                AnimatedCounter(
                    value = sessionState.shots.size,
                    style = PilssTextStyles.MetricMedium
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = "STATUS",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = session.status.uppercase(),
                    style = PilssTextStyles.MetricSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
        }
        Spacer(modifier = Modifier.height(PilssSpacing.sm))
        HorizontalDivider()
        Spacer(modifier = Modifier.height(PilssSpacing.sm))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)
        ) {
            PilssSecondaryButton(text = "RESYNC", onClick = viewModel::resync)
            PilssSecondaryButton(
                text = "CLOSE VIEW",
                onClick = viewModel::closeSession
            )
        }
        if (showTechnicalPanels && sessionState.lastSyncEpochMs != null) {
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            Text(
                text = "Last REST sync: " + java.text.SimpleDateFormat(
                    "HH:mm:ss",
                    java.util.Locale.US
                ).format(java.util.Date(sessionState.lastSyncEpochMs)),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }

    if (sessionState.sessionClosed) {
        PilssCard {
            Text(
                text = "SESSION COMPLETE",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.tertiary
            )
            Text(
                text = "${sessionState.shots.size} shots recorded. Realtime updates stopped.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }

    CandidatesSection(state = state, viewModel = viewModel)

    state.selectedCandidate?.let { candidate ->
        CandidateDetailCard(
            state = state,
            candidate = candidate,
            onClose = viewModel::clearSelectedCandidate
        )
    }

    ShotsSection(
        state = state,
        canManageShots = canManageShots,
        viewModel = viewModel
    )

    if (showTechnicalPanels) {
        if (sessionState.targetGeometry != null) {
            PilssCard {
                Text(
                    text = "TARGET VISUALIZER",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                TargetVisualizer(
                    geometry = sessionState.targetGeometry,
                    shots = sessionState.shots,
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(3f / 4f)
                )
            }
        } else if (sessionState.shots.isNotEmpty()) {
            PilssCard {
                Text(
                    text = "SHOT POSITIONS (MM FROM CENTER)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(PilssSpacing.sm))
                ShotPlot(shots = sessionState.shots, modifier = Modifier.fillMaxWidth())
            }
        }
        cameraViewModel?.let { CameraMonitorCard(viewModel = it) }
        val stats = sessionState.statistics
        PilssCard {
            Text(
                text = "SYSTEM",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "TOTAL SHOTS", value = stats?.totalShots?.toString() ?: "—")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "SESSION", value = stats?.sessionStatus ?: "—")
            Spacer(modifier = Modifier.height(PilssSpacing.xs))
            InfoLine(label = "CAMERA", value = stats?.cameraStatus ?: "—")
        }
    }
}

@Composable
private fun CandidatesSection(
    state: LiveSessionUiState,
    viewModel: LiveSessionViewModel
) {
    PilssSectionHeader(
        text = "Candidates (${state.candidates.size})",
        trailing = {
            TextButton(onClick = viewModel::reloadCandidates) { Text("REFRESH") }
        }
    )
    when {
        state.candidatesLoading -> PilssLoadingIndicator(label = "Loading candidates…")
        state.candidatesError -> ErrorCard(
            text = "Could not load the candidate roster.",
            onDismiss = viewModel::reloadCandidates
        )
        state.candidates.isEmpty() -> PilssCard {
            Text(
                text = "No candidates assigned to this unit.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        else -> Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
            state.candidates.forEach { candidate ->
                CandidateRow(
                    candidate = candidate,
                    selected = state.selectedCandidate?.shooterId == candidate.shooterId,
                    onClick = { viewModel.selectCandidate(candidate) }
                )
            }
        }
    }
}

@Composable
private fun CandidateRow(
    candidate: CandidateDto,
    selected: Boolean,
    onClick: () -> Unit
) {
    PilssCard(modifier = Modifier.clickable(onClick = onClick)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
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
                        candidate.status?.let { append(" · $it") }
                        if (selected) append(" · SELECTED")
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = candidate.overallAvgScore?.let { "%.1f".format(it) } ?: "—",
                    style = PilssTextStyles.MetricMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = "AVG",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun CandidateDetailCard(
    state: LiveSessionUiState,
    candidate: CandidateDto,
    onClose: () -> Unit
) {
    val latest = state.profile?.latestScoredSession
    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = candidate.displayName,
                    style = MaterialTheme.typography.titleLarge,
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
            }
            TextButton(onClick = onClose) { Text("CLOSE") }
        }

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        CandidateImage(
            url = state.latestImageUrl,
            loading = state.imageLoading,
            failed = state.imageError
        )

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        when {
            state.profileLoading -> PilssLoadingIndicator(label = "Loading scores…")
            state.profile != null -> {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(PilssSpacing.md)
                ) {
                    ScoreBlock(
                        label = "GROUPING",
                        value = latest?.groupingScore?.let { "$it / 25" } ?: "—",
                        modifier = Modifier.weight(1f)
                    )
                    ScoreBlock(
                        label = "APPLICATION",
                        value = latest?.applicationScore?.let { "$it / 25" } ?: "—",
                        modifier = Modifier.weight(1f)
                    )
                    ScoreBlock(
                        label = "OVERALL AVG",
                        value = state.profile.stats?.overallAvgScore
                            ?.let { "%.1f".format(it) } ?: "—",
                        modifier = Modifier.weight(1f)
                    )
                }
                val log = state.profile.sessionLog.take(3)
                if (log.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(PilssSpacing.md))
                    Text(
                        text = "RECENT SESSIONS",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    log.forEach { entry ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "${entry.sessionDate ?: "—"} · ${entry.status ?: "—"}",
                                style = PilssTextStyles.MetricSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text(
                                text = buildString {
                                    entry.groupingScore?.let { append("G $it · ") }
                                    entry.applicationScore?.let { append("A $it · ") }
                                    append(entry.totalScore?.toString() ?: "—")
                                },
                                style = PilssTextStyles.MetricSmall,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                }
            }
            state.profileError -> Text(
                text = "Scores are unavailable for this candidate.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error
            )
            else -> Text(
                text = "Select the candidate again to load scores.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ScoreBlock(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier = modifier) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = PilssTextStyles.MetricMedium,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

@Composable
private fun CandidateImage(url: String?, loading: Boolean, failed: Boolean) {
    if (url == null) {
        ImagePlaceholder(
            text = if (loading) "Loading latest image…" else if (failed) {
                "Latest image is unavailable."
            } else {
                "No target image captured for this unit yet."
            }
        )
        return
    }

    var bitmap by remember(url) { mutableStateOf<Bitmap?>(null) }
    var decodeFailed by remember(url) { mutableStateOf(false) }

    LaunchedEffect(url) {
        val decoded = withContext(Dispatchers.IO) {
            runCatching {
                val connection = URL(url).openConnection() as HttpURLConnection
                connection.connectTimeout = 10_000
                connection.readTimeout = 15_000
                connection.inputStream.use { BitmapFactory.decodeStream(it) }
            }.getOrNull()
        }
        bitmap = decoded
        decodeFailed = decoded == null
    }

    when {
        bitmap != null -> Image(
            bitmap = bitmap!!.asImageBitmap(),
            contentDescription = "Latest target image for the selected candidate",
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f),
            contentScale = ContentScale.Fit
        )
        decodeFailed -> ImagePlaceholder(text = "Latest image could not be loaded.")
        else -> Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(modifier = Modifier.size(28.dp))
        }
    }
}

@Composable
private fun ImagePlaceholder(text: String) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(160.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ShotsSection(
    state: LiveSessionUiState,
    canManageShots: Boolean,
    viewModel: LiveSessionViewModel
) {
    val selected = state.selectedCandidate
    val candidateShots = selected?.let { candidate ->
        state.sessionState.shots.filter { it.shooterId == candidate.shooterId }
    }
    val shots = if (!candidateShots.isNullOrEmpty()) {
        candidateShots
    } else {
        state.sessionState.shots
    }
    val scopedToCandidate = !candidateShots.isNullOrEmpty()

    PilssSectionHeader(
        text = if (scopedToCandidate) {
            "Shots · ${selected?.displayName} (${shots.size})"
        } else {
            "Shots (${shots.size})"
        }
    )
    if (canManageShots) {
        Text(
            text = "Switch a shot off to mark it as a false positive.",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    PilssCard {
        if (shots.isEmpty()) {
            Text(
                text = "No shots recorded yet.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)) {
                shots.takeLast(20).reversed().forEach { shot ->
                    ReviewShotRow(
                        shot = shot,
                        canManage = canManageShots,
                        updating = shot.id in state.updatingShotIds,
                        onValidityChange = { valid ->
                            viewModel.setShotValidity(shot.id, valid)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun ReviewShotRow(
    shot: ShotDto,
    canManage: Boolean,
    updating: Boolean,
    onValidityChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "#${shot.shotNumber} ${shot.zoneName ?: "zone ?"}",
                style = PilssTextStyles.MetricSmall,
                color = if (shot.isValid) {
                    MaterialTheme.colorScheme.onSurface
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                }
            )
            Text(
                text = buildString {
                    shot.score?.let { append("$it pts · ") }
                    shot.distanceToCenterMm?.let { append("%.1f mm · ".format(it)) }
                    append(if (shot.isValid) "INCLUDED" else "EXCLUDED")
                },
                style = MaterialTheme.typography.labelSmall,
                color = if (shot.isValid) {
                    MaterialTheme.colorScheme.onSurfaceVariant
                } else {
                    MaterialTheme.colorScheme.error
                }
            )
        }
        if (canManage) {
            Switch(
                checked = shot.isValid,
                onCheckedChange = onValidityChange,
                enabled = !updating
            )
        }
    }
}

@Composable
private fun ErrorCard(text: String, onDismiss: () -> Unit) {
    PilssCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = text,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.weight(1f)
            )
            TextButton(onClick = onDismiss) { Text("RETRY") }
        }
    }
}

private fun sessionSubtitle(session: SessionDto): String = buildString {
    append(session.status.uppercase())
    session.unitNumber?.let { append(" · unit $it") }
    session.targetCount?.let { append(" · $it targets") }
    session.sessionRange?.let { append(" · $it") }
}

@Composable
private fun InfoLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(PilssSpacing.sm)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = PilssTextStyles.MetricSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

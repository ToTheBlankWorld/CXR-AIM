package org.pilss.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.List
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.PhotoCamera
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.ui.components.RealtimeStatusBadge
import org.pilss.mobile.ui.components.TargetOrPlot
import org.pilss.mobile.ui.components.rememberPilssHaptics
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisCard
import org.pilss.mobile.ui.kit.TarisEmptyState
import org.pilss.mobile.ui.kit.TarisKeyRow
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisPulsingDot
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisSegmented
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.kit.tarisTextDisabled
import org.pilss.mobile.ui.kit.tarisToneColor
import org.pilss.mobile.ui.theme.TarisColors
import java.util.Locale
import kotlin.math.hypot

// ---------------------------------------------------------------------------
// Pure session math (RN parity, Stage 13D) — unit-tested.
// ---------------------------------------------------------------------------

private const val MAX_ZONE_FALLBACK = 5

internal fun zoneCeiling(geometry: TargetDefinitionDto?): Int {
    if (geometry == null) return MAX_ZONE_FALLBACK
    val values = geometry.polygonRegions.map { it.value } +
        geometry.scoringRegions.map { it.value }
    val max = values.maxOrNull() ?: MAX_ZONE_FALLBACK
    return if (max > 0) max else MAX_ZONE_FALLBACK
}

internal fun shotScore(shot: ShotDto): Double {
    shot.decimalScore?.takeIf { it.isFinite() }?.let { return it }
    shot.score?.let { return it.toDouble() }
    return 0.0
}

/** Largest distance between any two scored shots, in millimetres. */
internal fun groupingMm(shots: List<ShotDto>): Double? {
    val pts = shots.filter { it.isValid && it.xCalibrated != null && it.yCalibrated != null }
        .map { it.xCalibrated!! to it.yCalibrated!! }
    if (pts.size < 2) return null
    var max = 0.0
    for (i in pts.indices) {
        for (j in i + 1 until pts.size) {
            val d = hypot(pts[i].first - pts[j].first, pts[i].second - pts[j].second)
            if (d > max) max = d
        }
    }
    return max
}

internal fun fmtScore(n: Double): String =
    if (n % 1.0 == 0.0) n.toLong().toString() else String.format(Locale.US, "%.1f", n)

internal fun fmtMm(n: Double?): String =
    if (n == null) "\u2014" else String.format(Locale.US, "%.1f mm", n)

internal fun titleCase(raw: String?): String {
    if (raw.isNullOrBlank()) return "\u2014"
    return raw.replace(Regex("[_-]+"), " ")
        .replace(Regex("\\b\\w")) { it.value.uppercase() }
}

/**
 * Range/caliber are not part of the mobile shooter UI; older sessions
 * embed them in the free-text description, so strip those clauses.
 */
internal fun sessionSubtitle(session: SessionDto?): String {
    val raw = session?.description?.trim().orEmpty()
    if (raw.isEmpty()) return "Live session console"
    val cleaned = raw
        .replace(Regex("\\b(?:range|caliber|calibre)\\b\\s*[:=]?\\s*[^,;|]+", RegexOption.IGNORE_CASE), "")
        .replace(Regex("\\s{2,}"), " ")
        .trim()
        .trim { it == ' ' || it == ',' || it == ';' || it == '|' }
    return cleaned.ifEmpty { "Live session console" }
}

// ---------------------------------------------------------------------------
// Live tab
// ---------------------------------------------------------------------------

/**
 * LIVE tab (Stage 13D RN parity): session selection list, then the
 * live console (meta strip, stat tiles, target & baseline, camera
 * configuration, Before Fire / Trigger lane control, Confirmed /
 * Metrics details, resync footer). The Kotlin-only start-session
 * card is retained below the selection list (kit-styled) because
 * phone-started sessions have no RN equivalent. REST polling every
 * 5s while a session is open keeps shots/geometry aligned.
 */
@Composable
fun LiveSessionContent(
    viewModel: LiveSessionViewModel,
    canManageShots: Boolean = false,
    showTechnicalPanels: Boolean = false
) {
    val state by viewModel.uiState.collectAsState()
    val haptics = rememberPilssHaptics()
    val app = LocalContext.current.applicationContext as PilssApplication
    val user by app.container.authManager.user.collectAsState()

    val shotCount = state.sessionState.shots.size
    LaunchedEffect(shotCount) {
        if (shotCount > 0) haptics.tick()
    }
    LaunchedEffect(state.sessionState.sessionClosed) {
        if (state.sessionState.sessionClosed) haptics.confirm()
    }

    val openSessionId = state.sessionState.session?.id
    val sessionClosed = state.sessionState.sessionClosed
    LaunchedEffect(openSessionId, sessionClosed) {
        if (openSessionId == null || sessionClosed) return@LaunchedEffect
        viewModel.loadCameraPing()
        while (true) {
            delay(5000)
            viewModel.resync()
        }
    }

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
            val session = state.sessionState.session
            if (session != null) {
                LiveConsoleView(
                    state = state,
                    viewModel = viewModel,
                    username = user?.username
                )
            } else {
                LiveSelectionView(state = state, viewModel = viewModel)
                Spacer(modifier = Modifier.height(24.dp))
                StartSessionCard(state = state, viewModel = viewModel)
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Selection view
// ---------------------------------------------------------------------------

@Composable
private fun LiveSelectionView(state: LiveSessionUiState, viewModel: LiveSessionViewModel) {
    val scheme = MaterialTheme.colorScheme
    Text(
        text = "Select an ACTIVE session to open the live console.",
        style = TarisType.bodySm,
        color = scheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 12.dp)
    )
    when {
        state.loadingSessions -> TarisListItem(
            icon = Icons.Rounded.Schedule,
            tone = TarisTone.MUTED,
            title = "Loading active sessions\u2026"
        )
        state.sessionsError -> TarisListItem(
            icon = Icons.Rounded.WifiOff,
            tone = TarisTone.OFFLINE,
            title = "Unable to load sessions",
            subtitle = "Check the workstation and resync.",
            onClick = viewModel::loadActiveSessions
        )
        state.activeSessions.isEmpty() -> TarisEmptyState(
            icon = Icons.Rounded.GpsFixed,
            title = "NO ACTIVE SESSIONS",
            message = "Start a session on the TARIS workstation, then resync."
        )
        else -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            state.activeSessions.forEach { session ->
                TarisListItem(
                    icon = Icons.Rounded.GpsFixed,
                    tone = TarisTone.PRIMARY,
                    title = session.name,
                    subtitle = "${session.status.uppercase()} \u00b7 unit ${session.unitNumber ?: "\u2014"} \u00b7 ${session.targetCount ?: "?"} targets",
                    trailing = {
                        TarisKitChipButton(
                            text = "OPEN",
                            onClick = { viewModel.openSession(session.id) },
                            variant = TarisButtonVariant.SOFT
                        )
                    }
                )
            }
        }
    }
}

/** Retained Kotlin-only phone session start (kit-styled, Stage 13D). */
@Composable
private fun StartSessionCard(state: LiveSessionUiState, viewModel: LiveSessionViewModel) {
    val scheme = MaterialTheme.colorScheme
    val heading = if (state.activeSessions.isEmpty()) "NO SESSION RUNNING" else "START ANOTHER SESSION"
    TarisCard(paddingDp = 20f) {
        Text(
            text = heading,
            style = TarisType.label,
            color = scheme.onSurface
        )
        Text(
            text = "Select the unit on the firing point. The new session uses the previous session's settings unless noted.",
            style = TarisType.caption,
            color = scheme.onSurfaceVariant
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = "UNIT",
            style = TarisType.micro,
            color = scheme.onSurfaceVariant
        )
        when {
            state.unitsLoading && state.units.isEmpty() -> TarisListItem(
                icon = Icons.Rounded.Schedule,
                tone = TarisTone.MUTED,
                title = "Loading units\u2026"
            )
            state.units.isEmpty() -> Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "No units available from the workstation.",
                    style = TarisType.caption,
                    color = TarisColors.current.error,
                    modifier = Modifier.weight(1f)
                )
                TarisKitChipButton(
                    text = "RETRY",
                    onClick = viewModel::loadStartOptions,
                    variant = TarisButtonVariant.SOFT
                )
            }
            else -> {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    state.units.filterNot { it.isDisplayOnly }.forEach { unit ->
                        TarisKitChipButton(
                            text = unit.displayName ?: unit.unitNumber,
                            onClick = { viewModel.selectUnit(unit.unitNumber) },
                            variant = if (state.selectedUnit == unit.unitNumber) {
                                TarisButtonVariant.SOLID
                            } else {
                                TarisButtonVariant.SOFT
                            }
                        )
                    }
                }
                val readOnlyUnits = state.units.filter { it.isDisplayOnly }
                if (readOnlyUnits.isNotEmpty()) {
                    Text(
                        text = "Read-only reference: " +
                            readOnlyUnits.joinToString { it.displayName ?: it.unitNumber },
                        style = TarisType.caption,
                        color = scheme.onSurfaceVariant
                    )
                }
            }
        }
        PreviousSettingsRows(previous = state.previousSession)
        state.startSessionError?.let { message ->
            Text(
                text = message,
                style = TarisType.caption,
                color = TarisColors.current.error
            )
        }
        TarisKitButton(
            text = "START SESSION",
            onClick = viewModel::startSession,
            size = TarisButtonSize.MD,
            variant = TarisButtonVariant.SOLID,
            loading = state.startingSession,
            loadingText = "STARTING SESSION\u2026",
            enabled = state.selectedUnit != null && !state.startingSession,
            block = true
        )
    }
}

@Composable
private fun PreviousSettingsRows(previous: SessionDto?) {
    Text(
        text = "PREVIOUS SESSION SETTINGS",
        style = TarisType.micro,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    if (previous == null) {
        Text(
            text = "No previous session recorded. Default target and 20 targets will be used.",
            style = TarisType.caption,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        return
    }
    TarisKeyRow(label = "Source", value = previous.name, valueStyle = TarisType.bodySm)
    TarisKeyRow(label = "Target", value = previous.targetType ?: "\u2014", valueStyle = TarisType.bodySm)
    TarisKeyRow(label = "Range", value = previous.sessionRange ?: "\u2014", valueStyle = TarisType.bodySm)
    TarisKeyRow(label = "Drill", value = previous.drillType ?: "\u2014", valueStyle = TarisType.bodySm)
    TarisKeyRow(label = "Rounds / drill", value = previous.bulletsPerDrill?.toString() ?: "\u2014", valueStyle = TarisType.bodySm)
    TarisKeyRow(label = "Targets", value = previous.targetCount?.toString() ?: "\u2014", valueStyle = TarisType.bodySm)
    TarisKeyRow(
        label = "Caliber",
        value = previous.bulletCaliber?.let { String.format(Locale.US, "%.2f mm", it) } ?: "\u2014",
        valueStyle = TarisType.bodySm
    )
}

// ---------------------------------------------------------------------------
// Live console
// ---------------------------------------------------------------------------

@Composable
private fun LiveConsoleView(
    state: LiveSessionUiState,
    viewModel: LiveSessionViewModel,
    username: String?
) {
    val sessionState = state.sessionState
    val session = sessionState.session ?: return
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    // Rectified target photo (RN parity): upright workstation "Target"
    // view, cache-busted by shot count so new shots swap the photo.
    val appForImage = LocalContext.current.applicationContext as PilssApplication
    val workstationAddress = appForImage.container.pairingStore.loadPaired()?.let {
        org.pilss.mobile.core.network.WorkstationAddress(it.host, it.port)
    } ?: appForImage.container.configStore.load()
    val targetImageUrl = workstationAddress?.let { address ->
        "http://${address.host}:${address.port}/static/uploads/rectified_${session.id}.png?v=${sessionState.shots.size}"
    }

    val shots = sessionState.shots
    val statistics = sessionState.statistics
    val recordedShots = statistics?.totalShots ?: shots.size
    val validShots = shots.count { it.isValid }
    val missed = shots.count { !it.isValid }
    val totalScore = shots.sumOf { shotScore(it) }
    val grouping = groupingMm(shots)
    val bulletsPerDrill = session.bulletsPerDrill?.takeIf { it > 0 }
    val ceiling = zoneCeiling(sessionState.targetGeometry)
    val meanRadius = if (shots.isNotEmpty()) {
        shots.sumOf { it.distanceToCenterMm ?: 0.0 } / shots.size
    } else {
        null
    }
    val bestShot = if (shots.isNotEmpty()) shots.maxOf { shotScore(it) } else null
    val syncTime = sessionState.lastSyncEpochMs?.let { epoch ->
        java.text.SimpleDateFormat("h:mm:ss a", Locale.US).format(java.util.Date(epoch))
    }

    var detailsTab by rememberSaveable { mutableStateOf(0) }

    // Header: close, name/subtitle, status badge.
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp))
                .background(scheme.surfaceVariant)
                .clickable(role = Role.Button) { viewModel.closeSession() }
                .semantics { contentDescription = "Close session view" },
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Rounded.Close,
                contentDescription = null,
                tint = scheme.onSurface,
                modifier = Modifier.size(22.dp)
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = session.name,
                style = TarisType.h3,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = sessionSubtitle(session).uppercase(),
                style = TarisType.micro,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        TarisBadge(
            text = if (sessionState.sessionClosed) "closed" else session.status,
            tone = if (sessionState.sessionClosed) TarisTone.STALE else TarisTone.ONLINE
        )
    }

    // Meta strip.
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        MetaCell(label = "Unit", value = session.unitNumber ?: "\u2014", modifier = Modifier.weight(1f))
        MetaDivider()
        MetaCell(label = "Profile", value = titleCase(session.targetType), modifier = Modifier.weight(1f))
        MetaDivider()
        MetaCell(label = "Shooter", value = username ?: "\u2014", modifier = Modifier.weight(1f))
    }
    Spacer(modifier = Modifier.height(12.dp))

    // Stat tiles.
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        LiveStatTile(
            label = "Shots",
            value = if (bulletsPerDrill != null) {
                "$recordedShots/${maxOf(bulletsPerDrill, recordedShots)}"
            } else {
                recordedShots.toString()
            },
            toneColor = scheme.primary,
            modifier = Modifier.weight(1f)
        )
        LiveStatTile(
            label = "Missed",
            value = missed.toString(),
            toneColor = if (missed > 0) semantics.error else scheme.onSurface,
            modifier = Modifier.weight(1f)
        )
        LiveStatTile(
            label = "Grouping",
            value = grouping?.let { String.format(Locale.US, "%.0f", it) } ?: "\u2014",
            unit = if (grouping != null) "mm" else null,
            toneColor = semantics.warning,
            modifier = Modifier.weight(1f)
        )
        LiveStatTile(
            label = "Score",
            value = fmtScore(totalScore),
            toneColor = semantics.success,
            modifier = Modifier.weight(1f)
        )
    }

    // Target & baseline.
    SectionWithBadge(
        title = "Target & baseline",
        badgeText = if (sessionState.baselineFilePath != null) "baseline set" else "no baseline",
        badgeTone = if (sessionState.baselineFilePath != null) TarisTone.ONLINE else TarisTone.STALE
    )
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
    ) {
        Box(modifier = Modifier.padding(16.dp).padding(bottom = 8.dp)) {
            TargetVisual(geometry = sessionState.targetGeometry, shots = shots, imageUrl = targetImageUrl)
        }
        if (sessionState.baselineFilePath == null) {
            Text(
                text = "No round baseline yet. Capture one with Before Fire before the first shot.",
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                modifier = Modifier
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 16.dp)
            )
        }
    }

    // Camera configuration (no live feed on mobile, RN parity).
    TarisSection(title = "Camera configuration")
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp))
                    .background(scheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.PhotoCamera,
                    contentDescription = null,
                    tint = when (state.cameraOnline) {
                        true -> semantics.success
                        false -> tarisTextDisabled()
                        null -> tarisTextDisabled()
                    },
                    modifier = Modifier.size(22.dp)
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(text = "Lane camera", style = TarisType.bodySmSemi, color = scheme.onSurface)
                Text(
                    text = when (state.cameraOnline) {
                        null -> "Status unavailable"
                        true -> "Online" + (state.cameraDims?.let { " \u00b7 $it" } ?: "")
                        false -> "Offline on the workstation"
                    },
                    style = TarisType.caption,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1
                )
            }
            TarisBadge(
                text = when (state.cameraOnline) {
                    null -> "unknown"
                    true -> "online"
                    false -> "offline"
                },
                tone = when (state.cameraOnline) {
                    null -> TarisTone.MUTED
                    true -> TarisTone.ONLINE
                    false -> TarisTone.OFFLINE
                }
            )
        }
        HorizontalDivider(
            color = scheme.outlineVariant,
            modifier = Modifier.padding(vertical = 8.dp)
        )
        TarisKeyRow(label = "Live preview", value = "Removed from mobile", valueStyle = TarisType.bodySm)
        TarisKeyRow(label = "Capture mode", value = "Before Fire / Trigger", valueStyle = TarisType.bodySm)
        TarisKeyRow(
            label = "Calibration",
            value = if (sessionState.baselineFilePath != null) "Baseline ready" else "Awaiting baseline",
            valueStyle = TarisType.bodySm
        )
        TarisKeyRow(
            label = "Realtime sync",
            value = syncTime?.let { "REST $it" } ?: "pending"
        )
    }

    // Lane control.
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 24.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = "LANE CONTROL",
            style = TarisType.overline,
            color = scheme.onSurfaceVariant
        )
        RealtimeStatusBadge(sessionState.connectionState)
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        LaneActionCard(
            title = "Before Fire",
            subtitle = "Capture and calibrate the round baseline",
            icon = Icons.Rounded.PhotoCamera,
            primary = false,
            busy = state.captureAction is CaptureActionState.Busy &&
                (state.captureAction as CaptureActionState.Busy).action == CaptureAction.BEFORE,
            anyBusy = state.captureAction is CaptureActionState.Busy,
            onClick = { viewModel.runCaptureAction(CaptureAction.BEFORE) },
            modifier = Modifier.weight(1f)
        )
        LaneActionCard(
            title = "Trigger Fired",
            subtitle = "Capture a shot and run scoring",
            icon = Icons.Rounded.GpsFixed,
            primary = true,
            busy = state.captureAction is CaptureActionState.Busy &&
                (state.captureAction as CaptureActionState.Busy).action == CaptureAction.TRIGGER,
            anyBusy = state.captureAction is CaptureActionState.Busy,
            onClick = { viewModel.runCaptureAction(CaptureAction.TRIGGER) },
            modifier = Modifier.weight(1f)
        )
    }
    when (val action = state.captureAction) {
        is CaptureActionState.Ok -> FeedbackRow(
            icon = Icons.Rounded.Verified,
            tint = semantics.success,
            text = action.message,
            textColor = semantics.success
        )
        is CaptureActionState.Error -> FeedbackRow(
            icon = Icons.Rounded.ErrorOutline,
            tint = semantics.error,
            text = action.message,
            textColor = semantics.error
        )
        else -> Unit
    }

    // Session details.
    TarisSection(title = "Session details")
    TarisSegmented(
        options = listOf("Confirmed", "Metrics"),
        selectedIndex = detailsTab,
        onSelect = { detailsTab = it }
    )
    Spacer(modifier = Modifier.height(12.dp))
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, androidx.compose.foundation.shape.RoundedCornerShape(24.dp))
            .padding(16.dp)
    ) {
        if (detailsTab == 0) {
            ConfirmedTable(shots = shots, latestShotId = shots.lastOrNull()?.id)
        } else {
            MetricsPanel(
                shots = shots,
                statistics = sessionState.statistics,
                validShots = validShots,
                missed = missed,
                grouping = grouping,
                meanRadius = meanRadius,
                bestShot = bestShot,
                ceiling = ceiling,
                scoredTotal = totalScore,
                allocatedTotal = shots.size * ceiling
            )
        }
    }

    // Footer controls.
    Spacer(modifier = Modifier.height(20.dp))
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TarisKitButton(
            text = "RESYNC",
            onClick = {
                viewModel.resync()
                viewModel.loadCameraPing()
            },
            variant = TarisButtonVariant.OUTLINE,
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.Sync,
            modifier = Modifier.weight(1f),
            block = false
        )
        TarisKitButton(
            text = "CLOSE VIEW",
            onClick = viewModel::closeSession,
            variant = TarisButtonVariant.GHOST,
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.Close,
            modifier = Modifier.weight(1f),
            block = false
        )
    }

    if (sessionState.sessionClosed) {
        Spacer(modifier = Modifier.height(12.dp))
        TarisListItem(
            icon = Icons.Rounded.Flag,
            tone = TarisTone.STALE,
            title = "SESSION COMPLETE",
            subtitle = "Realtime updates stopped. Final state: ${shots.size} shots recorded.",
            trailing = { TarisBadge(text = "closed", tone = TarisTone.STALE) }
        )
    }
    Spacer(modifier = Modifier.height(16.dp))
}

@Composable
private fun MetaCell(label: String, value: String, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            text = label.uppercase(),
            style = TarisType.micro,
            color = scheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = TarisType.bodySmSemi,
            color = scheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun MetaDivider() {
    Box(
        modifier = Modifier
            .padding(horizontal = 12.dp)
            .width(1.dp)
            .height(32.dp)
            .background(MaterialTheme.colorScheme.outlineVariant)
    )
}

@Composable
private fun LiveStatTile(
    label: String,
    value: String,
    toneColor: Color,
    modifier: Modifier = Modifier,
    unit: String? = null
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp))
            .background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, androidx.compose.foundation.shape.RoundedCornerShape(16.dp))
            .padding(horizontal = 12.dp, vertical = 12.dp)
    ) {
        Text(
            text = label.uppercase(),
            style = TarisType.micro,
            color = scheme.onSurfaceVariant,
            maxLines = 1
        )
        Row(
            verticalAlignment = Alignment.Bottom,
            modifier = Modifier.padding(top = 4.dp)
        ) {
            Text(text = value, style = TarisType.metricMd, color = toneColor, maxLines = 1)
            if (unit != null) {
                Text(
                    text = unit,
                    style = TarisType.micro,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier
                        .padding(start = 4.dp, bottom = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun SectionWithBadge(title: String, badgeText: String, badgeTone: TarisTone) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 24.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = title.uppercase(),
            style = TarisType.overline,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        TarisBadge(text = badgeText, tone = badgeTone)
    }
}

@Composable
private fun TargetVisual(geometry: TargetDefinitionDto?, shots: List<ShotDto>, imageUrl: String?) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp))
    ) {
        TargetOrPlot(
            geometry = geometry,
            shots = shots,
            modifier = Modifier.fillMaxWidth(),
            maxHeightDp = 420f,
            imageUrl = imageUrl
        )
    }
}

@Composable
private fun LaneActionCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    primary: Boolean,
    busy: Boolean,
    anyBusy: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(24.dp)
    Column(
        modifier = modifier
            .clip(shape)
            .background(if (primary) scheme.primary else scheme.surface)
            .then(
                if (primary) Modifier else Modifier.border(1.dp, scheme.outlineVariant, shape)
            )
            .clickable(role = Role.Button, enabled = !anyBusy, onClick = onClick)
            .semantics { contentDescription = title }
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp))
                .background(if (primary) Color.White.copy(alpha = 0.16f) else scheme.surfaceVariant),
            contentAlignment = Alignment.Center
        ) {
            if (busy) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.dp,
                    color = if (primary) scheme.onPrimary else scheme.primary
                )
            } else {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (primary) scheme.onPrimary else scheme.primary,
                    modifier = Modifier.size(20.dp)
                )
            }
        }
        Text(
            text = title,
            style = TarisType.label,
            color = if (primary) scheme.onPrimary else scheme.onSurface
        )
        Text(
            text = subtitle,
            style = TarisType.caption,
            color = if (primary) Color.White.copy(alpha = 0.78f) else tarisTextDisabled()
        )
    }
}

@Composable
private fun FeedbackRow(icon: ImageVector, tint: Color, text: String, textColor: Color) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp, start = 4.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(imageVector = icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
        Text(text = text, style = TarisType.caption, color = textColor, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun TableHead(text: String, modifier: Modifier = Modifier, rightAligned: Boolean = false) {
    Text(
        text = text.uppercase(),
        style = TarisType.micro,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = if (rightAligned) TextAlign.End else TextAlign.Start,
        modifier = modifier,
        maxLines = 1
    )
}

@Composable
private fun ConfirmedTable(shots: List<ShotDto>, latestShotId: String?) {
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    if (shots.isEmpty()) {
        TarisEmptyState(
            icon = Icons.AutoMirrored.Rounded.List,
            title = "NO CONFIRMED SHOTS",
            message = "Fire a round and the scored shots appear here."
        )
        return
    }
    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            TableHead("#", Modifier.width(28.dp))
            TableHead("Zone", Modifier.weight(1f))
            TableHead("Score", Modifier.width(46.dp), rightAligned = true)
            TableHead("Dist", Modifier.width(62.dp), rightAligned = true)
            TableHead("State", Modifier.width(74.dp), rightAligned = true)
        }
        HorizontalDivider(color = scheme.outlineVariant)
        shots.reversed().forEach { shot ->
            val isLatest = shot.id == latestShotId
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        if (isLatest) {
                            scheme.primary.copy(alpha = if (scheme.background.luminance() <= 0.5f) 0.06f else 0.04f)
                        } else {
                            Color.Transparent
                        }
                    )
                    .padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = shot.shotNumber.toString(),
                    style = TarisType.metricSm,
                    color = scheme.onSurface,
                    modifier = Modifier.width(28.dp)
                )
                Text(
                    text = titleCase(shot.zoneName),
                    style = TarisType.bodySm,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = shot.score?.toString() ?: "\u2014",
                    style = TarisType.metricSm,
                    color = scheme.onSurface,
                    textAlign = TextAlign.End,
                    modifier = Modifier.width(46.dp)
                )
                Text(
                    text = shot.distanceToCenterMm?.let { String.format(Locale.US, "%.1f mm", it) } ?: "\u2014",
                    style = TarisType.metricSm,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.End,
                    modifier = Modifier.width(62.dp)
                )
                Box(
                    modifier = Modifier.width(74.dp),
                    contentAlignment = Alignment.CenterEnd
                ) {
                    TarisBadge(
                        text = if (shot.isValid) "valid" else "void",
                        tone = if (shot.isValid) TarisTone.ONLINE else TarisTone.OFFLINE
                    )
                }
            }
            HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.6f))
        }
    }
}

@Composable
private fun MetricsPanel(
    shots: List<ShotDto>,
    statistics: org.pilss.mobile.data.dto.StatisticsDto?,
    validShots: Int,
    missed: Int,
    grouping: Double?,
    meanRadius: Double?,
    bestShot: Double?,
    ceiling: Int,
    allocatedTotal: Int,
    scoredTotal: Double
) {
    val scheme = MaterialTheme.colorScheme
    val semantics = TarisColors.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            text = "STATISTICAL METRICS",
            style = TarisType.overline,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 4.dp)
        )
        TarisKeyRow(label = "Shots recorded", value = shots.size.toString())
        TarisKeyRow(
            label = "Workstation total",
            value = statistics?.totalShots?.toString() ?: "\u2014"
        )
        TarisKeyRow(label = "Valid / missed", value = "$validShots / $missed")
        TarisKeyRow(label = "Total score", value = fmtScore(scoredTotal))
        TarisKeyRow(label = "Best shot", value = bestShot?.let { fmtScore(it) } ?: "\u2014")
        TarisKeyRow(label = "Grouping", value = fmtMm(grouping))
        TarisKeyRow(label = "Mean radius", value = fmtMm(meanRadius))
        TarisKeyRow(
            label = "Session",
            value = titleCase(statistics?.sessionStatus ?: "\u2014"),
            valueStyle = TarisType.bodySm
        )
        TarisKeyRow(
            label = "Camera",
            value = titleCase(statistics?.cameraStatus ?: "\u2014"),
            valueStyle = TarisType.bodySm
        )

        HorizontalDivider(
            color = scheme.outlineVariant,
            modifier = Modifier.padding(vertical = 12.dp)
        )
        Text(
            text = "ALLOCATED POINTS",
            style = TarisType.overline,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 4.dp)
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            TableHead("Shot", Modifier.width(44.dp))
            TableHead("Zone", Modifier.weight(1f))
            TableHead("Alloc", Modifier.width(52.dp), rightAligned = true)
            TableHead("Scored", Modifier.width(58.dp), rightAligned = true)
        }
        if (shots.isEmpty()) {
            Text(
                text = "No allocation until the first shot is scored.",
                style = TarisType.caption,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 8.dp)
            )
        } else {
            shots.forEach { shot ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = shot.shotNumber.toString(),
                        style = TarisType.metricSm,
                        color = scheme.onSurface,
                        modifier = Modifier.width(44.dp)
                    )
                    Text(
                        text = titleCase(shot.zoneName),
                        style = TarisType.bodySm,
                        color = scheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        text = ceiling.toString(),
                        style = TarisType.metricSm,
                        color = scheme.onSurfaceVariant,
                        textAlign = TextAlign.End,
                        modifier = Modifier.width(52.dp)
                    )
                    Text(
                        text = fmtScore(shotScore(shot)),
                        style = TarisType.metricSm,
                        color = scheme.onSurface,
                        textAlign = TextAlign.End,
                        modifier = Modifier.width(58.dp)
                    )
                }
                HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.6f))
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Total",
                style = TarisType.label,
                color = scheme.onSurface,
                modifier = Modifier.weight(1f)
            )
            Text(
                text = allocatedTotal.toString(),
                style = TarisType.metricSm,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.End,
                modifier = Modifier.width(52.dp)
            )
            Text(
                text = fmtScore(scoredTotal),
                style = TarisType.metricSm,
                color = semantics.success,
                textAlign = TextAlign.End,
                modifier = Modifier.width(58.dp)
            )
        }
    }
}

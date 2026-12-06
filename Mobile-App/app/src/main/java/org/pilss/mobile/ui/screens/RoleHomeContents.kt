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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.Construction
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisSection
import org.pilss.mobile.ui.kit.TarisStatTile
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType

/**
 * Role homes (Stage 13D RN parity): Instructor, Technician,
 * Developer and Generic/Restricted — hero + Session overview +
 * role actions, scroll padding 20 / bottom 32 / max 600.
 */

@Composable
private fun HomeScroll(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) { content() }
}

/** INSTRUCTOR home: shared-sessions hero, session overview, history. */
@Composable
fun InstructorHomeContent(
    state: ShooterHomeUiState,
    onOpenLive: () -> Unit,
    onOpenHistory: () -> Unit,
    onRefresh: () -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    HomeScroll {
        HomeHero(
            roleLine = "Instructor access",
            statusLabel = "shared sessions",
            statusOnline = false
        )
        TarisSection(title = "Session")
        SessionOverviewItem(
            loading = state.loadingSessions,
            error = state.sessionsError,
            session = state.activeSessions.firstOrNull(),
            onRetry = onRefresh
        )
        Spacer(modifier = Modifier.height(12.dp))
        TarisKitButton(
            text = "OPEN LIVE SESSION",
            onClick = onOpenLive,
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.GpsFixed,
            block = true
        )
        TarisSection(title = "Sessions & statistics")
        TarisKitButton(
            text = "SESSION HISTORY & STATISTICS",
            onClick = onOpenHistory,
            size = TarisButtonSize.MD,
            variant = TarisButtonVariant.OUTLINE,
            icon = Icons.Rounded.History,
            block = true
        )
        Text(
            text = "Note: the workstation does not model session ownership \u2014 session data is shared across authenticated roles.",
            style = TarisType.caption,
            color = scheme.onSurfaceVariant,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 12.dp)
        )
    }
}

/** TECHNICIAN home: LAN hero, session overview, monitoring entry. */
@Composable
fun TechnicianHomeContent(
    state: ShooterHomeUiState,
    onOpenLive: () -> Unit,
    onOpenTools: () -> Unit,
    onRefresh: () -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    HomeScroll {
        HomeHero(
            roleLine = "Technician access",
            statusLabel = if (state.workstation != null) "LAN online" else "offline",
            statusOnline = state.workstation != null
        )
        TarisSection(title = "Session")
        SessionOverviewItem(
            loading = state.loadingSessions,
            error = state.sessionsError,
            session = state.activeSessions.firstOrNull(),
            onRetry = onRefresh
        )
        Spacer(modifier = Modifier.height(12.dp))
        TarisKitButton(
            text = "OPEN LIVE SESSION",
            onClick = onOpenLive,
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.GpsFixed,
            block = true
        )
        TarisSection(title = "Monitoring")
        TarisListItem(
            icon = Icons.Rounded.Construction,
            tone = TarisTone.PRIMARY,
            title = "Diagnostics tools",
            subtitle = "Workstation health, camera ping and AI-verifier status",
            trailing = {
                TarisKitChipButton(
                    text = "TOOLS",
                    onClick = onOpenTools,
                    variant = TarisButtonVariant.SOFT
                )
            }
        )
        Text(
            text = "Monitoring only \u2014 the workstation owns all camera and CV processing.",
            style = TarisType.caption,
            color = scheme.onSurfaceVariant,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 12.dp)
        )
    }
}

/** Device registry summary for the developer home. */
data class DeviceSummary(val activeCount: Int?, val total: Int)

/** DEVELOPER home: LAN hero, session overview, registry stat tiles
 *  and list entries for devices + audit. */
@Composable
fun DeveloperHomeContent(
    state: ShooterHomeUiState,
    deviceSummary: DeviceSummary?,
    deviceSummaryLoading: Boolean,
    deviceSummaryError: String?,
    onRetryDeviceSummary: () -> Unit,
    onRefreshSessions: () -> Unit,
    onOpenLive: () -> Unit,
    onOpenDevices: () -> Unit,
    onOpenAudit: () -> Unit
) {
    val active = deviceSummary?.activeCount ?: 0
    val total = deviceSummary?.total ?: 0
    HomeScroll {
        HomeHero(
            roleLine = "Developer access",
            statusLabel = if (state.workstation != null) "LAN online" else "offline",
            statusOnline = state.workstation != null
        )
        TarisSection(title = "Session")
        SessionOverviewItem(
            loading = state.loadingSessions,
            error = state.sessionsError,
            session = state.activeSessions.firstOrNull(),
            onRetry = onRefreshSessions
        )
        Spacer(modifier = Modifier.height(12.dp))
        TarisKitButton(
            text = "OPEN LIVE SESSION",
            onClick = onOpenLive,
            size = TarisButtonSize.MD,
            icon = Icons.Rounded.GpsFixed,
            block = true
        )
        TarisSection(title = "Registry")
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            TarisStatTile(
                icon = Icons.Rounded.VerifiedUser,
                value = active.toString(),
                label = "Active",
                tone = if (active > 0) TarisTone.ONLINE else TarisTone.STALE,
                modifier = Modifier.weight(1f)
            )
            TarisStatTile(
                icon = Icons.Rounded.Devices,
                value = total.toString(),
                label = "Total devices",
                tone = TarisTone.PRIMARY,
                modifier = Modifier.weight(1f)
            )
        }
        Spacer(modifier = Modifier.height(12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when {
                deviceSummaryLoading -> TarisListItem(
                    icon = Icons.Rounded.Schedule,
                    tone = TarisTone.MUTED,
                    title = "Loading device registry\u2026"
                )
                deviceSummaryError != null -> TarisListItem(
                    icon = Icons.Rounded.Storage,
                    tone = TarisTone.OFFLINE,
                    title = "Registry unavailable",
                    subtitle = "Unable to load the mobile device registry right now.",
                    trailing = {
                        TarisKitChipButton(
                            text = "RETRY",
                            onClick = onRetryDeviceSummary,
                            variant = TarisButtonVariant.SOFT
                        )
                    }
                )
                else -> TarisListItem(
                    icon = Icons.Rounded.Devices,
                    tone = TarisTone.PRIMARY,
                    title = "Manage mobile devices",
                    subtitle = "$active active \u00b7 $total total",
                    trailing = {
                        TarisKitChipButton(
                            text = "OPEN",
                            onClick = onOpenDevices,
                            variant = TarisButtonVariant.SOFT
                        )
                    }
                )
            }
            TarisListItem(
                icon = Icons.AutoMirrored.Rounded.FactCheck,
                tone = TarisTone.PRIMARY,
                title = "Audit log",
                subtitle = "Workstation security & operation events",
                trailing = {
                    TarisKitChipButton(
                        text = "VIEW",
                        onClick = onOpenAudit,
                        variant = TarisButtonVariant.SOFT
                    )
                }
            )
        }
    }
}

/** GENERIC / RESTRICTED home: restricted hero, workstation item,
 *  quick actions, dim footer line. */
@Composable
fun GenericHomeContent(
    state: ShooterHomeUiState,
    onOpenLive: () -> Unit,
    onOpenProfile: () -> Unit
) {
    val scheme = MaterialTheme.colorScheme
    val badgeText = when (state.role?.raw) {
        "developer" -> "Developer access"
        "technician" -> "Technician access"
        "instructor" -> "Instructor access"
        "shooter" -> "Shooter access"
        else -> "Restricted"
    }
    HomeScroll {
        HomeHero(
            roleLine = badgeText,
            statusLabel = "restricted",
            statusOnline = false
        )
        TarisSection(title = "Workstation")
        TarisListItem(
            icon = Icons.Rounded.Lan,
            tone = if (state.workstation != null) TarisTone.ONLINE else TarisTone.OFFLINE,
            title = state.workstation ?: "Not paired",
            subtitle = "Single active workstation \u2014 paired endpoints take precedence",
            trailing = {
                TarisBadge(
                    text = if (state.workstation != null) "online" else "offline",
                    tone = if (state.workstation != null) TarisTone.ONLINE else TarisTone.OFFLINE
                )
            }
        )
        TarisSection(title = "Quick actions")
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TarisKitButton(
                text = "OPEN LIVE SESSION",
                onClick = onOpenLive,
                size = TarisButtonSize.MD,
                icon = Icons.Rounded.GpsFixed,
                block = true
            )
            TarisKitButton(
                text = "VIEW PROFILE",
                onClick = onOpenProfile,
                size = TarisButtonSize.MD,
                variant = TarisButtonVariant.OUTLINE,
                icon = Icons.Rounded.Person,
                block = true
            )
        }
        Text(
            text = "TARGET ALIGNMENT, REGISTRATION & IMPACT SCORING",
            style = TarisType.micro.copy(letterSpacing = 1.6f.sp),
            color = if (scheme.background.luminanceCompat()) {
                org.pilss.mobile.ui.theme.LightTextDisabled
            } else {
                org.pilss.mobile.ui.theme.DarkTextDisabled
            },
            textAlign = TextAlign.Center,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 32.dp)
        )
    }
}

private fun androidx.compose.ui.graphics.Color.luminanceCompat(): Boolean =
    luminance() > 0.5f


package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssLoadingIndicator
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssSecondaryButton
import org.pilss.mobile.ui.components.PilssSectionHeader
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusRow
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTextStyles

/**
 * Shared role-home building blocks (Stage 9). All data comes from the
 * shared SessionRepository/data sources; role checks are navigation only.
 */

/** Section: session overview (active session card or honest idle state). */
@Composable
fun SessionOverviewSection(
    loading: Boolean,
    error: Boolean,
    sessions: List<org.pilss.mobile.data.dto.SessionDto>,
    onRetry: () -> Unit,
    onOpenLive: () -> Unit
) {
    PilssSectionHeader(text = "Session overview")
    when {
        loading -> PilssLoadingIndicator(label = "Checking for active sessions…")
        error -> PilssCard {
            PilssStatusRow(label = "WORKSTATION", status = PilssStatus.OFFLINE)
            Text(
                text = "Could not load sessions from the workstation.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            PilssSecondaryButton(text = "RETRY", onClick = onRetry, modifier = Modifier.fillMaxWidth())
        }
        sessions.isEmpty() -> PilssCard {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
            ) {
                Text(
                    text = "NO ACTIVE SESSION",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "Waiting for the workstation to start a session.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        else -> {
            val session = sessions.first()
            PilssCard {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(PilssSpacing.xs)
                ) {
                    Text(
                        text = "ACTIVE SESSION",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = session.name,
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = "Unit ${session.unitNumber ?: "—"} · ${session.status.uppercase()}",
                        style = PilssTextStyles.MetricSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Spacer(modifier = Modifier.height(PilssSpacing.sm))
            PilssPrimaryButtonWide(text = "MONITOR LIVE", onClick = onOpenLive)
        }
    }
}

/** INSTRUCTOR home content: identity, session overview, history entry. */
@Composable
fun InstructorHomeContent(
    state: ShooterHomeUiState,
    onOpenLive: () -> Unit,
    onOpenHistory: () -> Unit,
    onRefresh: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        SessionOverviewSection(
            loading = state.loadingSessions,
            error = state.sessionsError,
            sessions = state.activeSessions,
            onRetry = onRefresh,
            onOpenLive = onOpenLive
        )

        PilssSectionHeader(text = "Sessions & statistics")
        PilssSecondaryButton(
            text = "SESSION HISTORY & STATISTICS",
            onClick = onOpenHistory,
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(PilssSpacing.md))
        Text(
            text = "Note: the workstation does not model session ownership — " +
                "session data is shared across authenticated roles.",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

/**
 * Device registry summary for the developer home. [activeCount] is null when
 * it cannot be safely derived (e.g. the registry page was truncated) — the
 * UI renders "—" instead of a fabricated count.
 */
data class DeviceSummary(val activeCount: Int?, val total: Int)

/** DEVELOPER home content: identity, device registry summary, audit entry. */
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
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
    ) {
        SessionOverviewSection(
            loading = state.loadingSessions,
            error = state.sessionsError,
            sessions = state.activeSessions,
            onRetry = onRefreshSessions,
            onOpenLive = onOpenLive
        )

        PilssSectionHeader(text = "Mobile devices")
        PilssCard {
            when {
                deviceSummaryLoading -> PilssLoadingIndicator(label = "Loading device registry…")
                deviceSummaryError != null -> {
                    Text(
                        text = deviceSummaryError,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                    PilssSecondaryButton(
                        text = "RETRY",
                        onClick = onRetryDeviceSummary,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                deviceSummary == null -> Text(
                    text = "Registry summary unavailable.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                deviceSummary.total == 0 -> Text(
                    text = "No mobile devices registered.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                else -> {
                    PilssStatusRow(
                        label = "ACTIVE DEVICES",
                        status = if ((deviceSummary.activeCount ?: 0) > 0) {
                            PilssStatus.ONLINE
                        } else {
                            PilssStatus.PENDING
                        }
                    )
                    Spacer(modifier = Modifier.height(PilssSpacing.xs))
                    Text(
                        text = "${deviceSummary.activeCount ?: "—"} active · ${deviceSummary.total} total",
                        style = PilssTextStyles.MetricSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
        PilssSecondaryButton(
            text = "MANAGE DEVICES",
            onClick = onOpenDevices,
            modifier = Modifier.fillMaxWidth()
        )

        PilssSectionHeader(text = "Audit")
        PilssSecondaryButton(
            text = "VIEW AUDIT LOG",
            onClick = onOpenAudit,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

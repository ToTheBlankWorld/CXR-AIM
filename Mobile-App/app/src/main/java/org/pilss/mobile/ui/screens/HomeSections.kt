package org.pilss.mobile.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.ui.kit.TarisAvatar
import org.pilss.mobile.ui.kit.TarisBadge
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisKitChipButton
import org.pilss.mobile.ui.kit.TarisListItem
import org.pilss.mobile.ui.kit.TarisTone
import org.pilss.mobile.ui.kit.TarisType

/**
 * Shared Home building blocks (Stage 13D RN parity): the gradient
 * [HomeHero] brand card and the [SessionOverviewItem] list-item
 * states used by every role home.
 */

/** RN HomeHero: diagonal brand gradient, GREYHOUNDS wordmark, TG
 *  avatar, role line + status pill. */
@Composable
fun HomeHero(
    roleLine: String,
    statusLabel: String,
    statusOnline: Boolean,
    modifier: Modifier = Modifier
) {
    val scheme = MaterialTheme.colorScheme
    val dark = scheme.background.luminance() <= 0.5f
    val gradient = Brush.linearGradient(
        colors = if (dark) {
            listOf(Color(0xFF2A2621), Color(0xFF221F1B), Color(0xFF191816))
        } else {
            listOf(Color(0xFF003366), Color(0xFF004080), Color(0xFF002244))
        },
        start = androidx.compose.ui.geometry.Offset(0f, 0f),
        end = androidx.compose.ui.geometry.Offset(800f, 800f)
    )
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(24.dp))
            .background(gradient)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(24.dp))
    ) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = "GREYHOUNDS",
                        style = TarisType.h2,
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "Target Alignment \u00b7 Registration \u00b7 Impact Scoring",
                        style = TarisType.caption,
                        color = Color.White.copy(alpha = 0.7f),
                        maxLines = 2
                    )
                }
                TarisAvatar(text = "TG", sizeDp = 46f)
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = roleLine,
                    style = TarisType.label,
                    color = Color.White.copy(alpha = 0.9f),
                    maxLines = 1,
                    modifier = Modifier.weight(1f)
                )
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = if (statusOnline) 0.18f else 0.10f))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .background(
                                if (statusOnline) Color(0xFFA7D9A0) else Color(0xFFE8D27A),
                                CircleShape
                            )
                    )
                    Text(
                        text = statusLabel.uppercase(),
                        style = TarisType.micro,
                        color = Color.White,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

/** RN SessionOverview states as list items (no section header —
 *  callers place the "Session" section above). */
@Composable
fun SessionOverviewItem(
    loading: Boolean,
    error: Boolean,
    session: SessionDto?,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    when {
        loading -> TarisListItem(
            icon = Icons.Rounded.Schedule,
            tone = TarisTone.MUTED,
            title = "Checking for active sessions\u2026",
            subtitle = "Loaded via authenticated REST",
            modifier = modifier
        )
        error -> TarisListItem(
            icon = Icons.Rounded.WifiOff,
            tone = TarisTone.OFFLINE,
            title = "Workstation offline",
            subtitle = "Could not load sessions from the workstation.",
            modifier = modifier,
            trailing = {
                TarisKitChipButton(
                    text = "RETRY",
                    onClick = onRetry,
                    variant = TarisButtonVariant.SOFT
                )
            }
        )
        session != null -> TarisListItem(
            icon = Icons.Rounded.GpsFixed,
            tone = TarisTone.ONLINE,
            title = session.name,
            subtitle = "Unit ${session.unitNumber ?: "\u2014"} \u00b7 ${session.status.uppercase()}",
            modifier = modifier,
            trailing = { TarisBadge(text = "active", tone = TarisTone.ONLINE) }
        )
        else -> TarisListItem(
            icon = Icons.Rounded.History,
            tone = TarisTone.MUTED,
            title = "No active session",
            subtitle = "Waiting for the workstation to start a session.",
            modifier = modifier
        )
    }
}

package org.pilss.mobile.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import org.pilss.mobile.ui.components.PilssCard
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.components.PilssStatusIndicator
import org.pilss.mobile.ui.theme.PilssTheme

/**
 * DEVICE ACCESS REVOKED (Stage 13C RN parity layout; Stage 5 logic
 * unchanged). Scrollable centered column (max 480dp); the design
 * card holds the title, ACCESS offline indicator, both bodyMedium
 * paragraphs in textPrimary, and the RETURN TO CONNECT action
 * INSIDE the card with a busy spinner while the fresh-identity
 * unpair runs. The auth token is already cleared; pairing is kept
 * until the user explicitly returns to the connect flow.
 */
@Composable
fun RevokedScreen(onReturnToConnect: () -> Unit) {
    var busy by remember { mutableStateOf(false) }
    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .navigationBarsPadding(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = 480.dp)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                PilssCard {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "DEVICE ACCESS REVOKED",
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        PilssStatusIndicator(label = "ACCESS", status = PilssStatus.OFFLINE)
                        Spacer(modifier = Modifier.height(12.dp))
                        Text(
                            text = "This device has been revoked by the TARIS " +
                                "workstation. Its sessions were terminated and " +
                                "it cannot be used until it is paired again.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = "Returning to the connect flow will start a " +
                                "new pairing with a fresh device identity. " +
                                "Ask the workstation operator to generate a " +
                                "new QR code.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(modifier = Modifier.height(16.dp))
                        PilssPrimaryButtonWide(
                            text = "RETURN TO CONNECT",
                            onClick = {
                                busy = true
                                onReturnToConnect()
                            },
                            loading = busy
                        )
                    }
                }
            }
        }
    }
}

@Preview(name = "Revoked", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun RevokedScreenPreview() {
    PilssTheme(darkTheme = true) {
        RevokedScreen(onReturnToConnect = {})
    }
}

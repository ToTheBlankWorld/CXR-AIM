package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.tooling.preview.Preview
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.R
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.components.PilssPrimaryButtonWide
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTheme
import org.pilss.mobile.ui.theme.shouldUseDarkTheme

/**
 * Welcome: official TARIS brand artwork (theme-aware) plus the single
 * CONNECT entry action. The artwork is the complete composition — no
 * duplicate text branding surrounds it.
 */
@Composable
fun WelcomeScreen(
    onConnect: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val themeMode by app.container.themePreferenceStore.mode.collectAsState()
    // Resolved live from the preference store (not snapshotted): switching
    // LIGHT/DARK/SYSTEM while running swaps the artwork immediately.
    WelcomeScreenContent(onConnect = onConnect, darkTheme = shouldUseDarkTheme(themeMode))
}

@Composable
private fun WelcomeScreenContent(
    onConnect: () -> Unit,
    darkTheme: Boolean
) {

    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentAlignment = Alignment.TopCenter
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = PilssDimens.contentMaxWidth)
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(PilssSpacing.screenPadding),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Spacer(modifier = Modifier.weight(1f))

                // Official brand composition, aspect preserved (FillWidth +
                // wrap height never stretches). Light theme shows the white
                // artwork, dark theme the black artwork.
                AnimatedVisibility(
                    visible = true,
                    enter = PilssMotion.contentFadeIn()
                ) {
                    Image(
                        painter = painterResource(
                            if (darkTheme) R.drawable.taris_mainscreen_dark
                            else R.drawable.taris_mainscreen_light
                        ),
                        contentDescription = "TARIS — Target Alignment, Registration and Impact Scoring",
                        modifier = Modifier
                            .fillMaxWidth()
                            .wrapContentHeight(),
                        contentScale = ContentScale.FillWidth
                    )
                }

                Spacer(modifier = Modifier.weight(1f))

                // Actions (kept clear of the artwork with balanced spacing)
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(PilssSpacing.md)
                ) {
                    PilssPrimaryButtonWide(
                        text = "CONNECT TO TARIS",
                        onClick = onConnect
                    )
                    Spacer(modifier = Modifier.height(PilssSpacing.md))
                }
            }
        }
    }
}

@Preview(name = "Welcome", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun WelcomeScreenPreview() {
    PilssTheme(darkTheme = true) {
        WelcomeScreenContent(onConnect = {}, darkTheme = true)
    }
}

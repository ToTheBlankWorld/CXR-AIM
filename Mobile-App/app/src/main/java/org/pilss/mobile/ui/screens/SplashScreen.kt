package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.NavController
import kotlinx.coroutines.delay
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.R
import org.pilss.mobile.navigation.PilssDestinations
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.theme.PilssDimens
import org.pilss.mobile.ui.theme.PilssSpacing
import org.pilss.mobile.ui.theme.PilssTheme
import org.pilss.mobile.ui.theme.shouldUseDarkTheme

/**
 * Splash: official TARIS brand artwork, then the startup decision —
 * pairing state and any stored session determine the destination
 * (Welcome / Connect / Login / authenticated Dashboard).
 */
@Composable
fun SplashScreen(navController: NavController) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val viewModel: StartupViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                StartupViewModel(
                    app.container.pairingManager,
                    app.container.connectionManager,
                    app.container.authManager,
                    app.container.configStore
                )
            }
        }
    )
    val destination by viewModel.destination.collectAsState()
    val themeMode by app.container.themePreferenceStore.mode.collectAsState()

    LaunchedEffect(Unit) {
        delay(600) // brief brand moment; restoration runs in parallel
        viewModel.start()
    }

    LaunchedEffect(destination) {
        val target = destination ?: return@LaunchedEffect
        delay(250) // let the brand block settle before the transition
        navController.navigate(target) {
            popUpTo(PilssDestinations.SPLASH) { inclusive = true }
        }
    }

    SplashContent(darkTheme = shouldUseDarkTheme(themeMode))
}

/**
 * Brand artwork + initialization indicator. The official composition is
 * the identity — no duplicate text branding surrounds it.
 */
@Composable
private fun SplashContent(darkTheme: Boolean) {
    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentAlignment = Alignment.Center
        ) {
            Column(
                modifier = Modifier.widthIn(max = PilssDimens.contentMaxWidth),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                AnimatedVisibility(
                    visible = true,
                    enter = PilssMotion.scaleInSoft()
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
                Spacer(modifier = Modifier.height(PilssSpacing.mdSm))
                Text(
                    text = "INITIALIZING SYSTEM",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Preview(name = "Splash", showBackground = true, device = "spec:width=411dp,height=891dp")
@Composable
private fun SplashScreenPreview() {
    PilssTheme(darkTheme = true) {
        SplashContent(darkTheme = true)
    }
}

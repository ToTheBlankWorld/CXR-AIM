package org.pilss.mobile.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.R
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.liquid.tarissGlass
import org.pilss.mobile.ui.theme.PilssTheme
import org.pilss.mobile.ui.theme.shouldUseDarkTheme

/**
 * Welcome (Stage 13C RN parity): hero gradient field, the official
 * TARIS brand artwork in a r24 surface card (72% width, 1.3 aspect,
 * soft shadow), the sentence-case caption, and the lg CONNECT CTA
 * with link icon. Entrance: art fades down 420ms emphasized;
 * caption+CTA follow at +100ms over 280ms.
 */
@Composable
fun WelcomeScreen(
    onConnect: () -> Unit
) {
    val app = LocalContext.current.applicationContext as PilssApplication
    val themeMode by app.container.themePreferenceStore.mode.collectAsState()
    WelcomeScreenContent(onConnect = onConnect, darkTheme = shouldUseDarkTheme(themeMode))
}

@Composable
private fun WelcomeScreenContent(
    onConnect: () -> Unit,
    darkTheme: Boolean
) {
    val scheme = MaterialTheme.colorScheme
    var entered by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { entered = true }

    val heroBrush = Brush.verticalGradient(
        colors = if (darkTheme) {
            listOf(Color(0xFF221F1B), Color(0xFF26221D), Color(0xFF191816))
        } else {
            listOf(Color(0xFFF5F1EB), Color(0xFFFCFBF7), Color(0xFFFFFFFF))
        }
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(heroBrush)
            .windowInsetsPadding(WindowInsets.navigationBars)
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 600.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Top
        ) {
            Spacer(modifier = Modifier.weight(1f).heightIn(min = 80.dp))

            AnimatedVisibility(
                visible = entered,
                enter = fadeIn(
                    animationSpec = tween(PilssMotion.SLOW, easing = PilssMotion.EasingEmphasized)
                ) + slideInVertically(
                    animationSpec = tween(PilssMotion.SLOW, easing = PilssMotion.EasingEmphasized),
                    initialOffsetY = { -it / 4 }
                )
            ) {
                // Brand artwork card: glass-rimmed surface, soft shadow.
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.72f)
                        .aspectRatio(1.3f)
                        .shadow(
                            elevation = 8.dp,
                            shape = RoundedCornerShape(24.dp),
                            clip = false,
                            ambientColor = Color.Black.copy(alpha = 0.25f),
                            spotColor = Color.Black.copy(alpha = 0.25f)
                        )
                        .tarissGlass(
                            backdrop = null,
                            shape = RoundedCornerShape(24.dp),
                            film = scheme.surface
                        )
                ) {
                    Image(
                        painter = painterResource(
                            if (darkTheme) R.drawable.taris_mainscreen_dark
                            else R.drawable.taris_mainscreen_light
                        ),
                        contentDescription = "TARIS \u2014 Target Alignment, Registration and Impact Scoring",
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Fit
                    )
                }
            }

            Spacer(modifier = Modifier.weight(1f).heightIn(min = 64.dp))

            AnimatedVisibility(
                visible = entered,
                enter = fadeIn(
                    animationSpec = tween(
                        durationMillis = PilssMotion.NORMAL,
                        delayMillis = 100,
                        easing = PilssMotion.EasingStandard
                    )
                ) + slideInVertically(
                    animationSpec = tween(
                        durationMillis = PilssMotion.NORMAL,
                        delayMillis = 100,
                        easing = PilssMotion.EasingEmphasized
                    ),
                    initialOffsetY = { -it / 4 }
                )
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Text(
                        text = "Target Alignment, Registration & Impact Scoring",
                        style = TarisType.caption,
                        color = scheme.onSurfaceVariant,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center
                    )
                    TarisKitButton(
                        text = "CONNECT TO TARIS",
                        onClick = onConnect,
                        size = TarisButtonSize.LG,
                        icon = Icons.Rounded.Link,
                        block = true
                    )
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

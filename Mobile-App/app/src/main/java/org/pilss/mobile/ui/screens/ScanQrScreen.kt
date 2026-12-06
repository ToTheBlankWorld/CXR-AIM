package org.pilss.mobile.ui.screens

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.unit.dp
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.delay
import org.pilss.mobile.PilssApplication
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisButtonVariant
import org.pilss.mobile.ui.kit.TarisEntryHeader
import org.pilss.mobile.ui.kit.TarisKitButton
import org.pilss.mobile.ui.kit.TarisType
import org.pilss.mobile.ui.theme.TarisColors
import org.pilss.mobile.ui.scanner.QrAnalyzer
import org.pilss.mobile.ui.theme.PilssSpacing
import java.util.concurrent.Executors

private enum class CameraPermission { CHECKING, GRANTED, DENIED }

/**
 * QR scanner (Stage 3, hardened Stage 12).
 *
 * The camera permission is requested only on entering the scanner. Every
 * failure path is handled explicitly — denied permission (including
 * "don't ask again"), a missing/busy camera, and CameraX startup/bind
 * exceptions — so the screen never crashes and always offers a way out.
 */
@Composable
fun ScanQrScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext as PilssApplication
    val pairingManager = app.container.pairingManager
    val attempt by pairingManager.attempt.collectAsState()

    var permission by remember { mutableStateOf(CameraPermission.CHECKING) }
    var permissionRequested by remember { mutableStateOf(false) }
    var cameraError by remember { mutableStateOf<String?>(null) }
    var cameraKey by remember { mutableIntStateOf(0) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        permissionRequested = true
        permission = if (granted) CameraPermission.GRANTED else CameraPermission.DENIED
        if (granted) {
            cameraError = null
            cameraKey += 1
        }
    }

    // Request camera permission only on entering the scanner. If it was
    // already granted, skip the dialog and start immediately.
    LaunchedEffect(Unit) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            permission = CameraPermission.GRANTED
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    // Returning from system settings with the permission granted should
    // recover the scanner without leaving the screen.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME &&
                permission != CameraPermission.GRANTED
            ) {
                val granted = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED
                if (granted) {
                    permission = CameraPermission.GRANTED
                    cameraError = null
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // A stale terminal attempt (e.g. PAIRED from an earlier visit — the
    // attempt state is app-scoped) must not auto-close a fresh scanner
    // visit. Reset on entry so the settle effect below only fires for
    // attempts made during THIS visit; its LaunchedEffect restarts on the
    // IDLE emission, cancelling any stale delayed pop.
    LaunchedEffect(Unit) {
        pairingManager.resetAttempt()
    }

    // Navigate back once the pairing attempt settles (manager keeps state).
    LaunchedEffect(attempt) {
        if (attempt == PairingAttempt.PAIRED || attempt.isTerminalFailure()) {
            delay(1500)
            onBack()
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TarisEntryHeader(
                title = "Scan QR code",
                subtitle = "WORKSTATION PAIRING",
                onBack = onBack,
                backDescription = "Back",
                titleStyle = TarisType.subtitle,
                topPaddingDp = 12f
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentAlignment = Alignment.TopCenter
        ) {
            when (permission) {
                CameraPermission.GRANTED -> {
                    val error = cameraError
                    if (error == null) {
                        key(cameraKey) {
                            CameraWithOverlay(
                                modifier = Modifier.fillMaxSize(),
                                onError = { message ->
                                    cameraError = message
                                    cameraKey += 1
                                }
                            )
                        }
                        // RN footer (Stage 13C): always visible under the
                        // preview — animated status line (green once
                        // paired) + CONNECTION OPTIONS escape button.
                        Column(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .background(
                                    androidx.compose.ui.graphics.Brush.verticalGradient(
                                        listOf(Color.Transparent, Color.Black.copy(alpha = 0.45f))
                                    )
                                )
                                .windowInsetsPadding(WindowInsets.navigationBars)
                                .padding(horizontal = PilssSpacing.screenPadding)
                                .padding(top = 12.dp, bottom = PilssSpacing.md),
                            verticalArrangement = Arrangement.spacedBy(PilssSpacing.md),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            key(attempt) {
                                AnimatedVisibility(
                                    visible = true,
                                    enter = fadeIn(
                                        animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingStandard)
                                    ) + slideInVertically(
                                        animationSpec = tween(PilssMotion.NORMAL, easing = PilssMotion.EasingEmphasized),
                                        initialOffsetY = { -it / 4 }
                                    )
                                ) {
                                    Text(
                                        text = attemptText(attempt),
                                        style = TarisType.label,
                                        color = if (attempt == PairingAttempt.PAIRED) {
                                            TarisColors.current.success
                                        } else {
                                            Color.White
                                        },
                                        textAlign = androidx.compose.ui.text.style.TextAlign.Center
                                    )
                                }
                            }
                            TarisKitButton(
                                text = "CONNECTION OPTIONS",
                                onClick = onBack,
                                size = TarisButtonSize.MD,
                                variant = TarisButtonVariant.SOLID,
                                block = true
                            )
                        }
                    } else {
                        PermissionOrErrorPanel(
                            title = "CAMERA UNAVAILABLE",
                            message = error,
                            primaryLabel = "RETRY CAMERA",
                            onPrimary = {
                                cameraError = null
                                cameraKey += 1
                            },
                            secondaryLabel = "BACK",
                            onSecondary = onBack
                        )
                    }
                }
                CameraPermission.DENIED -> {
                    val permanentlyDenied = permissionRequested &&
                        !shouldShowCameraRationale(context)
                    PermissionOrErrorPanel(
                        title = "CAMERA ACCESS REQUIRED",
                        message = if (permanentlyDenied) {
                            "Camera access is blocked for TARIS. Open app settings, " +
                                "allow Camera, then return here."
                        } else {
                            "TARIS needs the camera to scan the workstation pairing " +
                                "QR code. Camera access is only used while this " +
                                "screen is open."
                        },
                        primaryLabel = if (permanentlyDenied) {
                            "OPEN APP SETTINGS"
                        } else {
                            "GRANT CAMERA ACCESS"
                        },
                        onPrimary = {
                            if (permanentlyDenied) openAppSettings(context)
                            else permissionLauncher.launch(Manifest.permission.CAMERA)
                        },
                        secondaryLabel = "CONNECTION OPTIONS",
                        onSecondary = onBack
                    )
                }
                CameraPermission.CHECKING -> {
                    PermissionOrErrorPanel(
                        title = "CAMERA",
                        message = "Checking camera permission…",
                        primaryLabel = null,
                        onPrimary = {},
                        secondaryLabel = "BACK",
                        onSecondary = onBack
                    )
                }
            }
        }
    }
}

@Composable
private fun PermissionOrErrorPanel(
    title: String,
    message: String,
    primaryLabel: String?,
    onPrimary: () -> Unit,
    secondaryLabel: String,
    onSecondary: () -> Unit
) {
    // RN parity (Stage 13C): centered plain message (bodyLarge) with
    // one primary MD action; Kotlin-only escape states keep their
    // specific copy/logic, shown in the same RN frame. The title is
    // retained only as a screen-reader prefix for the message.
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(PilssSpacing.screenPadding),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.widthIn(max = 480.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(PilssSpacing.lg)
        ) {
            Text(
                text = message,
                style = TarisType.body,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center
            )
            if (primaryLabel != null) {
                TarisKitButton(
                    text = primaryLabel,
                    onClick = onPrimary,
                    size = TarisButtonSize.MD,
                    variant = TarisButtonVariant.SOLID,
                    block = true
                )
            }
            TarisKitButton(
                text = secondaryLabel,
                onClick = onSecondary,
                size = TarisButtonSize.MD,
                variant = TarisButtonVariant.OUTLINE,
                block = true
            )
        }
    }
}

private fun shouldShowCameraRationale(context: Context): Boolean {
    val activity = context.findActivity() ?: return false
    return ActivityCompat.shouldShowRequestPermissionRationale(
        activity,
        Manifest.permission.CAMERA
    )
}

private fun openAppSettings(context: Context) {
    val intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.fromParts("package", context.packageName, null)
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

private fun Context.findActivity(): Activity? {
    var current: Context? = this
    while (current is android.content.ContextWrapper) {
        if (current is Activity) return current
        current = current.baseContext
    }
    return null
}

private fun PairingAttempt.isTerminalFailure(): Boolean = this in setOf(
    PairingAttempt.QR_MALFORMED,
    PairingAttempt.QR_WRONG_TYPE,
    PairingAttempt.QR_UNSUPPORTED_VERSION,
    PairingAttempt.QR_INVALID_ENDPOINT,
    PairingAttempt.QR_EXPIRED,
    PairingAttempt.QR_ALREADY_USED,
    PairingAttempt.REJECTED_BY_SERVER,
    PairingAttempt.DEVICE_LIMIT,
    PairingAttempt.SERVER_ERROR,
    PairingAttempt.NETWORK_ERROR,
    PairingAttempt.TIMEOUT
)

private fun attemptText(attempt: PairingAttempt): String = when (attempt) {
    PairingAttempt.IN_PROGRESS -> "Pairing…"
    PairingAttempt.PAIRED -> "✓ TARIS WORKSTATION PAIRED"
    PairingAttempt.QR_MALFORMED -> "INVALID PAIRING DATA"
    PairingAttempt.QR_WRONG_TYPE -> "INVALID TARIS QR"
    PairingAttempt.QR_UNSUPPORTED_VERSION -> "UNSUPPORTED PAIRING VERSION"
    PairingAttempt.QR_INVALID_ENDPOINT -> "INVALID TARIS QR"
    PairingAttempt.QR_EXPIRED -> "PAIRING QR EXPIRED — GENERATE A NEW CODE"
    PairingAttempt.QR_ALREADY_USED -> "THIS PAIRING CODE HAS ALREADY BEEN USED"
    PairingAttempt.REJECTED_BY_SERVER -> "PAIRING REJECTED BY WORKSTATION"
    PairingAttempt.DEVICE_LIMIT -> "DEVICE LIMIT REACHED — CONTACT ADMIN"
    PairingAttempt.SERVER_ERROR -> "WORKSTATION ERROR — TRY AGAIN"
    PairingAttempt.NETWORK_ERROR -> "UNABLE TO REACH TARIS WORKSTATION"
    PairingAttempt.TIMEOUT -> "PAIRING TIMED OUT — TRY AGAIN"
    PairingAttempt.IDLE -> "Point your camera at the TARIS workstation QR code."
}

@Composable
private fun CameraWithOverlay(
    modifier: Modifier = Modifier,
    onError: (String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val app = context.applicationContext as PilssApplication

    val previewView = remember {
        PreviewView(context).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
    }
    val analyzerExecutor = remember { Executors.newSingleThreadExecutor() }

    DisposableEffect(lifecycleOwner) {
        var disposed = false
        var provider: ProcessCameraProvider? = null
        val analyzer = QrAnalyzer(onQrScanned = { raw ->
            app.container.pairingManager.pairFromQr(raw)
        })

        val future = try {
            ProcessCameraProvider.getInstance(context)
        } catch (e: Exception) {
            onError("The camera service could not start. Restart the phone and retry.")
            null
        }

        future?.addListener({
            if (disposed) return@addListener
            try {
                val cameraProvider = future.get()
                provider = cameraProvider

                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also { it.setAnalyzer(analyzerExecutor, analyzer) }

                cameraProvider.unbindAll()
                cameraProvider.bindToLifecycle(
                    lifecycleOwner,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    analysis
                )
            } catch (e: Exception) {
                if (!disposed) {
                    onError(cameraErrorMessage(e))
                }
            }
        }, ContextCompat.getMainExecutor(context))

        onDispose {
            disposed = true
            runCatching { analyzer.stop() }
            runCatching { analyzerExecutor.shutdown() }
            runCatching { provider?.unbindAll() }
        }
    }

    Box(modifier = modifier) {
        AndroidView(factory = { previewView }, modifier = Modifier.fillMaxSize())
        ScanReticleOverlay(modifier = Modifier.fillMaxSize(), animate = true)
    }
}

private fun cameraErrorMessage(error: Throwable): String {
    val detail = error.message.orEmpty()
    return when {
        detail.contains("CameraUnavailable", ignoreCase = true) ||
            detail.contains("in use", ignoreCase = true) ->
            "The camera is busy or unavailable. Close other camera apps, then retry."
        detail.contains("No available camera", ignoreCase = true) ||
            detail.contains("does not have a camera", ignoreCase = true) ->
            "No usable back camera was found on this device."
        detail.contains("Permission", ignoreCase = true) ->
            "Camera permission is missing. Allow it in app settings, then retry."
        else -> "The camera could not start. Retry, or use the workstation pairing options."
    }
}

/**
 * RN corner reticle (Stage 13C): 78% square starting at 16% height,
 * four solid 36dp corners (4px stroke, white at 75%), and a 3dp
 * primary sweep line inset 24dp that travels the frame over 1800ms
 * with a gentle fade.
 */
@Composable
private fun ScanReticleOverlay(modifier: Modifier = Modifier, animate: Boolean) {
    val frameColor = Color.White.copy(alpha = 0.75f)
    val accent = MaterialTheme.colorScheme.primary
    val transition = rememberInfiniteTransition(label = "scan-line")
    val lineProgress by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1800, easing = androidx.compose.animation.core.EaseInOut),
            repeatMode = RepeatMode.Restart
        ),
        label = "scan-line-progress"
    )

    Canvas(modifier = modifier) {
        val frameSize = size.width * 0.78f
        val left = (size.width - frameSize) / 2f
        val top = size.height * 0.16f
        val right = left + frameSize
        val bottom = top + frameSize
        val corner = 36.dp.toPx()
        val strokePx = 4.dp.toPx()
        val cornerStyle = Stroke(width = strokePx)

        fun cornerArc(rectLeft: Float, rectTop: Float, startAngle: Float) {
            drawArc(
                color = frameColor,
                startAngle = startAngle,
                sweepAngle = 90f,
                useCenter = false,
                topLeft = Offset(rectLeft, rectTop),
                size = Size(corner * 2f, corner * 2f),
                style = cornerStyle
            )
        }
        cornerArc(left, top, 180f)
        cornerArc(right - corner * 2f, top, 270f)
        cornerArc(right - corner * 2f, bottom - corner * 2f, 0f)
        cornerArc(left, bottom - corner * 2f, 90f)

        val sweepY = top + frameSize * if (animate) lineProgress else 0.5f
        val sweepAlpha = 0.9f - 0.15f * if (animate) lineProgress else 0.5f
        drawLine(
            color = accent.copy(alpha = sweepAlpha),
            start = Offset(left + 24.dp.toPx(), sweepY),
            end = Offset(right - 24.dp.toPx(), sweepY),
            strokeWidth = 3.dp.toPx()
        )
    }
}

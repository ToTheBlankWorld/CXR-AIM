package org.pilss.mobile.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import org.pilss.mobile.ui.animation.PilssMotion
import org.pilss.mobile.ui.screens.ConnectScreen
import org.pilss.mobile.ui.screens.LoginScreen
import org.pilss.mobile.ui.screens.RevokedScreen
import org.pilss.mobile.ui.screens.ScanQrScreen
import org.pilss.mobile.ui.screens.SplashScreen
import org.pilss.mobile.ui.screens.WelcomeScreen
import org.pilss.mobile.ui.screens.shell.AuthenticatedShell

/**
 * Navigation graph (Stage 7). Unauthenticated routes: Splash → Welcome →
 * Connect (→ Scan QR) → Login. The authenticated area is ONE shell route
 * hosting the role-aware tabs; AuthManager state drives the guards
 * (logout/expiry → Login, revocation → revoked screen, unpair → Welcome).
 */
@Composable
fun PilssNavHost() {
    val navController = rememberNavController()

    NavHost(
        navController = navController,
        startDestination = PilssDestinations.SPLASH,
        enterTransition = { PilssMotion.navEnter },
        exitTransition = { PilssMotion.navExit },
        popEnterTransition = { PilssMotion.navPopEnter },
        popExitTransition = { PilssMotion.navPopExit }
    ) {
        composable(PilssDestinations.SPLASH) {
            SplashScreen(navController = navController)
        }

        composable(PilssDestinations.WELCOME) {
            WelcomeScreen(
                onConnect = { navController.navigate(PilssDestinations.CONNECT) }
            )
        }

        composable(PilssDestinations.CONNECT) {
            ConnectScreen(
                onBack = { navController.popBackStack() },
                onScanQr = { navController.navigate(PilssDestinations.SCAN_QR) },
                onContinueToLogin = {
                    navController.navigate(PilssDestinations.LOGIN)
                }
            )
        }

        composable(PilssDestinations.SCAN_QR) {
            ScanQrScreen(onBack = { navController.popBackStack() })
        }

        composable(PilssDestinations.LOGIN) {
            LoginScreen(
                onBack = { navController.popBackStack() },
                onAuthenticated = {
                    navController.navigate(PilssDestinations.SHELL) {
                        popUpTo(PilssDestinations.WELCOME) { inclusive = true }
                    }
                },
                onScanQr = { navController.navigate(PilssDestinations.SCAN_QR) }
            )
        }

        composable(PilssDestinations.SHELL) {
            AuthenticatedShell(
                onSignedOut = {
                    navController.navigate(PilssDestinations.LOGIN) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onDeviceRevoked = {
                    navController.navigate(PilssDestinations.DEVICE_REVOKED) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onUnpaired = {
                    navController.navigate(PilssDestinations.WELCOME) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }

        composable(PilssDestinations.DEVICE_REVOKED) {
            RevokedScreen(
                onReturnToConnect = {
                    // Revocation re-pair policy: fresh installation identity
                    // + explicit new QR. A revoked device_id can never pair.
                    (navController.context.applicationContext as? org.pilss.mobile.PilssApplication)
                        ?.container?.pairingManager?.unpair(resetIdentity = true)
                    navController.navigate(PilssDestinations.WELCOME) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }
    }
}

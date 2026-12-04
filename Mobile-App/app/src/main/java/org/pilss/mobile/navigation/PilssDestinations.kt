package org.pilss.mobile.navigation

/**
 * Centralized navigation routes. Screens must never hardcode route
 * strings — always reference [PilssDestinations].
 *
 * Stage 1 flow is UI/demo navigation only: Splash → Welcome → Connect →
 * Login → Dashboard. The real device lifecycle state machine
 * (docs/mobile/DEVICE_LIFECYCLE.md) replaces this in Stages 3/4/6.
 */
object PilssDestinations {
    const val SPLASH = "splash"
    const val WELCOME = "welcome"
    const val CONNECT = "connect"
    const val SCAN_QR = "scan_qr"
    const val LOGIN = "login"
    const val SHELL = "shell"
    const val DEVICE_REVOKED = "device_revoked"

    /** Ordered list for uniqueness/format validation in unit tests. */
    val all: List<String> =
        listOf(SPLASH, WELCOME, CONNECT, SCAN_QR, LOGIN, SHELL, DEVICE_REVOKED)
}

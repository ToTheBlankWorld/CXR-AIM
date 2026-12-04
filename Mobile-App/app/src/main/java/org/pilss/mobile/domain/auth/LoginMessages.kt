package org.pilss.mobile.domain.auth

import org.pilss.mobile.core.common.PilssErrorKind

/**
 * Fixed, user-safe login outcome copy. Single source of truth for both the
 * login screen and login notifications — raw backend errors never reach
 * the user. (LoginScreen's `loginErrorMessage` delegates here.)
 */
fun loginFailureMessage(kind: PilssErrorKind): String = when (kind) {
    PilssErrorKind.UNAUTHORIZED -> "Invalid username or password."
    PilssErrorKind.FORBIDDEN ->
        "This device is not paired with the workstation. " +
            "Scan the workstation QR code to pair it."
    PilssErrorKind.SERVER_UNAVAILABLE ->
        "TARIS is temporarily unavailable. Please try again."
    PilssErrorKind.CONNECTION_TIMEOUT,
    PilssErrorKind.NETWORK_UNREACHABLE ->
        "Unable to reach the TARIS workstation."
    PilssErrorKind.MALFORMED_RESPONSE ->
        "INVALID SERVER RESPONSE from the workstation."
    else -> "TARIS is temporarily unavailable. Please try again."
}

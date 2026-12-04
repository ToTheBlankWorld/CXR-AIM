package org.pilss.mobile.core.network

/**
 * Android 17 local-network protection policy (Stage 4-P).
 *
 * Apps targeting API 37+ that run on Android 17+ lose local-network
 * access (LAN / Wi-Fi peers — including any non-loopback address such as
 * the emulator host alias 10.0.2.2) until they declare
 * `ACCESS_LOCAL_NETWORK` and hold the runtime grant. Blocked traffic
 * surfaces as an ordinary connect timeout, never as a distinct error —
 * which is exactly how Stage 4-O observed it before this fix. Loopback
 * (127.0.0.1 / localhost — e.g. an `adb reverse` diagnostic path) is
 * exempt and keeps working without the permission.
 *
 * The rules below are pure JVM logic so the decision layer is
 * unit-testable; the runtime grant itself is requested only from the
 * user-initiated screens (Connect / Login / QR scan), never at app
 * startup, and a denial is surfaced as an honest message.
 */

/** Permission introduced with Android's local-network protection. */
const val PERMISSION_ACCESS_LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

/** First Android API level that enforces local-network protection. */
const val LOCAL_NETWORK_PROTECTION_API_LEVEL = 37

/**
 * True when this device + target combination gates local-network access
 * behind the runtime permission (Android 17+ device AND targetSdk 37+).
 * On older devices the permission does not exist, so it must never be
 * requested there.
 */
fun localNetworkPermissionRequired(deviceApiLevel: Int, targetSdk: Int): Boolean =
    deviceApiLevel >= LOCAL_NETWORK_PROTECTION_API_LEVEL &&
        targetSdk >= LOCAL_NETWORK_PROTECTION_API_LEVEL

/** Loopback destinations are exempt from local-network protection. */
fun isLoopbackHost(host: String): Boolean {
    val normalized = host.trim().lowercase()
    return normalized == "localhost" || normalized.startsWith("127.")
}

/**
 * True when reaching [host] counts as gated local-network access.
 * A null/blank host means the destination is not known yet (e.g. before
 * scanning a pairing QR) — treated as gated so the grant exists before
 * the first request.
 */
fun localNetworkAccessRequiredFor(host: String?, deviceApiLevel: Int, targetSdk: Int): Boolean {
    if (!localNetworkPermissionRequired(deviceApiLevel, targetSdk)) return false
    val candidate = host?.trim().orEmpty()
    if (candidate.isEmpty()) return true
    return !isLoopbackHost(candidate)
}

/** Next step for a user-initiated local-network action. */
enum class LocalNetworkStep { PROCEED, REQUEST_PERMISSION }

/**
 * PROCEED runs the action now; REQUEST_PERMISSION must ask the user for
 * the grant first. An ungranted permission on a platform that does not
 * require it never blocks the action.
 */
fun localNetworkStep(required: Boolean, granted: Boolean): LocalNetworkStep =
    if (!required || granted) LocalNetworkStep.PROCEED else LocalNetworkStep.REQUEST_PERMISSION

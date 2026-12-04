package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.network.LocalNetworkStep
import org.pilss.mobile.core.network.isLoopbackHost
import org.pilss.mobile.core.network.localNetworkAccessRequiredFor
import org.pilss.mobile.core.network.localNetworkPermissionRequired
import org.pilss.mobile.core.network.localNetworkStep

/**
 * Stage 4-P: Android 17 local-network protection policy. Pure decision
 * rules behind the ACCESS_LOCAL_NETWORK runtime request — the runtime
 * grant itself is exercised on the emulator (see STAGE-4P-HANDOFF.md).
 */
class LocalNetworkAccessTest {

    @Test
    fun `permission is required only for API 37+ targets on API 37+ devices`() {
        assertFalse(localNetworkPermissionRequired(deviceApiLevel = 36, targetSdk = 36))
        assertFalse(localNetworkPermissionRequired(deviceApiLevel = 36, targetSdk = 37))
        assertFalse(localNetworkPermissionRequired(deviceApiLevel = 37, targetSdk = 36))
        assertTrue(localNetworkPermissionRequired(deviceApiLevel = 37, targetSdk = 37))
        assertTrue(localNetworkPermissionRequired(deviceApiLevel = 38, targetSdk = 37))
    }

    @Test
    fun `loopback hosts are exempt from local-network protection`() {
        assertTrue(isLoopbackHost("127.0.0.1"))
        assertTrue(isLoopbackHost("127.10.20.30"))
        assertTrue(isLoopbackHost("localhost"))
        assertTrue(isLoopbackHost("LOCALHOST"))
        assertTrue(isLoopbackHost("  127.0.0.1  "))
    }

    @Test
    fun `lan and emulator-host addresses are not loopback`() {
        assertFalse(isLoopbackHost("10.0.2.2"))
        assertFalse(isLoopbackHost("192.168.1.105"))
        assertFalse(isLoopbackHost("172.16.0.9"))
        assertFalse(isLoopbackHost("taris-workstation.lan"))
    }

    @Test
    fun `access requirements combine device, target and destination`() {
        assertTrue(localNetworkAccessRequiredFor("10.0.2.2", deviceApiLevel = 37, targetSdk = 37))
        assertTrue(localNetworkAccessRequiredFor("192.168.1.105", deviceApiLevel = 37, targetSdk = 37))
        // Destination not known yet (before a QR scan) -> gated.
        assertTrue(localNetworkAccessRequiredFor(null, deviceApiLevel = 37, targetSdk = 37))
        assertTrue(localNetworkAccessRequiredFor("", deviceApiLevel = 37, targetSdk = 37))
        // Loopback (e.g. adb reverse diagnostic path) -> never gated.
        assertFalse(localNetworkAccessRequiredFor("127.0.0.1", deviceApiLevel = 37, targetSdk = 37))
        assertFalse(localNetworkAccessRequiredFor("localhost", deviceApiLevel = 37, targetSdk = 37))
        // Platform does not enforce -> never gated, even on a LAN host.
        assertFalse(localNetworkAccessRequiredFor("10.0.2.2", deviceApiLevel = 36, targetSdk = 37))
        assertFalse(localNetworkAccessRequiredFor("10.0.2.2", deviceApiLevel = 37, targetSdk = 36))
    }

    @Test
    fun `gate proceeds without a grant only when the platform does not require it`() {
        assertEquals(LocalNetworkStep.PROCEED, localNetworkStep(required = false, granted = false))
        assertEquals(LocalNetworkStep.PROCEED, localNetworkStep(required = true, granted = true))
        assertEquals(
            LocalNetworkStep.REQUEST_PERMISSION,
            localNetworkStep(required = true, granted = false)
        )
    }
}

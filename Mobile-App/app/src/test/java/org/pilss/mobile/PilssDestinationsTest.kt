package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.navigation.PilssDestinations

class PilssDestinationsTest {

    @Test
    fun `all routes are unique`() {
        assertEquals(PilssDestinations.all.size, PilssDestinations.all.toSet().size)
    }

    @Test
    fun `routes are lowercase identifiers without slashes`() {
        PilssDestinations.all.forEach { route ->
            assertTrue("route must not be blank: $route", route.isNotBlank())
            assertEquals("route must be lowercase: $route", route.lowercase(), route)
            assertTrue("route must not contain path separators: $route", !route.contains('/'))
        }
    }

    @Test
    fun `expected conceptual flow order is declared`() {
        assertEquals(
            listOf(
                PilssDestinations.SPLASH,
                PilssDestinations.WELCOME,
                PilssDestinations.CONNECT,
                PilssDestinations.SCAN_QR,
                PilssDestinations.LOGIN,
                PilssDestinations.SHELL,
                PilssDestinations.DEVICE_REVOKED,
            ),
            PilssDestinations.all
        )
    }
}

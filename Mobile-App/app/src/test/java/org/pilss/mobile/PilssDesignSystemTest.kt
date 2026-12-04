package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.ui.components.presentRealtimeState
import org.pilss.mobile.ui.animation.PilssMotion
import androidx.compose.ui.graphics.Color
import org.pilss.mobile.ui.theme.DarkBackground
import org.pilss.mobile.ui.theme.DarkPrimary
import org.pilss.mobile.ui.theme.DarkSurface
import org.pilss.mobile.ui.theme.DarkSurfaceSecondary
import org.pilss.mobile.ui.theme.LightBackground
import org.pilss.mobile.ui.theme.LightPrimary
import org.pilss.mobile.ui.theme.TarisDarkSemantics
import org.pilss.mobile.ui.theme.TarisLightSemantics

/**
 * Stage 10 design-system tests: motion tiers, status presentation
 * (authoritative state → honest labels), and semantic palette integrity.
 */
class PilssDesignSystemTest {

    @Test
    fun `motion tiers follow the stage 10 spec`() {
        assertTrue("micro must be 120-180ms", PilssMotion.MICRO in 120..180)
        assertTrue("normal must be 200-350ms", PilssMotion.NORMAL in 200..350)
        assertTrue("emphasis must be 350-500ms", PilssMotion.SLOW in 350..500)
        assertTrue("max transition must stay fast", PilssMotion.SLOW <= 500)
    }

    @Test
    fun `realtime state presentation is honest - never live when disconnected`() {
        assertEquals("live", presentRealtimeState(RealtimeState.CONNECTED).label)
        assertTrue(presentRealtimeState(RealtimeState.CONNECTED).online)

        // Every non-connected state must NOT claim to be online.
        RealtimeState.entries.filter { it != RealtimeState.CONNECTED }.forEach { state ->
            assertFalse(
                "state $state must not present as online",
                presentRealtimeState(state).online
            )
        }
        assertEquals("reconnecting", presentRealtimeState(RealtimeState.RECONNECTING).label)
        assertEquals("server unavailable", presentRealtimeState(RealtimeState.SERVER_UNAVAILABLE).label)
        assertEquals("device revoked", presentRealtimeState(RealtimeState.DEVICE_REVOKED).label)
        assertEquals("closed", presentRealtimeState(RealtimeState.CLOSED).label)
    }

    @Test
    fun `signal colors are distinct - color is never the only status signal`() {
        // Color-independent status communication: labels carry meaning, but
        // the palette must still keep statuses visually distinguishable —
        // in BOTH themes.
        for (semantics in listOf(TarisLightSemantics, TarisDarkSemantics)) {
            assertNotEquals(semantics.success, semantics.error)
            assertNotEquals(semantics.success, semantics.warning)
            assertNotEquals(semantics.error, semantics.warning)
            assertNotEquals(semantics.success, semantics.info)
        }
    }

    @Test
    fun `taris light palette matches the exact unified spec`() {
        assertEquals(Color(0xFFFBF9F6), LightBackground)
        assertEquals(Color(0xFF003366), LightPrimary)
        assertEquals(Color(0xFF15803D), TarisLightSemantics.success)
        assertEquals(Color(0xFFB45309), TarisLightSemantics.warning)
        assertEquals(Color(0xFFB91C1C), TarisLightSemantics.error)
        assertEquals(Color(0xFF0369A1), TarisLightSemantics.info)
        assertEquals(Color(0xFF191919), TarisLightSemantics.onWarning)
    }

    @Test
    fun `taris dark palette matches the exact unified spec`() {
        assertEquals(Color(0xFF191816), DarkBackground)
        assertEquals(Color(0xFFE08560), DarkPrimary)
        assertEquals(Color(0xFF88B084), TarisDarkSemantics.success)
        assertEquals(Color(0xFFD9A752), TarisDarkSemantics.warning)
        assertEquals(Color(0xFFD96D6D), TarisDarkSemantics.error)
        assertEquals(Color(0xFF789EC4), TarisDarkSemantics.info)
        assertEquals(Color(0xFF191919), TarisDarkSemantics.onWarning)
    }

    private fun luminance(c: Color): Float = 0.2126f * c.red + 0.7152f * c.green + 0.0722f * c.blue

    @Test
    fun `dark layers are ordered background to elevated`() {
        // Warm-black background layers must be darker than surfaces.
        assertTrue(luminance(DarkBackground) < luminance(DarkSurface))
        assertTrue(luminance(DarkSurface) < luminance(DarkSurfaceSecondary))
        // Terracotta accent must be visibly brighter than surfaces.
        assertTrue(luminance(DarkPrimary) > luminance(DarkBackground))
    }

    @Test
    fun `light primary is the specified navy, not a generic blue`() {
        assertEquals(Color(0xFF003366), LightPrimary)
        assertTrue(luminance(LightBackground) > luminance(LightPrimary))
    }
}

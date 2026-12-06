package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.ui.liquid.TarisDockSpec
import org.pilss.mobile.ui.liquid.TarisGlassSpec

/** Stage 13 liquid-glass pure logic: thresholds, lens clamping, dock math. */
class LiquidGlassLogicTest {

    @Test
    fun blurNeedsApi31_lensNeedsApi33() {
        assertFalse(TarisGlassSpec.blurSupported(30))
        assertTrue(TarisGlassSpec.blurSupported(31))
        assertTrue(TarisGlassSpec.blurSupported(35))
        assertFalse(TarisGlassSpec.lensSupported(32))
        assertTrue(TarisGlassSpec.lensSupported(33))
        assertTrue(TarisGlassSpec.lensSupported(37))
    }

    @Test
    fun lensDepthClampsTo42PercentOfShortSide() {
        // Tall pill: wanted depth wins.
        assertEquals(16f, TarisGlassSpec.lensDepthDp(16f, 200f), 0.001f)
        // Short pill (64dp dock): 42% of 64 = 26.88 > 16, wanted still wins.
        assertEquals(16f, TarisGlassSpec.lensDepthDp(16f, 64f), 0.001f)
        // Very short surface: clamped to 42% of its short side.
        assertEquals(12.6f, TarisGlassSpec.lensDepthDp(16f, 30f), 0.001f)
        // Degenerate sizes never go negative.
        assertEquals(0f, TarisGlassSpec.lensDepthDp(16f, 0f), 0.001f)
        assertEquals(0f, TarisGlassSpec.lensDepthDp(-4f, 100f), 0.001f)
    }

    @Test
    fun lensAmountScalesWithDepth() {
        assertEquals(0f, TarisGlassSpec.lensAmountDp(0f), 0.001f)
        assertEquals(16f * TarisGlassSpec.lensAmountScale, TarisGlassSpec.lensAmountDp(16f), 0.001f)
    }

    @Test
    fun darkGlassCarriesMoreFilmThanLight() {
        assertTrue(TarisGlassSpec.filmAlpha(dark = true) > TarisGlassSpec.filmAlpha(dark = false))
        assertTrue(TarisGlassSpec.filmAlpha(dark = false) in 0f..1f)
        assertTrue(TarisGlassSpec.filmAlpha(dark = true) in 0f..1f)
    }

    @Test
    fun dockItemWidthSplitsInnerWidthEqually() {
        // 360dp dock, 5 tabs: (360 - 12) / 5 = 69.6
        assertEquals(69.6f, TarisDockSpec.itemWidthDp(360f, 5), 0.001f)
        assertEquals(0f, TarisDockSpec.itemWidthDp(360f, 0), 0.001f)
        assertEquals(0f, TarisDockSpec.itemWidthDp(8f, 5), 0.001f)
    }

    @Test
    fun indicatorOffsetIsIndexTimesItemWidth() {
        assertEquals(0f, TarisDockSpec.indicatorOffsetDp(0, 69.6f), 0.001f)
        assertEquals(208.8f, TarisDockSpec.indicatorOffsetDp(3, 69.6f), 0.001f)
    }

    @Test
    fun stretchGrowsWithVelocityAndCaps() {
        assertEquals(1f, TarisDockSpec.stretchScale(0f), 0.001f)
        assertTrue(TarisDockSpec.stretchScale(1200f) > TarisDockSpec.stretchScale(200f))
        assertEquals(1.38f, TarisDockSpec.stretchScale(100_000f), 0.001f)
        // Direction-independent.
        assertEquals(TarisDockSpec.stretchScale(900f), TarisDockSpec.stretchScale(-900f), 0.001f)
    }
}

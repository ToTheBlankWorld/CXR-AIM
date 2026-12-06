package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.ui.kit.TarisButtonSize
import org.pilss.mobile.ui.kit.TarisKitTokens

/** Stage 13B kit pure-logic: button metrics, soft tints, toast/segment math. */
class KitDesignSystemTest {

    @Test
    fun buttonSizesMatchRnMetrics() {
        val sm = TarisKitTokens.buttonMetrics(TarisButtonSize.SM)
        assertEquals(40f, sm.heightDp, 0.001f)
        assertEquals(12f, sm.radiusDp, 0.001f)
        assertEquals(16f, sm.iconDp, 0.001f)

        val md = TarisKitTokens.buttonMetrics(TarisButtonSize.MD)
        assertEquals(52f, md.heightDp, 0.001f)
        assertEquals(16f, md.radiusDp, 0.001f)
        assertEquals(24f, md.paddingHDp, 0.001f)
        assertEquals(20f, md.iconDp, 0.001f)
        assertEquals(14f, md.fontSizeSp, 0.001f)

        val lg = TarisKitTokens.buttonMetrics(TarisButtonSize.LG)
        assertEquals(58f, lg.heightDp, 0.001f)
        assertEquals(28f, lg.paddingHDp, 0.001f)
        assertEquals(22f, lg.iconDp, 0.001f)
        assertEquals(16f, lg.fontSizeSp, 0.001f)
    }

    @Test
    fun chipMetricsMatchRn() {
        val chip = TarisKitTokens.chip
        assertEquals(36f, chip.heightDp, 0.001f)
        assertEquals(12f, chip.radiusDp, 0.001f)
        assertEquals(13f, chip.fontSizeSp, 0.001f)
        assertEquals(15f, chip.iconDp, 0.001f)
    }

    @Test
    fun softTintsFollowLightDarkAlphas() {
        assertEquals(0.12f, TarisKitTokens.softAlpha(dark = false), 0.001f)
        assertEquals(0.16f, TarisKitTokens.softAlpha(dark = true), 0.001f)
        assertEquals(0.10f, TarisKitTokens.primarySoftAlpha(dark = false), 0.001f)
        assertEquals(0.16f, TarisKitTokens.primarySoftAlpha(dark = true), 0.001f)
    }

    @Test
    fun toastStackShrinksFourPercentPerLevel() {
        assertEquals(1f, TarisKitTokens.toastScale(0), 0.001f)
        assertEquals(0.96f, TarisKitTokens.toastScale(1), 0.001f)
        assertEquals(0.92f, TarisKitTokens.toastScale(2), 0.001f)
        // Negative depth never grows the card.
        assertEquals(1f, TarisKitTokens.toastScale(-1), 0.001f)
    }

    @Test
    fun segmentedFractionSplitsWidth() {
        assertEquals(0.5f, TarisKitTokens.segmentedFraction(2), 0.001f)
        assertEquals(1f / 3f, TarisKitTokens.segmentedFraction(3), 0.001f)
        assertEquals(0f, TarisKitTokens.segmentedFraction(0), 0.001f)
    }

    @Test
    fun pressAndBloomBudgetsMatchRn() {
        assertEquals(0.97f, TarisKitTokens.pressScale, 0.001f)
        assertEquals(190f, TarisKitTokens.bloomDiameterDp, 0.001f)
        assertEquals(550, TarisKitTokens.bloomFadeMillis)
        assertTrue(TarisKitTokens.screenPaddingDp == 20f)
        assertTrue(TarisKitTokens.contentMaxWidthDp == 600f)
    }
}

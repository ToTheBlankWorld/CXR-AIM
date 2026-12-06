package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.data.dto.BullseyeDto
import org.pilss.mobile.data.dto.PolygonRegionDto
import org.pilss.mobile.data.dto.ScoringRegionDto
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.ui.screens.captureActionErrorMessage
import org.pilss.mobile.ui.screens.fmtMm
import org.pilss.mobile.ui.screens.fmtScore
import org.pilss.mobile.ui.screens.groupingMm
import org.pilss.mobile.ui.screens.sessionSubtitle
import org.pilss.mobile.ui.screens.shotScore
import org.pilss.mobile.ui.screens.titleCase
import org.pilss.mobile.ui.screens.zoneCeiling

/** Stage 13D live-console math: RN grouping/ceiling/formatting parity. */
class LiveSessionMathTest {

    private fun shot(
        n: Int,
        x: Double? = null,
        y: Double? = null,
        score: Int? = null,
        decimal: Double? = null,
        valid: Boolean = true,
        zone: String? = null,
        dist: Double? = null
    ) = ShotDto(
        id = "sh$n", sessionId = "s1", shotNumber = n,
        xCalibrated = x, yCalibrated = y, score = score, decimalScore = decimal,
        distanceToCenterMm = dist, zoneName = zone, isValid = valid
    )

    @Test
    fun shotScorePrefersDecimalThenIntThenZero() {
        assertEquals(10.4, shotScore(shot(1, score = 10, decimal = 10.4)), 0.0001)
        assertEquals(9.0, shotScore(shot(2, score = 9)), 0.0001)
        assertEquals(0.0, shotScore(shot(3)), 0.0001)
    }

    @Test
    fun groupingIsMaxPairwiseDistanceOfValidScoredShots() {
        val shots = listOf(
            shot(1, x = 0.0, y = 0.0),
            shot(2, x = 30.0, y = 40.0),
            shot(3, x = 1000.0, y = 1000.0, valid = false),
            shot(4)
        )
        assertEquals(50.0, groupingMm(shots)!!, 0.0001)
        assertNull(groupingMm(listOf(shot(1, x = 1.0, y = 1.0))))
        assertNull(groupingMm(emptyList()))
    }

    @Test
    fun zoneCeilingUsesMaxRegionValueOrFallback5() {
        assertEquals(5, zoneCeiling(null))
        val geo = TargetDefinitionDto(
            polygonRegions = listOf(PolygonRegionDto(id = 1, value = 7)),
            scoringRegions = listOf(
                ScoringRegionDto(id = 1, value = 10, xMinMm = 0.0, yMinMm = 0.0, xMaxMm = 1.0, yMaxMm = 1.0)
            ),
            bullseyes = listOf(BullseyeDto(1, 0.0, 0.0))
        )
        assertEquals(10, zoneCeiling(geo))
        assertEquals(5, zoneCeiling(TargetDefinitionDto()))
    }

    @Test
    fun formattingMatchesRn() {
        assertEquals("10", fmtScore(10.0))
        assertEquals("9.5", fmtScore(9.5))
        assertEquals("\u2014", fmtMm(null))
        assertEquals("32.6 mm", fmtMm(32.6))
        assertEquals("\u2014", titleCase(null))
        assertEquals("\u2014", titleCase("  "))
        assertEquals("Issf Pistol", titleCase("issf_pistol"))
        assertEquals("Figure Eleven", titleCase("figure-eleven"))
    }

    @Test
    fun subtitleStripsRangeAndCaliberClauses() {
        val s = SessionDto(
            id = "s1", name = "X", status = "active",
            description = "Drill: stationary, Caliber: 5.56, Range: 25m"
        )
        assertEquals("Drill: stationary", sessionSubtitle(s))
        assertEquals("Live session console", sessionSubtitle(null))
        assertEquals(
            "Live session console",
            sessionSubtitle(SessionDto(id = "s", name = "X", status = "active", description = "Range: 25m"))
        )
    }

    @Test
    fun captureErrorsMapToFixedCopy() {
        assertTrue(captureActionErrorMessage(PilssErrorKind.UNAUTHORIZED).contains("Session expired"))
        assertTrue(captureActionErrorMessage(PilssErrorKind.FORBIDDEN).contains("lane camera"))
        assertTrue(captureActionErrorMessage(PilssErrorKind.CONNECTION_TIMEOUT).contains("did not answer"))
        assertTrue(captureActionErrorMessage(PilssErrorKind.NETWORK_UNREACHABLE).contains("Wi-Fi"))
        assertTrue(captureActionErrorMessage(PilssErrorKind.HTTP_ERROR).contains("rejected"))
    }
}

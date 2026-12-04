package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.common.dataOrNull

class PilssResultTest {

    @Test
    fun `success carries data through dataOrNull`() {
        val result: PilssResult<Int> = PilssResult.Success(42)
        assertEquals(42, result.dataOrNull())
    }

    @Test
    fun `failure and loading yield null from dataOrNull`() {
        val failure: PilssResult<Int> = PilssResult.Failure(
            PilssError(kind = PilssErrorKind.NETWORK_UNREACHABLE, message = "LAN down")
        )
        assertNull(failure.dataOrNull())
        assertNull(PilssResult.Loading.dataOrNull())
    }

    @Test
    fun `failure keeps kind and message for UI mapping`() {
        val failure = PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED, "401"))
        assertEquals(PilssErrorKind.UNAUTHORIZED, failure.error.kind)
        assertEquals("401", failure.error.message)
        assertTrue(failure is PilssResult.Failure)
    }
}

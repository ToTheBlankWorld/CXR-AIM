package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Test
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.ui.components.PilssStatus
import org.pilss.mobile.ui.screens.WorkstationStatus
import org.pilss.mobile.ui.screens.profileSessionStatus
import org.pilss.mobile.ui.screens.resolveWorkstationStatus
import org.pilss.mobile.ui.screens.toPilssStatus
import org.pilss.mobile.ui.screens.workstationStatusDetail

/**
 * Stage 4-W status honesty:
 *  - a configured workstation is not online until its own health probe
 *    succeeds;
 *  - timeout / malformed / unavailable all resolve to an honest state;
 *  - the profile badge describes the authentication session only.
 */
class StatusHonestyTest {

    private val address = WorkstationAddress("192.168.1.105", 8000)
    private val other = WorkstationAddress("192.168.1.106", 8000)

    @Test
    fun `no configured workstation is not configured`() {
        assertEquals(
            WorkstationStatus.NOT_CONFIGURED,
            resolveWorkstationStatus(null, null, ConnectionState.DISCONNECTED)
        )
    }

    @Test
    fun `configuration without a matching probe stays unknown`() {
        assertEquals(
            WorkstationStatus.UNKNOWN,
            resolveWorkstationStatus(address, null, ConnectionState.DISCONNECTED)
        )
        assertEquals(
            WorkstationStatus.UNKNOWN,
            resolveWorkstationStatus(address, other, ConnectionState.CONNECTED)
        )
        assertEquals(
            WorkstationStatus.UNKNOWN,
            resolveWorkstationStatus(address, address, ConnectionState.DISCONNECTED)
        )
    }

    @Test
    fun `checking states report checking`() {
        listOf(
            ConnectionState.CHECKING,
            ConnectionState.CONNECTING,
            ConnectionState.RECONNECTING
        ).forEach { state ->
            assertEquals(
                WorkstationStatus.CHECKING,
                resolveWorkstationStatus(address, address, state)
            )
        }
    }

    @Test
    fun `a successful probe reports online`() {
        assertEquals(
            WorkstationStatus.ONLINE,
            resolveWorkstationStatus(address, address, ConnectionState.CONNECTED)
        )
    }

    @Test
    fun `timeout unreachable malformed and server errors report offline`() {
        listOf(
            ConnectionState.TIMEOUT,
            ConnectionState.UNREACHABLE,
            ConnectionState.INVALID_SERVER,
            ConnectionState.SERVER_ERROR
        ).forEach { state ->
            assertEquals(
                WorkstationStatus.OFFLINE,
                resolveWorkstationStatus(address, address, state)
            )
        }
    }

    @Test
    fun `badge mapping never turns pending or offline into online`() {
        assertEquals(PilssStatus.PENDING, WorkstationStatus.NOT_CONFIGURED.toPilssStatus())
        assertEquals(PilssStatus.PENDING, WorkstationStatus.UNKNOWN.toPilssStatus())
        assertEquals(PilssStatus.CONNECTING, WorkstationStatus.CHECKING.toPilssStatus())
        assertEquals(PilssStatus.ONLINE, WorkstationStatus.ONLINE.toPilssStatus())
        assertEquals(PilssStatus.OFFLINE, WorkstationStatus.OFFLINE.toPilssStatus())
    }

    @Test
    fun `status detail is honest for failed and unknown probes`() {
        assertEquals("Reachability not verified.", workstationStatusDetail(WorkstationStatus.UNKNOWN))
        assertEquals(
            "Configured, but the health endpoint did not answer.",
            workstationStatusDetail(WorkstationStatus.OFFLINE)
        )
        assertEquals("Health endpoint reachable.", workstationStatusDetail(WorkstationStatus.ONLINE))
    }

    @Test
    fun `profile badge reflects authentication state only`() {
        assertEquals(PilssStatus.ONLINE, profileSessionStatus(AuthState.AUTHENTICATED, true))
        assertEquals(PilssStatus.CONNECTING, profileSessionStatus(AuthState.AUTHENTICATING, false))
        assertEquals(PilssStatus.PENDING, profileSessionStatus(AuthState.LOGGED_OUT, false))
        assertEquals(PilssStatus.PENDING, profileSessionStatus(AuthState.AUTH_ERROR, false))
        assertEquals(PilssStatus.PENDING, profileSessionStatus(AuthState.AUTHENTICATED, false))
    }
}

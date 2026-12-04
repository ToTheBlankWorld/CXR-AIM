package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.model.ConnectionState
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.repository.ConnectionRepository
import org.pilss.mobile.domain.pairing.ConnectionManager

/** Deterministic state-machine checks with a scripted repository. */
@OptIn(ExperimentalCoroutinesApi::class)
class ConnectionManagerTest {

    private class FakeRepository(
        private var outcome: PilssResult<ServerHealthResponse>
    ) : ConnectionRepository {
        var calls = 0
        override suspend fun checkHealth(
            address: WorkstationAddress
        ): PilssResult<ServerHealthResponse> {
            calls += 1
            return outcome
        }

        fun next(outcome: PilssResult<ServerHealthResponse>) {
            this.outcome = outcome
        }
    }

    private fun health() = ServerHealthResponse(
        service = "PILSS",
        status = "online",
        version = "0.1.0",
        protocolVersion = 1
    )

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    @Test
    fun `successful check transitions CHECKING to CONNECTED`() = runTest {
        val repo = FakeRepository(PilssResult.Success(health()))
        val manager = ConnectionManager(repo, testScope())
        val address = WorkstationAddress("192.168.1.105", 8000)

        manager.testConnection(address)

        assertEquals(ConnectionState.CONNECTED, manager.state.value)
        assertEquals(address, manager.lastAddress.value)
        assertEquals("online", manager.lastHealth.value?.status)
    }

    @Test
    fun `timeout failure maps to TIMEOUT state`() = runTest {
        val repo = FakeRepository(
            PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        )
        val manager = ConnectionManager(repo, testScope())

        manager.testConnection(WorkstationAddress("192.168.1.105", 8000))

        assertEquals(ConnectionState.TIMEOUT, manager.state.value)
        assertEquals(null, manager.lastHealth.value)
    }

    @Test
    fun `every error kind maps to a deterministic state`() = runTest {
        val expected = mapOf(
            PilssErrorKind.NETWORK_UNREACHABLE to ConnectionState.UNREACHABLE,
            PilssErrorKind.CONNECTION_TIMEOUT to ConnectionState.TIMEOUT,
            PilssErrorKind.INVALID_SERVER to ConnectionState.INVALID_SERVER,
            PilssErrorKind.MALFORMED_RESPONSE to ConnectionState.INVALID_SERVER,
            PilssErrorKind.SERVER_UNAVAILABLE to ConnectionState.SERVER_ERROR,
            PilssErrorKind.HTTP_ERROR to ConnectionState.SERVER_ERROR,
            PilssErrorKind.UNKNOWN to ConnectionState.SERVER_ERROR
        )
        expected.forEach { (kind, state) ->
            val repo = FakeRepository(PilssResult.Failure(PilssError(kind)))
            val manager = ConnectionManager(repo, testScope())
            manager.testConnection(WorkstationAddress("192.168.1.105", 8000))
            assertEquals("kind $kind", state, manager.state.value)
        }
    }

    @Test
    fun `cancel returns to DISCONNECTED`() = runTest {
        val repo = FakeRepository(PilssResult.Success(health()))
        val manager = ConnectionManager(repo, testScope())
        manager.testConnection(WorkstationAddress("192.168.1.105", 8000))
        assertEquals(ConnectionState.CONNECTED, manager.state.value)

        manager.cancel()

        assertEquals(ConnectionState.DISCONNECTED, manager.state.value)
    }

    @Test
    fun `starting a new check supersedes the previous outcome`() = runTest {
        val repo = FakeRepository(
            PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        )
        val manager = ConnectionManager(repo, testScope())
        val address = WorkstationAddress("192.168.1.105", 8000)
        manager.testConnection(address)
        assertEquals(ConnectionState.TIMEOUT, manager.state.value)

        repo.next(PilssResult.Success(health()))
        manager.testConnection(address)

        assertEquals(ConnectionState.CONNECTED, manager.state.value)
        assertEquals(2, repo.calls)
    }
}

package org.pilss.mobile

import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.PilssNetwork
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.repository.RetrofitConnectionRepository

/**
 * Maps transport failures onto structured error kinds using a real
 * OkHttp/Retrofit stack against MockWebServer (localhost only).
 */
class ConnectionRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var repository: RetrofitConnectionRepository

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        repository = RetrofitConnectionRepository(PilssNetwork.okHttpClient())
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun address() = WorkstationAddress(
        host = server.hostName,
        port = server.port
    )

    @Test
    fun `successful health response maps to Success`() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}"""
            )
        )
        val result = repository.checkHealth(address())
        assertTrue(result is PilssResult.Success)
        result as PilssResult.Success
        assertEquals("PILSS", result.data.service)
        assertEquals("online", result.data.status)
        assertEquals(1, result.data.protocolVersion)
        // The request must have hit the mobile health path.
        assertEquals("/api/v1/mobile/health", server.takeRequest().path)
    }

    @Test
    fun `non-PILSS service is flagged as INVALID_SERVER`() = runTest {
        server.enqueue(
            MockResponse().setBody("""{"service":"OtherBox","status":"online","protocol_version":1}""")
        )
        val result = repository.checkHealth(address())
        assertTrue(result is PilssResult.Failure)
        assertEquals(PilssErrorKind.INVALID_SERVER, (result as PilssResult.Failure).error.kind)
    }

    @Test
    fun `malformed JSON maps to MALFORMED_RESPONSE`() = runTest {
        server.enqueue(MockResponse().setBody("""{"service": 12 """))
        val result = repository.checkHealth(address())
        assertEquals(
            PilssErrorKind.MALFORMED_RESPONSE,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `HTTP 500 maps to SERVER_UNAVAILABLE`() = runTest {
        server.enqueue(MockResponse().setResponseCode(500))
        val result = repository.checkHealth(address())
        assertEquals(PilssErrorKind.SERVER_UNAVAILABLE, (result as PilssResult.Failure).error.kind)
    }

    @Test
    fun `connection refusal maps to NETWORK_UNREACHABLE`() = runTest {
        val port = server.port
        server.shutdown()
        val result = repository.checkHealth(WorkstationAddress(host = "127.0.0.1", port = port))
        assertEquals(
            PilssErrorKind.NETWORK_UNREACHABLE,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `no response at all maps to CONNECTION_TIMEOUT`() = runTest {
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
        val result = repository.checkHealth(address())
        assertEquals(
            PilssErrorKind.CONNECTION_TIMEOUT,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `invalid host input fails fast without a network call`() = runTest {
        val result = repository.checkHealth(WorkstationAddress(host = "bad host!", port = 8000))
        assertEquals(PilssErrorKind.INVALID_SERVER, (result as PilssResult.Failure).error.kind)
    }
}

package org.pilss.mobile

import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.PilssNetwork
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.repository.RetrofitPairingRepository

/** Transport mapping for the pairing completion endpoint (localhost only). */
class PairingRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var repository: RetrofitPairingRepository

    private val request = PairingCompleteRequest(
        pairingId = "abc12345",
        pairingToken = "pairing-token-value-0123456789",
        deviceId = "device-identity-0001",
        platform = "android",
        appVersion = "0.3.0-stage3",
        protocolVersion = 1
    )

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        repository = RetrofitPairingRepository(PilssNetwork.okHttpClient())
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun address() = WorkstationAddress(host = server.hostName, port = server.port)

    @Test
    fun `successful completion parses paired response`() = runTest {
        server.enqueue(
            MockResponse().setBody(
                """{"status":"paired","device_id":"device-identity-0001",""" +
                    """"server":{"host":"192.168.1.105","port":8000},"protocol_version":1}"""
            )
        )
        val result = repository.complete(address(), request)
        assertTrue(result is PilssResult.Success)
        result as PilssResult.Success
        assertEquals("paired", result.data.status)
        assertEquals("device-identity-0001", result.data.deviceId)
        assertEquals(8000, result.data.server.port)
        assertEquals("/api/v1/mobile/pairing/complete", server.takeRequest().path)
    }

    @Test
    fun `rejection (HTTP 400) maps to HTTP_ERROR`() = runTest {
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"detail":"Pairing rejected."}"""))
        val result = repository.complete(address(), request)
        assertEquals(PilssErrorKind.HTTP_ERROR, (result as PilssResult.Failure).error.kind)
    }

    @Test
    fun `malformed success body maps to MALFORMED_RESPONSE`() = runTest {
        server.enqueue(MockResponse().setBody("""{"weird": true}"""))
        val result = repository.complete(address(), request)
        assertEquals(PilssErrorKind.MALFORMED_RESPONSE, (result as PilssResult.Failure).error.kind)
    }

    @Test
    fun `connection refusal maps to NETWORK_UNREACHABLE`() = runTest {
        val port = server.port
        server.shutdown()
        val result = repository.complete(WorkstationAddress("127.0.0.1", port), request)
        assertEquals(PilssErrorKind.NETWORK_UNREACHABLE, (result as PilssResult.Failure).error.kind)
    }
}

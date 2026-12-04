package org.pilss.mobile

import kotlinx.coroutines.test.runTest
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
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.repository.RetrofitAuthRepository

/**
 * Stage 4-P regression: the manual-login client contract fails CLOSED.
 *
 * Stage 4-O proved the deployed backend answers 404 for
 * `POST /api/v1/mobile/auth/manual-login` (the route does not exist yet —
 * see docs/frontend-modernization/STAGE-4P-HANDOFF.md for the required
 * contract). Every non-success outcome — missing route, malformed body,
 * `authenticated: false`, server error — must classify as a failure and
 * must never be interpreted as authenticated success.
 */
class ManualLoginFailClosedTest {

    private lateinit var server: MockWebServer

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun address() = WorkstationAddress(host = server.hostName, port = server.port)

    private val request = MobileManualLoginRequest(
        username = "cxrjhaan",
        password = "test-secret-never-logged"
    )

    @Test
    fun `missing route 404 is a failure, never an authenticated success`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(404).setBody("""{"detail":"Not Found"}""")
        )
        val result = RetrofitAuthRepository(PilssNetwork.okHttpClient())
            .manualLogin(address(), request)

        assertTrue(result is PilssResult.Failure)
        assertEquals(PilssErrorKind.HTTP_ERROR, (result as PilssResult.Failure).error.kind)
        // The client is pinned to the contract route Stage 4-O observed.
        assertEquals("/api/v1/mobile/auth/manual-login", server.takeRequest().path)
    }

    @Test
    fun `malformed 200 body is a failure`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).setBody("not json"))
        val result = RetrofitAuthRepository(PilssNetwork.okHttpClient())
            .manualLogin(address(), request)

        assertTrue(result is PilssResult.Failure)
        assertEquals(
            PilssErrorKind.MALFORMED_RESPONSE,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `200 with authenticated false is a failure`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"authenticated":false,"access_token":"","token_type":"Bearer",""" +
                    """"expires_at":"2026-10-20T00:00:00Z",""" +
                    """"user":{"id":"u1","username":"cxrjhaan","role":"developer","is_active":true}}"""
            )
        )
        val result = RetrofitAuthRepository(PilssNetwork.okHttpClient())
            .manualLogin(address(), request)

        assertTrue(result is PilssResult.Failure)
        assertEquals(
            PilssErrorKind.MALFORMED_RESPONSE,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `server error is a failure`() = runTest {
        server.enqueue(MockResponse().setResponseCode(500).setBody("boom"))
        val result = RetrofitAuthRepository(PilssNetwork.okHttpClient())
            .manualLogin(address(), request)

        assertTrue(result is PilssResult.Failure)
        assertEquals(
            PilssErrorKind.SERVER_UNAVAILABLE,
            (result as PilssResult.Failure).error.kind
        )
    }

    @Test
    fun `valid 200 login response still authenticates`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"authenticated":true,"access_token":"opaque-token","token_type":"Bearer",""" +
                    """"expires_at":"2026-10-20T00:00:00Z",""" +
                    """"user":{"id":"u1","username":"cxrjhaan","role":"developer","is_active":true}}"""
            )
        )
        val result = RetrofitAuthRepository(PilssNetwork.okHttpClient())
            .manualLogin(address(), request)

        assertTrue(result is PilssResult.Success)
        assertEquals("opaque-token", (result as PilssResult.Success).data.accessToken)
        assertEquals("cxrjhaan", result.data.user.username)
    }
}

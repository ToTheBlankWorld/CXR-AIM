package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.camera.CameraStreamDataSource
import org.pilss.mobile.core.camera.CameraStreamState
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.PilssNetwork
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.core.websocket.RealtimeClient
import org.pilss.mobile.core.websocket.RealtimeEvent
import org.pilss.mobile.core.websocket.RealtimeState
import org.pilss.mobile.data.dto.SessionDto
import org.pilss.mobile.data.dto.ShotDto
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.repository.SessionDataSource
import org.pilss.mobile.data.repository.SessionRepository

/**
 * Stage 12 resilience tests: duplicate connection prevention, camera
 * stream lifecycle, large shot counts. All deterministic, no Internet.
 */
class RealtimeDuplicationTest {

    private class DupPairingStore : PairingStore {
        override fun loadPaired() = PairedWorkstation("192.168.1.105", 8000, "dev-1", 0L, 1)
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

    private class DupSource : SessionDataSource {
        var sessions: List<SessionDto> = listOf(SessionDto(id = "s-1", name = "S", status = "active"))
        var shots: List<ShotDto> = emptyList()
        var shotsFetches = 0

        override suspend fun activeSessions(address: WorkstationAddress) = PilssResult.Success(sessions)
        override suspend fun session(address: WorkstationAddress, sessionId: String) =
            sessions.firstOrNull { it.id == sessionId }
                ?.let { PilssResult.Success(it) }
                ?: PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

        override suspend fun shots(
            address: WorkstationAddress,
            sessionId: String,
            limit: Int?,
            offset: Int?
        ): PilssResult<List<ShotDto>> {
            shotsFetches += 1
            return PilssResult.Success(shots)
        }

        override suspend fun statistics(address: WorkstationAddress, sessionId: String) =
            PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

        override suspend fun history(address: WorkstationAddress, limit: Int, offset: Int) =
            PilssResult.Success(emptyList<SessionDto>())

        override suspend fun targetDefinition(address: WorkstationAddress, targetId: String) =
            PilssResult.Success(null as org.pilss.mobile.data.dto.TargetDefinitionDto?)

        override suspend fun health(address: WorkstationAddress) =
            PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
    }

    private class CountingRealtime : RealtimeClient {
        override val state = MutableStateFlow(RealtimeState.DISCONNECTED)
        override val events = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 64)
        var connectCalls = 0
        var disconnectCalls = 0

        override fun connect(sessionId: String) {
            connectCalls += 1
        }

        override fun disconnect() {
            disconnectCalls += 1
        }
    }

    private fun repository(ws: RealtimeClient, source: SessionDataSource = DupSource()) =
        SessionRepository(source, ws, DupPairingStore(), CoroutineScope(UnconfinedTestDispatcher()))

    @Test
    fun `reopening the same session resyncs instead of reconnecting`() = runTest {
        val ws = CountingRealtime()
        val source = DupSource()
        val repository = repository(ws, source)

        withTimeout(2000) { repository.openSession("s-1") }
        val connectsAfterFirst = ws.connectCalls
        assertTrue(connectsAfterFirst >= 1)
        val fetchesAfterFirst = source.shotsFetches

        repository.openSession("s-1") // same session again (home CTA twice)

        // No teardown/reconnect of the healthy socket; a resync ran instead.
        assertEquals(connectsAfterFirst, ws.connectCalls)
        assertEquals(fetchesAfterFirst + 1, source.shotsFetches)
    }

    @Test
    fun `foreground while connected resyncs without recycling the socket`() = runTest {
        val ws = CountingRealtime()
        val repository = repository(ws)
        withTimeout(2000) { repository.openSession("s-1") } // realtimeOpen = true, 1 connect
        repository.onAppBackground() // disconnect — no connect
        val connectsBefore = ws.connectCalls
        val disconnectsBefore = ws.disconnectCalls
        ws.state.value = RealtimeState.CONNECTED // healthy socket

        repository.onAppForeground() // healthy → resync, socket untouched

        assertEquals("healthy socket must not be torn down on foreground",
            disconnectsBefore, ws.disconnectCalls)
        assertEquals("no reconnect for a healthy socket",
            connectsBefore, ws.connectCalls)
    }

    @Test
    fun `foreground from a down state reconnects exactly once`() = runTest {
        val ws = CountingRealtime()
        val repository = repository(ws)
        withTimeout(2000) { repository.openSession("s-1") } // realtimeOpen = true, 1 connect
        repository.onAppBackground() // disconnect (no connect)
        ws.state.value = RealtimeState.SERVER_UNAVAILABLE
        val connectsBeforeForeground = ws.connectCalls // 1 from openSession

        repository.onAppForeground() // down state → exactly one reconnect

        assertEquals(connectsBeforeForeground + 1, ws.connectCalls)
    }

    @Test
    fun `rapid background foreground cycles create no reconnect storm`() = runTest {
        val ws = CountingRealtime()
        val repository = repository(ws)
        withTimeout(2000) { repository.openSession("s-1") }
        val baselineConnects = ws.connectCalls // 1 from openSession
        repeat(5) {
            repository.onAppBackground()
            ws.state.value = RealtimeState.DISCONNECTED
            repository.onAppForeground() // +1 reconnect per recovery
        }
        // One reconnect per foreground recovery — never a storm.
        assertEquals(baselineConnects + 5, ws.connectCalls)
        assertEquals(5, ws.disconnectCalls)
    }
}

/**
 * Camera stream lifecycle (real OkHttp against MockWebServer).
 * The camera channel is INDEPENDENT of session/auth state.
 */
class CameraStreamLifecycleTest {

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

    private fun jpeg(payload: String = "x") =
        byteArrayOf(0xFF.toByte(), 0xD8.toByte()) + payload.toByteArray() +
            byteArrayOf(0xFF.toByte(), 0xD9.toByte())

    private fun multipart(jpeg: ByteArray) =
        "--frame\r\nContent-Type: image/jpeg\r\n\r\n".toByteArray() + jpeg + "\r\n".toByteArray()

    private fun streamingBody(vararg jpegs: ByteArray): okio.Buffer {
        val buffer = okio.Buffer()
        jpegs.forEach { buffer.write(multipart(it)) }
        return buffer
    }

    private fun awaitCondition(timeoutMs: Long, condition: () -> Boolean) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (condition()) return
            Thread.sleep(25)
        }
    }

    private fun dataSource(scope: CoroutineScope, maxRetries: Int = 5) =
        CameraStreamDataSource(
            addressProvider = { WorkstationAddress(server.hostName, server.port) },
            client = OkHttpClient(),
            scope = scope,
            maxRetryAttempts = maxRetries,
            retryDelayMs = 10 // fast deterministic retries for tests
        )

    @Test
    fun `streaming state and latest frame are exposed and cleared on stop`() = kotlinx.coroutines.runBlocking {
        server.enqueue(
            MockResponse()
                .setBody(streamingBody(jpeg("f1"), jpeg("f2")))
                .setHeader("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        )
        val dataSource = dataSource(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        dataSource.start()

        awaitCondition(3000) { dataSource.latestFrame.value != null }
        // STREAMING observed at some point; the body may exhaust right after
        // (MockWebServer closes it), which the retry cycle handles honestly.
        assertNotNull("frames were decoded", dataSource.latestFrame.value)
        assertTrue(server.requestCount >= 1)

        dataSource.stop()
        assertEquals(CameraStreamState.STOPPED, dataSource.state.value)
        assertNull(dataSource.latestFrame.value) // bounded retention: cleared on stop
    }

    @Test
    fun `non-200 camera response retries bounded then errors`() = kotlinx.coroutines.runBlocking {
        repeat(6) { server.enqueue(MockResponse().setResponseCode(503)) }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO) // real delays
        val dataSource = dataSource(scope, maxRetries = 5)
        dataSource.start()

        // ERROR appears after the FIRST failed attempt; await the full
        // bounded retry cycle (all 5 requests) instead, then settle.
        awaitCondition(8000) { server.requestCount >= 5 }
        Thread.sleep(150) // let in-flight requests land; catch any storm
        assertEquals(CameraStreamState.ERROR, dataSource.state.value)
        assertEquals("exactly maxRetryAttempts requests — no storm", 5, server.requestCount)
        dataSource.stop()
        scope.coroutineContext.cancelChildren()
    }

    @Test
    fun `start is idempotent - exactly one stream request`() = kotlinx.coroutines.runBlocking {
        // A throttled long-lived body (20KB/s, ~50s): while frames flow,
        // rapid start() calls must not produce a second request. This is
        // deterministic — the body cannot exhaust during the test window.
        val body = okio.Buffer()
        repeat(400) { body.write(multipart(jpeg("frame-${'$'}it"))) }
        server.enqueue(
            MockResponse()
                .setBody(body)
                .throttleBody(2048, 100, java.util.concurrent.TimeUnit.MILLISECONDS)
                .setHeader("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        )
        val dataSource = dataSource(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        dataSource.start()
        dataSource.start()
        dataSource.start()

        awaitCondition(8000) { dataSource.state.value == CameraStreamState.STREAMING }
        Thread.sleep(400) // allow any duplicate request to surface
        assertEquals("no duplicate streams from rapid start()", 1, server.requestCount)
        dataSource.stop()
    }

    @Test
    fun `server-side stream close is retried - camera failure is independent of session`() = kotlinx.coroutines.runBlocking {
        // Server closes immediately (disconnect during stream).
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))
        server.enqueue(
            MockResponse()
                .setBody(streamingBody(jpeg("recovered")))
                .setHeader("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        )
        val dataSource = dataSource(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        dataSource.start()

        awaitCondition(8000) { dataSource.latestFrame.value != null }
        assertNotNull("camera recovered after server close", dataSource.latestFrame.value)
        assertTrue(server.requestCount >= 2)
        dataSource.stop()
    }

    @Test
    fun `stop clears the exhausted retry ladder - a later start reconnects`() = kotlinx.coroutines.runBlocking {
        // First cycle: five 503s exhaust the bounded ladder (state ERROR,
        // started still true). Then a healthy stream waits for the next cycle.
        repeat(6) { server.enqueue(MockResponse().setResponseCode(503)) }
        server.enqueue(
            MockResponse()
                .setBody(streamingBody(jpeg("recovered")))
                .setHeader("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        )
        val dataSource = dataSource(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        dataSource.start()
        awaitCondition(8000) { server.requestCount >= 5 }
        Thread.sleep(250) // let the exhausted ladder settle (last backoff is 160ms)
        assertEquals("exactly maxRetryAttempts attempts in the first cycle", 5, server.requestCount)

        // stop() must reset the ladder — otherwise this fresh start() exits
        // the retry loop immediately and never connects again.
        dataSource.stop()
        dataSource.start()

        awaitCondition(8000) { dataSource.latestFrame.value != null }
        assertNotNull("a fresh ladder reconnected after stop + start", dataSource.latestFrame.value)
        assertTrue("the new cycle issued a real request", server.requestCount >= 6)
        dataSource.stop()
    }

    @Test
    fun `retry restarts the exhausted ladder and streams again`() = kotlinx.coroutines.runBlocking {
        repeat(6) { server.enqueue(MockResponse().setResponseCode(503)) }
        server.enqueue(
            MockResponse()
                .setBody(streamingBody(jpeg("recovered-after-retry")))
                .setHeader("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        )
        val dataSource = dataSource(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        dataSource.start()
        awaitCondition(8000) { server.requestCount >= 5 }
        Thread.sleep(250)
        assertEquals(CameraStreamState.ERROR, dataSource.state.value)

        // The RETRY affordance path: stop + start with a FRESH ladder. Before
        // the fix this delegated to start() alone and silently no-oped.
        dataSource.retry()

        awaitCondition(8000) { dataSource.latestFrame.value != null }
        assertNotNull("RETRY reconnected after exhaustion", dataSource.latestFrame.value)
        assertTrue("retry issued a new request", server.requestCount >= 6)
        dataSource.stop()
    }
}

/**
 * Large shot counts (Step 22): 1000 shots flow through the repository
 * correctly — upsert idempotent, order preserved, resync authoritative.
 */
class LargeShotCountTest {

    private class LargeSource : SessionDataSource {
        var shots: List<ShotDto> = emptyList()
        var resyncCount = 0

        override suspend fun activeSessions(address: WorkstationAddress) =
            PilssResult.Success(listOf(SessionDto(id = "s-1", name = "Long Session", status = "active")))

        override suspend fun session(address: WorkstationAddress, sessionId: String) =
            PilssResult.Success(SessionDto(id = "s-1", name = "Long Session", status = "active"))

        override suspend fun shots(
            address: WorkstationAddress,
            sessionId: String,
            limit: Int?,
            offset: Int?
        ): PilssResult<List<ShotDto>> = PilssResult.Success(shots)

        override suspend fun statistics(address: WorkstationAddress, sessionId: String) =
            PilssResult.Failure(PilssError(PilssErrorKind.INVALID_SERVER, "404"))

        override suspend fun history(address: WorkstationAddress, limit: Int, offset: Int) =
            PilssResult.Success(emptyList<SessionDto>())

        override suspend fun targetDefinition(address: WorkstationAddress, targetId: String) =
            PilssResult.Success(null as org.pilss.mobile.data.dto.TargetDefinitionDto?)

        override suspend fun health(address: WorkstationAddress) =
            PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
    }

    private class FlowPairingStore : PairingStore {
        override fun loadPaired() = PairedWorkstation("192.168.1.105", 8000, "dev-1", 0L, 1)
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

    private class FlowFakeRealtime : RealtimeClient {
        val incoming = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 4096)
        override val state = MutableStateFlow(RealtimeState.DISCONNECTED)
        override val events: MutableSharedFlow<RealtimeEvent> = incoming

        override fun connect(sessionId: String) {
            state.value = RealtimeState.CONNECTED
        }

        override fun disconnect() {
            state.value = RealtimeState.DISCONNECTED
        }

        fun emitShot(id: String, number: Int, score: Int? = 9) {
            incoming.tryEmit(
                RealtimeEvent.ShotDetected(
                    ShotDto(id = id, sessionId = "s-1", shotNumber = number, score = score, isValid = true)
                )
            )
        }
    }

    private fun repository(source: LargeSource, ws: FlowFakeRealtime) =
        SessionRepository(source, ws, FlowPairingStore(), CoroutineScope(UnconfinedTestDispatcher()))

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `1000 realtime shot events produce exactly 1000 ordered shots`() = runTest {
        val source = LargeSource()
        val ws = FlowFakeRealtime()
        val repository = repository(source, ws)
        withTimeout(4000) { repository.openSession("s-1") }

        repeat(1000) { n -> ws.emitShot("shot-$n", n + 1) }
        kotlinx.coroutines.yield()

        assertEquals(1000, repository.state.value.shots.size)
        assertEquals((1..1000).toList(), repository.state.value.shots.map { it.shotNumber })
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `duplicate events within 1000 do not double-count`() = runTest {
        val source = LargeSource()
        val ws = FlowFakeRealtime()
        val repository = repository(source, ws)
        withTimeout(4000) { repository.openSession("s-1") }

        repeat(1000) { n -> ws.emitShot("shot-$n", n + 1) }
        kotlinx.coroutines.yield()
        repeat(100) { n -> ws.emitShot("shot-$n", n + 1) } // duplicates
        kotlinx.coroutines.yield()

        assertEquals(1000, repository.state.value.shots.size)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `1000-shot rest resync is authoritative over accumulated events`() = runTest {
        val source = LargeSource()
        source.shots = (1..1000).map { ShotDto(id = "srv-$it", sessionId = "s-1", shotNumber = it, score = 8, isValid = true) }
        val ws = FlowFakeRealtime()
        val repository = repository(source, ws)
        withTimeout(4000) { repository.openSession("s-1") }

        // Client accumulated 5 local events, then REST truth supersedes them.
        repeat(5) { n -> ws.emitShot("local-$n", 900 + n) }
        kotlinx.coroutines.yield()
        repository.resync()
        kotlinx.coroutines.yield()

        assertEquals(1000, repository.state.value.shots.size)
        assertEquals(8, repository.state.value.shots.first().score)
        assertFalse(repository.state.value.shots.any { it.id.startsWith("local-") })
    }
}

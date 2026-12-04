/**
 * Domain — realtime transport (Stage 6).
 *
 * PilssWebSocketClient: authenticated OkHttp WebSocket for
 * `WS /ws/session/{id}`. The bearer token is added as an
 * Authorization HEADER at handshake time — never in the URL, never logged.
 *
 * State machine (application-level, exposed via StateFlow):
 *   DISCONNECTED → CONNECTING → CONNECTED
 *     failure → SERVER_UNAVAILABLE → RECONNECTING (exponential backoff)
 *     close 4401 → AUTH_FAILED (terminal for this token)
 *     close 4403 → FORBIDDEN (terminal)
 *     close 4407 → DEVICE_REVOKED (terminal)
 *     close 4404 / 1000 → CLOSED (session gone / clean close, no retry)
 *
 * Backoff: 1s, 2s, 4s, 8s, 16s, then 30s cap (with ≤1s jitter); reset on
 * a stable open. The OkHttp client used here is DERIVED from the shared
 * app client (same pool) with a protocol-level ping interval — the server
 * drops silent peers via uvicorn's ws_ping_timeout.
 */
package org.pilss.mobile.core.websocket

import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** Application-level realtime connection state. */
enum class RealtimeState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    AUTH_FAILED,
    FORBIDDEN,
    DEVICE_REVOKED,
    SERVER_UNAVAILABLE,
    CLOSED
}

/** Realtime transport contract (implemented by PilssWebSocketClient). */
interface RealtimeClient {
    val state: StateFlow<RealtimeState>
    val events: SharedFlow<RealtimeEvent>
    fun connect(sessionId: String)
    fun disconnect()
}

/** Exponential reconnect backoff: 1s, 2s, 4s, 8s, 16s, capped at 30s. */
class ReconnectBackoff(private val maxDelayMs: Long = 30_000L) {
    private val attempt = AtomicInteger(0)

    fun nextDelayMs(): Long {
        val n = attempt.getAndIncrement()
        val delay = 1_000L shl n.coerceAtMost(30) // 2^n seconds
        return delay.coerceAtMost(maxDelayMs)
    }

    fun reset() {
        attempt.set(0)
    }
}

/** Maps server close codes onto the app-level state (terminal = no retry). */
object RealtimeCloseCodes {
    const val UNAUTHORIZED = 4401
    const val FORBIDDEN = 4403
    const val SESSION_NOT_FOUND = 4404
    const val DEVICE_REVOKED = 4407
    const val NORMAL = 1000

    fun classify(code: Int): RealtimeState = when (code) {
        UNAUTHORIZED -> RealtimeState.AUTH_FAILED
        FORBIDDEN -> RealtimeState.FORBIDDEN
        SESSION_NOT_FOUND, NORMAL -> RealtimeState.CLOSED
        DEVICE_REVOKED -> RealtimeState.DEVICE_REVOKED
        else -> RealtimeState.SERVER_UNAVAILABLE
    }

    fun isTerminal(state: RealtimeState): Boolean =
        state in setOf(
            RealtimeState.AUTH_FAILED,
            RealtimeState.FORBIDDEN,
            RealtimeState.DEVICE_REVOKED,
            RealtimeState.CLOSED
        )
}

class PilssWebSocketClient(
    private val addressProvider: () -> org.pilss.mobile.core.network.WorkstationAddress?,
    private val tokenProvider: () -> String?,
    private val client: OkHttpClient,
    private val scope: CoroutineScope
) : RealtimeClient {
    private val backoff = ReconnectBackoff()

    private val _state = MutableStateFlow(RealtimeState.DISCONNECTED)
    override val state: StateFlow<RealtimeState> = _state.asStateFlow()

    private val _events = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 64)
    override val events: SharedFlow<RealtimeEvent> = _events.asSharedFlow()

    private var webSocket: WebSocket? = null
    private var sessionId: String? = null
    private var wantConnected = false
    private var reconnectJob: Job? = null

    /** Opens an authenticated realtime connection for [newSessionId]. */
    override fun connect(newSessionId: String) {
        disconnect()
        wantConnected = true
        sessionId = newSessionId
        backoff.reset()
        open()
    }

    /** Clean client-initiated close; stops all reconnection. */
    override fun disconnect() {
        wantConnected = false
        reconnectJob?.cancel()
        reconnectJob = null
        webSocket?.close(RealtimeCloseCodes.NORMAL, null)
        webSocket = null
        if (_state.value != RealtimeState.DISCONNECTED) {
            _state.value = RealtimeState.DISCONNECTED
        }
    }

    private fun open() {
        val address = addressProvider()
        val token = tokenProvider()
        if (address == null || token == null) {
            _state.value = RealtimeState.AUTH_FAILED
            return
        }
        _state.value = RealtimeState.CONNECTING
        val request = Request.Builder()
            .url("ws://${address.hostAndPort}/ws/session/$sessionId")
            .header("Authorization", "Bearer $token") // header only — never the URL
            .build()
        webSocket = client.newWebSocket(request, Listener())
    }

    private fun scheduleReconnect() {
        if (!wantConnected) return
        _state.value = RealtimeState.RECONNECTING
        val delayMs = backoff.nextDelayMs() + Random.nextLong(0, 500) // jitter
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            delay(delayMs)
            if (wantConnected) open()
        }
    }

    inner class Listener : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            backoff.reset() // stable connection resets the backoff ladder
            _state.value = RealtimeState.CONNECTED
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            // Server echo frames ("heartbeat: ...") are not events; the
            // parser returns Malformed for them which the repository ignores.
            val event = WebSocketEventParser.parse(text)
            _events.tryEmit(event)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            val classified = RealtimeCloseCodes.classify(code)
            _state.value = classified
            if (!RealtimeCloseCodes.isTerminal(classified)) {
                scheduleReconnect()
            }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            if (!wantConnected) {
                _state.value = RealtimeState.DISCONNECTED
                return
            }
            // A transport failure is a SERVER_UNAVAILABLE situation — never
            // treated as authentication expiry.
            _state.value = RealtimeState.SERVER_UNAVAILABLE
            scheduleReconnect()
        }
    }
}

package org.pilss.mobile.core.camera

import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request

/** Camera monitor state (display-only; never session authority). */
enum class CameraStreamState {
    STOPPED,      // not streaming (screen left / not started / backgrounded)
    CONNECTING,   // HTTP request in flight
    NO_FRAME,     // connected, waiting for first frame
    STREAMING,    // frames arriving
    OFFLINE,      // workstation reported a non-200 for the stream
    ERROR         // stream failed; bounded retry available
}

/**
 * Read-only MJPEG camera monitor (Stage 11, hardened Stage 12).
 *
 * Connects to the workstation's existing `GET /camera/stream`
 * (multipart/x-mixed-replace), decodes JPEG frames OFF the main thread, and
 * exposes only the LATEST decoded frame — bounded retention, no frame
 * history, nothing written to storage. DISPLAY ONLY: frames are never
 * analyzed (no CV on Android).
 *
 * Stage 12 hardening:
 *  - the in-flight HTTP call is CANCELLED on stop (no leaked stream body);
 *  - a server-side stream close while started is RETRIED (bounded 5
 *    attempts, 1→16s) instead of silently ending;
 *  - the backoff attempt counter resets after a successful streaming
 *    period, so later failures don't inherit a maxed-out backoff;
 *  - stop() resets the bounded-retry ladder, and retry() restarts it, so
 *    the ERROR-state RETRY affordance always issues a fresh connection
 *    cycle instead of a silent no-op;
 *  - exactly ONE stream/job per data source at any time (start/stop
 *    guards) — rapid lifecycle transitions cannot duplicate streams;
 *  - camera failure is INDEPENDENT of the session: this class never
 *    touches session or authentication state.
 */
class CameraStreamDataSource(
    private val addressProvider: () -> org.pilss.mobile.core.network.WorkstationAddress?,
    client: OkHttpClient,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val maxRetryAttempts: Int = 5,
    private val retryDelayMs: Long = 1000
) {
    private val streamClient: OkHttpClient = client.newBuilder()
        .readTimeout(0, java.util.concurrent.TimeUnit.MILLISECONDS) // stream never "times out" mid-silence
        .build()

    private val _state = MutableStateFlow(CameraStreamState.STOPPED)
    val state: StateFlow<CameraStreamState> = _state.asStateFlow()

    /** Latest decoded frame as JPEG bytes; null until a frame arrives. */
    private val _latestFrame = MutableStateFlow<ByteArray?>(null)
    val latestFrame: StateFlow<ByteArray?> = _latestFrame.asStateFlow()

    private var streamJob: Job? = null
    private var activeCall: Call? = null
    private var started = false
    private var attempt = 0

    fun start() {
        if (started) return // exactly one stream per data source
        started = true
        openWithRetry()
    }

    fun stop() {
        started = false
        streamJob?.cancel()
        streamJob = null
        activeCall?.cancel()
        activeCall = null
        attempt = 0 // fresh bounded-retry ladder for the next start/retry
        _state.value = CameraStreamState.STOPPED
        _latestFrame.value = null
    }

    /**
     * Restarts the stream with a FRESH bounded-retry ladder. The ERROR-state
     * RETRY affordance uses this: stop() resets the ladder (and cancels the
     * exhausted cycle), then start() issues a new connection attempt. Plain
     * start() would be a no-op here because [started] is still true while the
     * exhausted cycle reports ERROR.
     */
    fun retry() {
        stop()
        start()
    }

    private fun openWithRetry() {
        streamJob?.cancel()
        streamJob = scope.launch {
            while (started && isActive && attempt < maxRetryAttempts) {
                _state.value = CameraStreamState.CONNECTING
                val endedCleanly = readStream()
                if (!started || !isActive) return@launch // user stop wins
                if (endedCleanly) return@launch // caller-initiated close
                // Server close / failure: bounded retry with backoff.
                _state.value = CameraStreamState.ERROR
                delay(retryDelayMs shl attempt.coerceAtMost(4)) // 1,2,4,8,16s (x retryDelayMs base)
                attempt += 1
            }
            if (started) _state.value = CameraStreamState.ERROR
        }
    }

    /** Returns true when the stream ended cleanly (caller stop). */
    private suspend fun readStream(): Boolean = withContext(Dispatchers.IO) {
        try {
            val address = addressProvider() ?: return@withContext false
            val request = Request.Builder()
                .url("http://${address.hostAndPort}/api/v1/camera/stream")
                .build()
            val call = streamClient.newCall(request)
            activeCall = call
            call.execute().use { response ->
                activeCall = null
                if (!response.isSuccessful) {
                    _state.value = CameraStreamState.OFFLINE
                    delay(retryDelayMs) // bounded idle so the retry loop doesn't spin
                    return@withContext false
                }
                _state.value = CameraStreamState.NO_FRAME
                val body = response.body ?: return@withContext false
                val source = body.source()
                val assembler = MjpegFrameAssembler()
                val buffer = ByteArray(8192)
                while (started && isActive) {
                    val read = source.read(buffer, 0, buffer.size)
                    if (read == -1) {
                        // Server closed the stream while we were started —
                        // this is a failure the retry cycle must handle.
                        return@withContext false
                    }
                    val frames = assembler.feed(buffer.copyOf(read))
                    frames.lastOrNull()?.let { jpeg ->
                        // Bounded retention: replace (never accumulate).
                        _latestFrame.value = jpeg
                        if (_state.value != CameraStreamState.STREAMING) {
                            _state.value = CameraStreamState.STREAMING
                            attempt = 0 // successful streaming resets the backoff ladder
                        }
                    }
                }
                !started // clean end only when the user stopped it
            }
        } catch (e: IOException) {
            false // network failure → retry cycle
        } catch (e: Exception) {
            false
        } finally {
            activeCall = null
        }
    }
}

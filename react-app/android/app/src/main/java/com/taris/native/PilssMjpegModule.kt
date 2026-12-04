package com.taris.native

import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.Executors
import java.util.concurrent.Future

/**
 * PilssMjpeg — port of core/camera (CameraStreamDataSource + MjpegFrameAssembler):
 * GET multipart/x-mixed-replace stream, JPEG SOI/EOI byte scanning (skips
 * multipart boundaries naturally), bounded 2 MB buffer, only the LATEST
 * frame retained, bounded retry ladder 1/2/4/8/16 s reset after a stable
 * streaming period, read timeout 0 so silence never kills the stream.
 */
class PilssMjpegModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PilssMjpeg"
    private const val MAX_BUFFER_BYTES = 2 * 1024 * 1024
    private const val MAX_ATTEMPTS = 5
    private const val STABLE_STREAM_MS = 5000L
    /**
     * The camera publishes at full frame rate, but every frame crosses the RN
     * bridge as base64 and forces an Image decode on the JS side. Streaming all
     * of them makes the preview strobe/blink, so keep only the frames the UI
     * can actually show (~8 fps).
     */
    private const val MIN_FRAME_INTERVAL_MS = 125L
    private const val STATE_EVENT = "PilssMjpegState"
    private const val FRAME_EVENT = "PilssMjpegFrame"
  }

  private val running = AtomicBoolean(false)
  private val executor = Executors.newSingleThreadExecutor()
  private var job: Future<*>? = null
  private val assembler = MjpegAssembler()
  private val lastFrameSentAt = java.util.concurrent.atomic.AtomicLong(0L)

  private inner class MjpegAssembler {
    private val buffer = java.io.ByteArrayOutputStream(MAX_BUFFER_BYTES)
    var overflowDrops = 0L
      private set

    /** Feed bytes; emits every complete JPEG frame found (SOI … EOI). */
    fun feed(chunk: ByteArray, length: Int): List<ByteArray> {
      val frames = ArrayList<ByteArray>()
      if (buffer.size() + length > MAX_BUFFER_BYTES) {
        // overflow: drop the buffer and count it (garbage protection)
        buffer.reset()
        overflowDrops++
        return frames
      }
      buffer.write(chunk, 0, length)
      val data = buffer.toByteArray()
      var start = indexOf(data, 0, byteArrayOf(0xFF.toByte(), 0xD8.toByte()))
      if (start < 0) {
        // keep the last byte — a SOI may be split across chunks
        val last = if (data.isNotEmpty()) data.sliceArray(data.size - 1 until data.size) else ByteArray(0)
        buffer.reset()
        if (last.isNotEmpty()) buffer.write(last, 0, last.size)
        return frames
      }
      var cursor = start + 2
      while (true) {
        val end = indexOf(data, cursor, byteArrayOf(0xFF.toByte(), 0xD9.toByte()))
        if (end < 0) {
          val rest = data.sliceArray(start until data.size)
          buffer.reset()
          buffer.write(rest, 0, rest.size)
          break
        }
        val frame = data.sliceArray(start until end + 2)
        frames.add(frame)
        cursor = end + 2
        val nextStart = indexOf(data, cursor, byteArrayOf(0xFF.toByte(), 0xD8.toByte()))
        if (nextStart < 0) {
          buffer.reset()
          break
        }
        start = nextStart
        cursor = start + 2
      }
      return frames
    }

    private fun indexOf(data: ByteArray, from: Int, pattern: ByteArray): Int {
      if (pattern.isEmpty() || data.size < pattern.size || from > data.size - pattern.size) return -1
      outer@ for (i in from..data.size - pattern.size) {
        for (j in pattern.indices) {
          if (data[i + j] != pattern[j]) continue@outer
        }
        return i
      }
      return -1
    }

    fun reset() {
      buffer.reset()
    }
  }

  override fun getName(): String = NAME

  /** start — one stream at a time; in-flight start is ignored. */
  @ReactMethod
  fun start(url: String, authorization: String?) {
    if (!running.compareAndSet(false, true)) return
    sendState("CONNECTING")
    val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS) // stream never times out mid-silence
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .retryOnConnectionFailure(false)
        .build()
    job = executor.submit { streamLoop(client, url, authorization) }
  }

  private fun streamLoop(client: OkHttpClient, url: String, authorization: String?) {
    var attempt = 0
    while (running.get() && attempt < MAX_ATTEMPTS) {
      val startedAt = System.currentTimeMillis()
      try {
        val builder = Request.Builder().url(url).get()
        if (!authorization.isNullOrEmpty()) builder.header("Authorization", authorization)
        val response = client.newCall(builder.build()).execute()
        response.use { resp ->
          if (!resp.isSuccessful) {
            sendState("OFFLINE")
            Thread.sleep(1000)
            return@use
          }
          sendState("STREAMING")
          assembler.reset()
          val body = resp.body ?: throw IOException("empty body")
          val sink = ByteArray(64 * 1024)
          body.byteStream().use { input ->
            while (running.get()) {
              val n = input.read(sink)
              if (n <= 0) break
              for (frame in assembler.feed(sink, n)) {
                // Frame-rate cap: drop anything the UI cannot display in time.
                val now = System.currentTimeMillis()
                if (now - lastFrameSentAt.get() < MIN_FRAME_INTERVAL_MS) continue
                lastFrameSentAt.set(now)
                val b64 = Base64.encodeToString(frame, Base64.NO_WRAP)
                sendFrame(b64)
              }
            }
          }
        }
        if (System.currentTimeMillis() - startedAt > STABLE_STREAM_MS) {
          attempt = 0 // ladder resets after a successful streaming period
        }
      } catch (e: InterruptedException) {
        break
      } catch (e: Exception) {
        // transport failure — retry
      }
      if (!running.get()) break
      attempt++
      if (attempt < MAX_ATTEMPTS) {
        try {
          Thread.sleep(1000L shl Math.min(attempt - 1, 4))
        } catch (e: InterruptedException) {
          break
        }
        sendState("CONNECTING")
      }
    }
    if (running.get()) {
      sendState("ERROR")
    }
    running.set(false)
  }

  /** stop — cancels the loop immediately. */
  @ReactMethod
  fun stop() {
    running.set(false)
    job?.cancel(true)
    job = null
    sendState("STOPPED")
  }

  private fun sendState(state: String) {
    val params = Arguments.createMap().apply { putString("state", state) }
    reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(STATE_EVENT, params)
  }

  private fun sendFrame(base64: String) {
    val params = Arguments.createMap().apply { putString("data", base64) }
    reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(FRAME_EVENT, params)
  }

  override fun onCatalystInstanceDestroy() {
    running.set(false)
    job?.cancel(true)
  }
}

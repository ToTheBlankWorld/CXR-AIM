package com.taris.native

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

/**
 * PilssWs — authenticated WebSocket for /ws/session/{id}. The RN JS
 * WebSocket cannot send custom handshake headers on Android, so the Bearer
 * token rides an OkHttp request header here (never the URL), with the same
 * 20s ping interval the Kotlin client uses to survive server ping timeouts.
 */
class PilssWsModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PilssWs"
    private const val OPEN_EVENT = "PilssWsOpen"
    private const val MESSAGE_EVENT = "PilssWsMessage"
    private const val CLOSE_EVENT = "PilssWsClose"
    private const val ERROR_EVENT = "PilssWsError"
  }

  private var socket: WebSocket? = null
  /** Invalidates callbacks from a socket that has been replaced/closed. */
  private var generation = 0
  private val client: OkHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()
  }

  override fun getName(): String = NAME

  @ReactMethod
  fun connect(url: String, bearer: String?) {
    disconnectInternal()
    val gen = generation
    val builder = Request.Builder().url(url)
    if (!bearer.isNullOrEmpty()) builder.header("Authorization", "Bearer $bearer")
    socket = client.newWebSocket(builder.build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: okhttp3.Response) {
        if (gen != generation) return
        send(OPEN_EVENT, null)
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        if (gen != generation) return
        val params = Arguments.createMap().apply { putString("text", text) }
        emit(MESSAGE_EVENT, params)
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        if (gen != generation) return
        sendClose(code, reason)
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: okhttp3.Response?) {
        if (gen != generation) return
        val code = response?.code ?: -1
        // a 401/403 handshake failure is surfaced through the close path so
        // the JS classifier can map terminal auth states
        if (code == 401 || code == 403) {
          sendClose(code, t.message ?: "handshake rejected")
        } else {
          sendClose(-1, t.message ?: "connection failed")
        }
      }
    })
  }

  @ReactMethod
  fun disconnect() {
    disconnectInternal()
  }

  /**
   * Close the current socket without emitting a close event for it. The old
   * socket's late callbacks are ignored via the generation check, so a
   * replace()/reconnect cannot surface a stale CLOSED for the new socket.
   */
  private fun disconnectInternal() {
    generation += 1
    try {
      socket?.close(1000, "client disconnect")
    } catch (e: Exception) {
      // ignore
    } finally {
      socket = null
    }
  }

  private fun sendClose(code: Int, reason: String) {
    val params = Arguments.createMap().apply {
      putInt("code", code)
      putString("reason", reason ?: "")
    }
    emit(CLOSE_EVENT, params)
  }

  private fun send(event: String, params: com.facebook.react.bridge.WritableMap?) {
    emit(event, params)
  }

  private fun emit(event: String, params: com.facebook.react.bridge.WritableMap?) {
    try {
      reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(event, params)
    } catch (e: Exception) {
      // receiver not ready — drop
    }
  }

  override fun onCatalystInstanceDestroy() {
    disconnectInternal()
  }
}

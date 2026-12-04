package org.pilss.mobile.core.network

import java.io.EOFException
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.ConnectionPool
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/**
 * OkHttp client factory with explicit, short timeouts — a failed LAN
 * connection must never hang indefinitely (Stage 2 requirement).
 *
 * One client instance is reused across address changes (OkHttp pools
 * connections per host, so a new address is not affected by the old one).
 *
 * Idle keep-alive is intentionally shorter than the workstation's own
 * keep-alive (uvicorn defaults to 5s). Reusing a connection the server has
 * already closed surfaces as `unexpected end of stream` instead of a
 * response, which looks like an unreachable workstation. Safe,
 * idempotent calls get one retry for that specific stale-connection case;
 * mutations are never replayed automatically.
 */
object PilssNetwork {
    const val CONNECT_TIMEOUT_SECONDS = 5L
    const val READ_TIMEOUT_SECONDS = 5L
    const val CALL_TIMEOUT_SECONDS = 8L
    const val IDLE_CONNECTION_KEEP_ALIVE_SECONDS = 1L
    const val MAX_IDLE_CONNECTIONS = 5

    fun okHttpClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .callTimeout(CALL_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .connectionPool(
            ConnectionPool(
                MAX_IDLE_CONNECTIONS,
                IDLE_CONNECTION_KEEP_ALIVE_SECONDS,
                TimeUnit.SECONDS
            )
        )
        .addInterceptor(StaleConnectionRetryInterceptor())
        .retryOnConnectionFailure(false)
        .build()
}

/**
 * Retries a GET/HEAD once when the pooled connection turns out to have
 * been closed by the peer. POST/PATCH/DELETE are deliberately excluded:
 * replaying a mutation could duplicate it if the workstation already
 * processed the original request.
 */
internal class StaleConnectionRetryInterceptor : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        return try {
            chain.proceed(request)
        } catch (error: IOException) {
            if (request.isReplayable() && error.isStaleConnection()) {
                chain.proceed(request)
            } else {
                throw error
            }
        }
    }

    private fun Request.isReplayable(): Boolean =
        method == "GET" || method == "HEAD"

    private fun IOException.isStaleConnection(): Boolean =
        this is EOFException ||
            message?.contains("unexpected end of stream", ignoreCase = true) == true ||
            message?.contains("connection reset", ignoreCase = true) == true ||
            message?.contains("connection shut down", ignoreCase = true) == true
}

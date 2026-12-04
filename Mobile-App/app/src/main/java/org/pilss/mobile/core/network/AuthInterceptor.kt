/**
 * Domain — authentication use cases (Stage 4): login against the existing
 * /auth endpoints, session restore via /auth/me, logout. No credential or
 * token logic exists beyond what AuthManager coordinates here.
 */
package org.pilss.mobile.core.network

import okhttp3.Interceptor
import okhttp3.Response
import org.pilss.mobile.data.local.SecureSessionStore

/**
 * Injects the stored bearer token into outgoing requests (Stage 4).
 *
 * Centralized per the Stage 4 rule: repositories never assemble
 * Authorization headers themselves. The header value is never logged.
 */
class AuthInterceptor(private val sessionStore: SecureSessionStore) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (request.header("Authorization") != null) {
            return chain.proceed(request)
        }
        val token = sessionStore.loadToken() ?: return chain.proceed(request)
        return chain.proceed(
            request.newBuilder()
                .header("Authorization", "Bearer $token")
                .build()
        )
    }
}

package org.pilss.mobile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.repository.pilssJson
import org.pilss.mobile.core.model.UserRole

/**
 * Stage 12 login-fix regression: the REAL backend MobileLoginResponse
 * embeds the full UserResponse (including last_active_at / created_at)
 * and MUST parse — this is the exact payload shape the workstation
 * returns for a successful mobile login.
 */
class LoginResponseParsingTest {

    private val json = pilssJson

    @Test
    fun `real backend login response parses including user timestamps`() {
        // Exact shape from GET /api/v1/openapi.json (MobileLoginResponse +
        // UserResponse): includes fields the Android DTO does not declare.
        val raw = """
            {"authenticated":true,
             "access_token":"opaque-token-value",
             "token_type":"Bearer",
             "expires_at":"2026-10-03T20:00:00Z",
             "user":{"id":"u-123","username":"cxrjhaan","role":"shooter",
                     "is_active":true,
                     "last_active_at":"2026-10-02T21:55:00",
                     "created_at":"2026-10-01T10:00:00"}}
        """.trimIndent()
        val response = json.decodeFromString(MobileLoginResponse.serializer(), raw)
        assertTrue(response.authenticated)
        assertEquals("opaque-token-value", response.accessToken)
        assertEquals("cxrjhaan", response.user.username)
        assertEquals(UserRole.SHOOTER, org.pilss.mobile.core.model.UserRole.fromRaw(response.user.role))
    }

    @Test
    fun `missing optional token_type parses with default`() {
        val raw = """
            {"authenticated":true,"access_token":"t",
             "expires_at":"2026-10-03T20:00:00Z",
             "user":{"id":"u","username":"x","role":"developer","is_active":true}}
        """.trimIndent()
        val response = json.decodeFromString(MobileLoginResponse.serializer(), raw)
        assertEquals("Bearer", response.tokenType)
        assertNotNull(response.user)
    }

    @Test
    fun `login failure body is a FastAPI detail envelope - no credentials in it`() {
        // 401 body from the backend: {"detail":"Invalid username or password"}
        val raw = """{"detail":"Invalid username or password"}"""
        val element = Json.parseToJsonElement(raw).jsonObject
        assertTrue(element.containsKey("detail"))
        assertFalse(element.toString().contains("password="))
    }
}

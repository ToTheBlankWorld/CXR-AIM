package org.pilss.mobile

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.repository.pilssJson

class ServerHealthParsingTest {

    private val json = pilssJson

    @Test
    fun `actual backend payload parses`() {
        val raw = """{"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}"""
        val health = json.decodeFromString<ServerHealthResponse>(raw)
        assertEquals("PILSS", health.service)
        assertEquals("online", health.status)
        assertEquals("0.1.0", health.version)
        assertEquals(1, health.protocolVersion)
    }

    @Test
    fun `missing optional version parses with null`() {
        val raw = """{"service":"PILSS","status":"online","protocol_version":1}"""
        val health = json.decodeFromString<ServerHealthResponse>(raw)
        assertNull(health.version)
    }

    @Test
    fun `unexpected fields are tolerated - backend responses may evolve`() {
        val raw = """{"service":"PILSS","status":"online","protocol_version":1,"secrets":"nope"}"""
        val health = json.decodeFromString<ServerHealthResponse>(raw)
        // Identity is guarded by the `service` value check in the repository,
        // not by rejecting unknown fields.
        assertEquals("PILSS", health.service)
    }

    @Test
    fun `protocol version defaults to zero when absent`() {
        val raw = """{"service":"PILSS","status":"online"}"""
        val health = json.decodeFromString<ServerHealthResponse>(raw)
        assertEquals(0, health.protocolVersion)
    }
}

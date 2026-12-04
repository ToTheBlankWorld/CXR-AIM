package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.network.WorkstationAddress

class WorkstationAddressTest {

    // --- host validation ---

    @Test
    fun `private LAN addresses are valid`() {
        assertNull(WorkstationAddress.validateHost("192.168.1.105"))
        assertNull(WorkstationAddress.validateHost("10.0.0.7"))
        assertNull(WorkstationAddress.validateHost("172.16.4.2"))
        assertNull(WorkstationAddress.validateHost("172.31.255.1"))
        assertNull(WorkstationAddress.validateHost("pilss-laptop.local"))
    }

    @Test
    fun `localhost is valid for emulator testing`() {
        assertNull(WorkstationAddress.validateHost("localhost"))
        assertNull(WorkstationAddress.validateHost("127.0.0.1"))
    }

    @Test
    fun `blank and malformed hosts are rejected`() {
        assertNotNull(WorkstationAddress.validateHost(""))
        assertNotNull(WorkstationAddress.validateHost("   "))
        assertNotNull(WorkstationAddress.validateHost("192.168.1.5/wifi"))
        assertNotNull(WorkstationAddress.validateHost("192 168 1 5"))
        assertNotNull(WorkstationAddress.validateHost("bad host!"))
    }

    // --- input sanitizing (users paste URLs) ---

    @Test
    fun `pasted URLs are sanitized to bare hosts`() {
        assertEquals("192.168.1.5", WorkstationAddress.sanitizeHostInput("http://192.168.1.5"))
        assertEquals("192.168.1.5", WorkstationAddress.sanitizeHostInput("https://192.168.1.5:8000"))
        assertEquals("192.168.1.5", WorkstationAddress.sanitizeHostInput("  http://192.168.1.5/  "))
        assertEquals("pilss-laptop", WorkstationAddress.sanitizeHostInput("pilss-laptop"))
        assertNull(WorkstationAddress.sanitizeHostInput("   "))
    }

    // --- port validation ---

    @Test
    fun `valid ports are accepted across the range`() {
        assertNull(WorkstationAddress.validatePort(1))
        assertNull(WorkstationAddress.validatePort(8000))
        assertNull(WorkstationAddress.validatePort(65535))
    }

    @Test
    fun `out of range ports are rejected`() {
        assertNotNull(WorkstationAddress.validatePort(0))
        assertNotNull(WorkstationAddress.validatePort(65536))
        assertNotNull(WorkstationAddress.validatePort(-1))
    }

    @Test
    fun `blank port falls back to the default 8000`() {
        assertEquals(8000, WorkstationAddress.parsePort(""))
        assertEquals(8000, WorkstationAddress.parsePort("  "))
        assertEquals(9001, WorkstationAddress.parsePort("9001"))
        assertNull(WorkstationAddress.parsePort("eight-thousand"))
    }

    // --- base URL construction ---

    @Test
    fun `base URL is well-formed http with trailing slash`() {
        val address = WorkstationAddress(host = "192.168.1.105", port = 8000)
        assertEquals("http://192.168.1.105:8000/", address.baseUrl)
        assertEquals("192.168.1.105:8000", address.hostAndPort)
    }

    @Test
    fun `no hardcoded subnet is assumed`() {
        listOf("192.168.1.105", "10.1.2.3", "172.20.0.9").forEach { host ->
            assertTrue(
                "$host must be constructable",
                WorkstationAddress(host = host, port = 8000).baseUrl.startsWith("http://$host")
            )
        }
    }
}

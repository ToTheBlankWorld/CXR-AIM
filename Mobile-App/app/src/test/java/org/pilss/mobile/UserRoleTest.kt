package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.pilss.mobile.core.model.UserRole

class UserRoleTest {

    @Test
    fun `raw values match the PILSS backend roles exactly`() {
        assertEquals("shooter", UserRole.SHOOTER.raw)
        assertEquals("instructor", UserRole.INSTRUCTOR.raw)
        assertEquals("technician", UserRole.TECHNICIAN.raw)
        assertEquals("developer", UserRole.DEVELOPER.raw)
    }

    @Test
    fun `fromRaw resolves every backend role string`() {
        assertEquals(UserRole.SHOOTER, UserRole.fromRaw("shooter"))
        assertEquals(UserRole.INSTRUCTOR, UserRole.fromRaw("instructor"))
        assertEquals(UserRole.TECHNICIAN, UserRole.fromRaw("technician"))
        assertEquals(UserRole.DEVELOPER, UserRole.fromRaw("developer"))
    }

    @Test
    fun `fromRaw is null for unknown values`() {
        assertNull(UserRole.fromRaw("admin"))
        assertNull(UserRole.fromRaw(""))
        assertNull(UserRole.fromRaw("Shooter")) // backend values are lowercase
    }
}

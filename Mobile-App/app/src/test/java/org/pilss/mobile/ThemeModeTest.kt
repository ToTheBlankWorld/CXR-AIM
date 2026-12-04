package org.pilss.mobile

import org.junit.Assert.assertEquals
import org.junit.Test
import org.pilss.mobile.data.local.resolveInitialThemeMode
import org.pilss.mobile.ui.theme.ThemeMode

class ThemeModeTest {

    @Test
    fun `absent preference defaults to LIGHT, never SYSTEM or DARK`() {
        assertEquals(ThemeMode.LIGHT, resolveInitialThemeMode(null))
    }

    @Test
    fun `explicitly stored modes are honored`() {
        assertEquals(ThemeMode.LIGHT, resolveInitialThemeMode("LIGHT"))
        assertEquals(ThemeMode.DARK, resolveInitialThemeMode("DARK"))
        assertEquals(ThemeMode.SYSTEM, resolveInitialThemeMode("SYSTEM"))
    }

    @Test
    fun `stored names parse case-insensitively`() {
        assertEquals(ThemeMode.LIGHT, resolveInitialThemeMode("light"))
        assertEquals(ThemeMode.DARK, resolveInitialThemeMode("Dark"))
    }

    @Test
    fun `unknown stored value falls back to SYSTEM`() {
        assertEquals(ThemeMode.SYSTEM, resolveInitialThemeMode("AMOLED"))
    }
}

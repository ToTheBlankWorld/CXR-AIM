package org.pilss.mobile.data.local

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.pilss.mobile.ui.theme.ThemeMode

/**
 * Appearance preference (LIGHT / DARK / SYSTEM).
 *
 * Stored in plain SharedPreferences — this is a cosmetic preference, never
 * a credential, so it must NOT live in the Keystore-backed session store.
 * The active value is exposed as a hot [StateFlow] so the activity can
 * recompose immediately when the user toggles the theme.
 */
interface ThemePreferenceStore {
    val mode: StateFlow<ThemeMode>

    fun set(mode: ThemeMode)
}

/**
 * Resolves the startup theme. Absent preference means LIGHT (product
 * default) — never implicit SYSTEM and never implicit DARK. An explicitly
 * stored value (including SYSTEM) is honored as-is; unknown stored values
 * fall back to SYSTEM via [ThemeMode.fromName]. Pure (unit-testable).
 */
internal fun resolveInitialThemeMode(stored: String?): ThemeMode =
    if (stored == null) ThemeMode.LIGHT else ThemeMode.fromName(stored)

class SharedPrefsThemePreferenceStore(context: Context) : ThemePreferenceStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _mode = MutableStateFlow(
        resolveInitialThemeMode(prefs.getString(KEY_MODE, null))
    )

    override val mode: StateFlow<ThemeMode> = _mode.asStateFlow()

    override fun set(mode: ThemeMode) {
        prefs.edit().putString(KEY_MODE, mode.name).apply()
        _mode.value = mode
    }

    private companion object {
        const val PREFS_NAME = "pilss_appearance"
        const val KEY_MODE = "theme_mode"
    }
}

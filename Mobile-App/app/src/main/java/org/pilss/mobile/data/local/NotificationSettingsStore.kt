package org.pilss.mobile.data.local

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.pilss.mobile.ui.notify.NoticeCategory

/**
 * Notification preferences (cosmetic/UX only — plain SharedPreferences,
 * never the session store). Everything defaults to ON; the user can mute
 * visuals per category and sound globally without affecting anything else.
 */
interface NotificationSettingsStore {
    val notificationsEnabled: StateFlow<Boolean>
    val soundEnabled: StateFlow<Boolean>
    fun isCategoryEnabled(category: NoticeCategory): Boolean
    val categoriesVersion: StateFlow<Int>

    fun setNotificationsEnabled(enabled: Boolean)
    fun setSoundEnabled(enabled: Boolean)
    fun setCategoryEnabled(category: NoticeCategory, enabled: Boolean)
}

class SharedPrefsNotificationSettingsStore(context: Context) : NotificationSettingsStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _notificationsEnabled =
        MutableStateFlow(prefs.getBoolean(KEY_MASTER, true))
    override val notificationsEnabled: StateFlow<Boolean> =
        _notificationsEnabled.asStateFlow()

    private val _soundEnabled =
        MutableStateFlow(prefs.getBoolean(KEY_SOUND, true))
    override val soundEnabled: StateFlow<Boolean> =
        _soundEnabled.asStateFlow()

    // Bumped whenever any category flips so observers recompose.
    private val _categoriesVersion = MutableStateFlow(0)
    override val categoriesVersion: StateFlow<Int> =
        _categoriesVersion.asStateFlow()

    override fun isCategoryEnabled(category: NoticeCategory): Boolean =
        prefs.getBoolean(categoryKey(category), true)

    override fun setNotificationsEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_MASTER, enabled).apply()
        _notificationsEnabled.value = enabled
    }

    override fun setSoundEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_SOUND, enabled).apply()
        _soundEnabled.value = enabled
    }

    override fun setCategoryEnabled(category: NoticeCategory, enabled: Boolean) {
        prefs.edit().putBoolean(categoryKey(category), enabled).apply()
        _categoriesVersion.value += 1
    }

    private companion object {
        const val PREFS_NAME = "taris_notifications"
        const val KEY_MASTER = "notifications_enabled"
        const val KEY_SOUND = "notification_sound_enabled"

        fun categoryKey(category: NoticeCategory): String =
            "category_" + category.name.lowercase()
    }
}

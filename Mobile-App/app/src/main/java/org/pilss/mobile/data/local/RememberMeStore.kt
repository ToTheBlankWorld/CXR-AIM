package org.pilss.mobile.data.local

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.pilss.mobile.core.network.WorkstationAddress

/**
 * "Remember me" preferences — NON-SENSITIVE ONLY. Stores whether the user
 * opted in, plus the last username / workstation / login mode for
 * pre-fill. The password is NEVER stored here (nor anywhere else by TARIS
 * itself); Android's own Password Manager handles credentials.
 */
enum class RememberedLoginMode { MANUAL, QR_PAIRED }

interface RememberMeStore {
    val rememberMe: StateFlow<Boolean>
    val lastUsername: StateFlow<String?>
    val lastWorkstation: StateFlow<WorkstationAddress?>
    val lastMode: StateFlow<RememberedLoginMode?>

    fun saveRemembered(username: String, workstation: WorkstationAddress?, mode: RememberedLoginMode?)
    fun clearRemembered()
    fun setRememberMe(enabled: Boolean)
}

class SharedPrefsRememberMeStore(context: Context) : RememberMeStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _rememberMe = MutableStateFlow(prefs.getBoolean(KEY_REMEMBER, false))
    override val rememberMe: StateFlow<Boolean> = _rememberMe.asStateFlow()

    private val _lastUsername = MutableStateFlow(prefs.getString(KEY_USERNAME, null))
    override val lastUsername: StateFlow<String?> = _lastUsername.asStateFlow()

    private val _lastWorkstation = MutableStateFlow(loadWorkstation())
    override val lastWorkstation: StateFlow<WorkstationAddress?> =
        _lastWorkstation.asStateFlow()

    private val _lastMode = MutableStateFlow(
        prefs.getString(KEY_MODE, null)?.let {
            runCatching { RememberedLoginMode.valueOf(it) }.getOrNull()
        }
    )
    override val lastMode: StateFlow<RememberedLoginMode?> = _lastMode.asStateFlow()

    override fun saveRemembered(
        username: String,
        workstation: WorkstationAddress?,
        mode: RememberedLoginMode?
    ) {
        prefs.edit()
            .putBoolean(KEY_REMEMBER, true)
            .putString(KEY_USERNAME, username)
            .putString(KEY_HOST, workstation?.host)
            .putInt(KEY_PORT, workstation?.port ?: -1)
            .putString(KEY_MODE, mode?.name)
            .apply()
        _rememberMe.value = true
        _lastUsername.value = username
        _lastWorkstation.value = workstation
        _lastMode.value = mode
    }

    override fun clearRemembered() {
        prefs.edit()
            .putBoolean(KEY_REMEMBER, false)
            .remove(KEY_USERNAME)
            .remove(KEY_HOST)
            .remove(KEY_PORT)
            .remove(KEY_MODE)
            .apply()
        _rememberMe.value = false
        _lastUsername.value = null
        _lastWorkstation.value = null
        _lastMode.value = null
    }

    override fun setRememberMe(enabled: Boolean) {
        if (enabled) {
            prefs.edit().putBoolean(KEY_REMEMBER, true).apply()
            _rememberMe.value = true
        } else {
            // Disabling forgets the remembered identity immediately.
            clearRemembered()
        }
    }

    private fun loadWorkstation(): WorkstationAddress? {
        val host = prefs.getString(KEY_HOST, null) ?: return null
        val port = prefs.getInt(KEY_PORT, -1)
        if (WorkstationAddress.validateHost(host) != null) return null
        if (WorkstationAddress.validatePort(port) != null) return null
        return WorkstationAddress(host = host, port = port)
    }

    private companion object {
        const val PREFS_NAME = "taris_remember_me"
        const val KEY_REMEMBER = "remember_me"
        const val KEY_USERNAME = "last_username"
        const val KEY_HOST = "last_host"
        const val KEY_PORT = "last_port"
        const val KEY_MODE = "last_mode"
    }
}

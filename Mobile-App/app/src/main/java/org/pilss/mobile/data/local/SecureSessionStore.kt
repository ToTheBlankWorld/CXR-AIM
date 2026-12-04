/**
 * Data layer — local persistence.
 *
 * SecureSessionStore (Stage 4): the ONLY place the authentication token
 * touches disk. Backed by AndroidX Security Crypto (AES256-GCM key held in
 * Android Keystore). There is deliberately NO plaintext fallback: if
 * secure storage cannot be initialized the failure propagates — the app
 * must never silently downgrade token storage.
 *
 * The contract is JVM-testable via fakes; the Keystore implementation
 * itself requires a device.
 */
package org.pilss.mobile.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/** Contract for secure authentication-token storage. */
interface SecureSessionStore {
    /** Persists the opaque bearer token; replaces any previous value. */
    fun saveToken(token: String)

    /** The stored token, or null when no valid session exists locally. */
    fun loadToken(): String?

    /** Securely removes the token (logout / session expiry). */
    fun clearToken()
}

/** Android Keystore-backed implementation (EncryptedSharedPreferences). */
class KeystoreSecureSessionStore(context: Context) : SecureSessionStore {

    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context,
            FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    override fun saveToken(token: String) {
        prefs.edit().putString(KEY_TOKEN, token).apply()
    }

    override fun loadToken(): String? = prefs.getString(KEY_TOKEN, null)

    override fun clearToken() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val FILE_NAME = "pilss_secure_session"
        const val KEY_TOKEN = "bearer_token"
    }
}

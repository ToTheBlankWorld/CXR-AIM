/**
 * Data layer — local persistence.
 *
 * Stage 2 stored the last manually entered workstation host/port. Stage 3
 * adds pairing state and the local device identity. NOTHING SECRET is
 * stored here (no tokens, no credentials — the pairing token is dropped
 * the moment pairing completes). Stage 4 introduces Keystore-backed
 * storage for real credentials; these interfaces are that future seam.
 */
package org.pilss.mobile.data.local

import android.content.Context
import org.pilss.mobile.core.network.WorkstationAddress
import java.util.UUID

/** Non-secret workstation configuration storage (Stage 2 manual flow). */
interface WorkstationConfigStore {
    /** Last saved address, or null if none was saved yet. */
    fun load(): WorkstationAddress?

    fun save(address: WorkstationAddress)

    fun clear()
}

/** SharedPreferences-backed implementation (host/port only). */
class SharedPrefsWorkstationConfigStore(context: Context) : WorkstationConfigStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun load(): WorkstationAddress? {
        val host = prefs.getString(KEY_HOST, null) ?: return null
        val port = prefs.getInt(KEY_PORT, WorkstationAddress.DEFAULT_PORT)
        if (WorkstationAddress.validateHost(host) != null) return null
        if (WorkstationAddress.validatePort(port) != null) return null
        return WorkstationAddress(host = host, port = port)
    }

    override fun save(address: WorkstationAddress) {
        prefs.edit()
            .putString(KEY_HOST, address.host)
            .putInt(KEY_PORT, address.port)
            .apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val PREFS_NAME = "pilss_workstation_config"
        const val KEY_HOST = "workstation_host"
        const val KEY_PORT = "workstation_port"
    }
}

/**
 * Locally persisted pairing state. The device id is a random installation
 * UUID — never an IMEI/serial/phone number, and not a credential.
 */
data class PairedWorkstation(
    val host: String,
    val port: Int,
    val deviceId: String,
    val pairedAtEpochMs: Long,
    val protocolVersion: Int
)

interface PairingStore {
    fun loadPaired(): PairedWorkstation?

    fun savePaired(paired: PairedWorkstation)

    fun clearPaired()

    /**
     * pairing_id of the last successfully consumed QR (replay guard).
     * Pairing ids are globally unique, so this entry stays valid across
     * unpair and identity resets — a consumed session can never be reused,
     * and rescanning it is reported locally without a network round-trip.
     * Deliberately NOT cleared by [clearPaired].
     */
    fun loadLastConsumedPairingId(): String?

    fun saveLastConsumedPairingId(pairingId: String)
}

class SharedPrefsPairingStore(context: Context) : PairingStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun loadPaired(): PairedWorkstation? {
        val host = prefs.getString(KEY_HOST, null) ?: return null
        val port = prefs.getInt(KEY_PORT, -1)
        val deviceId = prefs.getString(KEY_DEVICE_ID, null) ?: return null
        if (WorkstationAddress.validateHost(host) != null) return null
        if (WorkstationAddress.validatePort(port) != null) return null
        return PairedWorkstation(
            host = host,
            port = port,
            deviceId = deviceId,
            pairedAtEpochMs = prefs.getLong(KEY_PAIRED_AT, 0L),
            protocolVersion = prefs.getInt(KEY_PROTOCOL, 1)
        )
    }

    override fun savePaired(paired: PairedWorkstation) {
        prefs.edit()
            .putString(KEY_HOST, paired.host)
            .putInt(KEY_PORT, paired.port)
            .putString(KEY_DEVICE_ID, paired.deviceId)
            .putLong(KEY_PAIRED_AT, paired.pairedAtEpochMs)
            .putInt(KEY_PROTOCOL, paired.protocolVersion)
            .apply()
    }

    override fun clearPaired() {
        // Explicit key removal (NOT clear()): the consumed-QR replay guard
        // must survive unpair — a consumed session stays consumed.
        prefs.edit()
            .remove(KEY_HOST)
            .remove(KEY_PORT)
            .remove(KEY_DEVICE_ID)
            .remove(KEY_PAIRED_AT)
            .remove(KEY_PROTOCOL)
            .apply()
    }

    override fun loadLastConsumedPairingId(): String? =
        prefs.getString(KEY_LAST_CONSUMED_PAIRING_ID, null)

    override fun saveLastConsumedPairingId(pairingId: String) {
        prefs.edit().putString(KEY_LAST_CONSUMED_PAIRING_ID, pairingId).apply()
    }

    private companion object {
        const val PREFS_NAME = "pilss_pairing_state"
        const val KEY_HOST = "paired_host"
        const val KEY_PORT = "paired_port"
        const val KEY_DEVICE_ID = "paired_device_id"
        const val KEY_PAIRED_AT = "paired_at"
        const val KEY_PROTOCOL = "paired_protocol"
        const val KEY_LAST_CONSUMED_PAIRING_ID = "last_consumed_pairing_id"
    }
}

/** Stable per-installation device identity (random UUID, persisted). */
interface DeviceIdentityStore {
    fun getOrCreateDeviceId(): String

    /**
     * Discards the current identity (Stage 5 revocation flow). After a
     * server-side revocation the old device_id is permanently rejected at
     * pairing, so "return to connect" must start with a FRESH identity and
     * an explicit new QR — revocation is never silently bypassed.
     */
    fun reset()
}

class SharedPrefsDeviceIdentityStore(context: Context) : DeviceIdentityStore {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun getOrCreateDeviceId(): String {
        prefs.getString(KEY_DEVICE_ID, null)?.let { return it }
        val deviceId = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_DEVICE_ID, deviceId).apply()
        return deviceId
    }

    override fun reset() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val PREFS_NAME = "pilss_device_identity"
        const val KEY_DEVICE_ID = "installation_device_id"
    }
}

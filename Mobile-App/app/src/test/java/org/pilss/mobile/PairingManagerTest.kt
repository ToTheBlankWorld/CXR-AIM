package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.dto.PairingCompleteResponse
import org.pilss.mobile.data.dto.PairingServerInfo
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.domain.pairing.PairingQrError
import org.pilss.mobile.domain.pairing.PairingQrValidation
import org.pilss.mobile.domain.pairing.parsePairingQr

private const val FUTURE_ISO = "2099-01-01T12:00:00Z"
private const val PAST_ISO = "2020-01-01T12:00:00Z"

private fun validQr(
    host: String = "192.168.1.105",
    port: Int = 8000,
    expiresAt: String = FUTURE_ISO,
    token: String = "pairing-token-value-0123456789",
    pairingId: String = "abc12345"
): String = """
    {"type":"PILSS_PAIRING","protocol_version":1,"host":"$host","port":$port,
     "pairing_id":"$pairingId","pairing_token":"$token","expires_at":"$expiresAt"}
""".trimIndent()

class PairingQrValidationTest {

    private val now = 1_700_000_000_000L

    @Test
    fun `valid payload parses with address`() {
        val result = parsePairingQr(validQr(), now)
        assertTrue(result is PairingQrValidation.Valid)
        result as PairingQrValidation.Valid
        assertEquals("192.168.1.105", result.address.host)
        assertEquals(8000, result.address.port)
        assertEquals("abc12345", result.payload.pairingId)
    }

    @Test
    fun `malformed json is rejected as MALFORMED`() {
        listOf("not json at all", "{\"type\":", "[]").forEach { raw ->
            val result = parsePairingQr(raw, now)
            assertEquals(PairingQrError.MALFORMED, (result as PairingQrValidation.Invalid).error)
        }
    }

    @Test
    fun `missing fields are rejected as MALFORMED`() {
        val raw = """{"type":"PILSS_PAIRING","protocol_version":1}"""
        val result = parsePairingQr(raw, now)
        assertEquals(PairingQrError.MALFORMED, (result as PairingQrValidation.Invalid).error)
    }

    @Test
    fun `unknown payload type is rejected`() {
        val raw = validQr().replace("PILSS_PAIRING", "SOMETHING_ELSE")
        val result = parsePairingQr(raw, now)
        assertEquals(PairingQrError.WRONG_TYPE, (result as PairingQrValidation.Invalid).error)
    }

    @Test
    fun `future protocol version is rejected`() {
        val raw = validQr().replace("\"protocol_version\":1", "\"protocol_version\":2")
        val result = parsePairingQr(raw, now)
        assertEquals(PairingQrError.UNSUPPORTED_VERSION, (result as PairingQrValidation.Invalid).error)
    }

    @Test
    fun `invalid host and port are rejected`() {
        val badHost = parsePairingQr(validQr(host = "bad host!"), now)
        assertEquals(PairingQrError.INVALID_ENDPOINT, (badHost as PairingQrValidation.Invalid).error)

        val badPort = parsePairingQr(validQr(port = 70000), now)
        assertEquals(PairingQrError.INVALID_ENDPOINT, (badPort as PairingQrValidation.Invalid).error)
    }

    @Test
    fun `past expiry is rejected as EXPIRED`() {
        val result = parsePairingQr(validQr(expiresAt = PAST_ISO), now)
        assertEquals(PairingQrError.EXPIRED, (result as PairingQrValidation.Invalid).error)
    }

    @Test
    fun `boundary expiry equal to now is expired`() {
        val result = parsePairingQr(validQr(expiresAt = "2023-11-14T22:13:20Z"), now)
        assertEquals(PairingQrError.EXPIRED, (result as PairingQrValidation.Invalid).error)
    }
}

/** Fake pairing store for JVM tests (SharedPreferences needs a device). */
private class InMemoryPairingStore : PairingStore {
    var saved: PairedWorkstation? = null
    var lastConsumed: String? = null
    override fun loadPaired(): PairedWorkstation? = saved
    override fun savePaired(paired: PairedWorkstation) {
        saved = paired
    }

    override fun clearPaired() {
        saved = null
    }

    override fun loadLastConsumedPairingId(): String? = lastConsumed
    override fun saveLastConsumedPairingId(pairingId: String) {
        lastConsumed = pairingId
    }
}

private class FakeDeviceIdentity : org.pilss.mobile.data.local.DeviceIdentityStore {
    val requested = mutableSetOf<String>()
    var resetCount = 0
    override fun getOrCreateDeviceId(): String {
        val id = "device-identity-0001"
        requested.add(id)
        return id
    }

    override fun reset() {
        resetCount += 1
    }
}

private class FakePairingRepository : PairingRepository {
    var calls = 0
    var outcome: PilssResult<PairingCompleteResponse> = PilssResult.Success(
        PairingCompleteResponse(
            status = "paired",
            deviceId = "device-identity-0001",
            server = PairingServerInfo("192.168.1.105", 8000),
            protocolVersion = 1
        )
    )
    var lastRequest: PairingCompleteRequest? = null

    override suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse> {
        calls += 1
        lastRequest = request
        return outcome
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class PairingManagerTest {

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    private fun manager(
        repo: FakePairingRepository = FakePairingRepository(),
        store: InMemoryPairingStore = InMemoryPairingStore()
    ): Triple<PairingManager, FakePairingRepository, InMemoryPairingStore> {
        val manager = PairingManager(
            pairingRepository = repo,
            pairingStore = store,
            deviceIdentityStore = FakeDeviceIdentity(),
            scope = testScope()
        )
        return Triple(manager, repo, store)
    }

    @Test
    fun `successful pairing persists paired state`() = runTest {
        val (manager, repo, store) = manager()
        manager.pairFromQr(validQr())

        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        assertNotNull(manager.paired.value)
        assertEquals("192.168.1.105", manager.paired.value?.host)
        assertNotNull(store.saved)
        assertEquals("abc12345", repo.lastRequest?.pairingId)
        // The pairing token is forwarded exactly once and never persisted.
        assertTrue(repo.lastRequest?.pairingToken?.startsWith("pairing-token") == true)
    }

    @Test
    fun `malformed qr never reaches the repository`() = runTest {
        val (manager, repo, store) = manager()
        manager.pairFromQr("this is not json")

        assertEquals(PairingAttempt.QR_MALFORMED, manager.attempt.value)
        assertEquals(0, repo.calls)
        assertNull(store.saved)
    }

    @Test
    fun `expired qr is rejected locally before any network call`() = runTest {
        val (manager, repo, _) = manager()
        manager.pairFromQr(validQr(expiresAt = PAST_ISO))

        assertEquals(PairingAttempt.QR_EXPIRED, manager.attempt.value)
        assertEquals(0, repo.calls)
    }

    @Test
    fun `server rejection maps to REJECTED_BY_SERVER and does not persist`() = runTest {
        val (manager, repo, store) = manager()
        repo.outcome = PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "HTTP 400"))
        manager.pairFromQr(validQr())

        assertEquals(PairingAttempt.REJECTED_BY_SERVER, manager.attempt.value)
        assertNull(store.saved)
        assertNull(manager.paired.value)
    }

    @Test
    fun `timeout maps to TIMEOUT state`() = runTest {
        val (manager, _, _) = manager()
        val repo = FakePairingRepository()
        repo.outcome = PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        val m = PairingManager(repo, InMemoryPairingStore(), FakeDeviceIdentity(), testScope())
        m.pairFromQr(validQr())

        assertEquals(PairingAttempt.TIMEOUT, m.attempt.value)
    }

    @Test
    fun `forbidden maps to DEVICE_LIMIT`() = runTest {
        val repo = FakePairingRepository()
        repo.outcome = PilssResult.Failure(PilssError(PilssErrorKind.FORBIDDEN, "HTTP 403"))
        val m = PairingManager(repo, InMemoryPairingStore(), FakeDeviceIdentity(), testScope())
        m.pairFromQr(validQr())

        assertEquals(PairingAttempt.DEVICE_LIMIT, m.attempt.value)
    }

    @Test
    fun `server unavailable maps to SERVER_ERROR`() = runTest {
        val repo = FakePairingRepository()
        repo.outcome = PilssResult.Failure(PilssError(PilssErrorKind.SERVER_UNAVAILABLE, "HTTP 500"))
        val m = PairingManager(repo, InMemoryPairingStore(), FakeDeviceIdentity(), testScope())
        m.pairFromQr(validQr())

        assertEquals(PairingAttempt.SERVER_ERROR, m.attempt.value)
    }

    @Test
    fun `unpair clears local state`() = runTest {
        val (manager, _, store) = manager()
        manager.pairFromQr(validQr())
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)

        manager.unpair()

        assertNull(manager.paired.value)
        assertNull(store.saved)
        assertEquals(PairingAttempt.IDLE, manager.attempt.value)
    }

    @Test
    fun `resetAttempt clears the outcome without touching pairing`() = runTest {
        val (manager, _, store) = manager()
        manager.pairFromQr(validQr())
        manager.resetAttempt()

        assertEquals(PairingAttempt.IDLE, manager.attempt.value)
        assertNotNull(store.saved)
    }

    @Test
    fun `a settled attempt does not linger into the next scanner visit`() = runTest {
        // First visit ends terminal (the scanner auto-pops on settle).
        val (manager, repo, store) = manager()
        manager.pairFromQr(validQr())
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)

        // Second visit entry clears the stale outcome (no auto-pop without
        // a fresh scan) while the pairing itself is untouched.
        manager.resetAttempt()
        assertEquals(PairingAttempt.IDLE, manager.attempt.value)
        assertNotNull(store.saved)

        // A fresh scan during the new visit still settles normally.
        manager.pairFromQr(validQr(pairingId = "zxcvbnm98765432"))
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        assertEquals(2, repo.calls)
    }

    @Test
    fun `rescanning a consumed qr reports ALREADY_USED without network`() = runTest {
        val (manager, repo, store) = manager()
        manager.pairFromQr(validQr())
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        assertEquals(1, repo.calls)
        assertEquals("abc12345", store.lastConsumed)

        manager.pairFromQr(validQr())

        assertEquals(PairingAttempt.QR_ALREADY_USED, manager.attempt.value)
        assertEquals(1, repo.calls)
    }

    @Test
    fun `a fresh qr still pairs after a consumed one`() = runTest {
        val (manager, repo, _) = manager()
        manager.pairFromQr(validQr())
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)

        manager.pairFromQr(validQr(pairingId = "zxcvbnm98765432"))

        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        assertEquals(2, repo.calls)
        assertEquals("zxcvbnm98765432", repo.lastRequest?.pairingId)
    }

    @Test
    fun `replay guard survives unpair and new manager instances`() = runTest {
        val store = InMemoryPairingStore()
        val (manager, repo, _) = manager(store = store)
        manager.pairFromQr(validQr())
        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        manager.unpair()

        // Same store, new manager instance (process-restart scenario).
        val second = PairingManager(repo, store, FakeDeviceIdentity(), testScope())
        second.pairFromQr(validQr())

        assertEquals(PairingAttempt.QR_ALREADY_USED, second.attempt.value)
        assertEquals(1, repo.calls)
    }

    @Test
    fun `unpair with resetIdentity regenerates identity after rejection`() = runTest {
        val identity = FakeDeviceIdentity()
        val repo = FakePairingRepository()
        repo.outcome = PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "HTTP 400"))
        val rejected = PairingManager(repo, InMemoryPairingStore(), identity, testScope())
        rejected.pairFromQr(validQr())
        assertEquals(PairingAttempt.REJECTED_BY_SERVER, rejected.attempt.value)

        // Recovery path offered by the Connect screen after rejection.
        rejected.unpair(resetIdentity = true)

        assertEquals(1, identity.resetCount)
        assertEquals(PairingAttempt.IDLE, rejected.attempt.value)
        assertNull(rejected.paired.value)
    }
}

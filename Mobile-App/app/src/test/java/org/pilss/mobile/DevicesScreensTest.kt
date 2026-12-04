package org.pilss.mobile

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AuditLogDto
import org.pilss.mobile.data.dto.MobileDeviceDto
import org.pilss.mobile.data.dto.MobileDeviceListDto
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.domain.developer.AuditDataSource
import org.pilss.mobile.domain.developer.DevicesDataSource
import org.pilss.mobile.ui.screens.AuditViewModel
import org.pilss.mobile.ui.screens.DeviceSummary
import org.pilss.mobile.ui.screens.DevicesViewModel

private val PAIRED = PairedWorkstation("192.168.1.105", 8000, "device-identity-0001", 0L, 1)

private class ScriptedPairingStore : PairingStore {
    override fun loadPaired(): PairedWorkstation? = PAIRED
    override fun savePaired(paired: PairedWorkstation) = Unit
    override fun clearPaired() = Unit
    override fun loadLastConsumedPairingId(): String? = null
    override fun saveLastConsumedPairingId(pairingId: String) = Unit
}

private class FakeDevicesDataSource(
    var outcome: PilssResult<MobileDeviceListDto>
) : DevicesDataSource {
    var revokeOutcome: PilssResult<Unit> = PilssResult.Success(Unit)
    var revokeCalls = 0

    override suspend fun devices(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<MobileDeviceListDto> = outcome

    override suspend fun revoke(
        address: WorkstationAddress,
        deviceId: String
    ): PilssResult<Unit> {
        revokeCalls += 1
        return revokeOutcome
    }
}

private class FakeAuditDataSource(
    var outcome: PilssResult<List<AuditLogDto>>
) : AuditDataSource {
    override suspend fun auditLogs(
        address: WorkstationAddress,
        limit: Int
    ): PilssResult<List<AuditLogDto>> = outcome
}

/** Devices fake whose response stays in flight until [release] completes. */
private class GatedDevicesDataSource : DevicesDataSource {
    val started = CompletableDeferred<Unit>()
    val release = CompletableDeferred<Unit>()

    override suspend fun devices(
        address: WorkstationAddress,
        limit: Int,
        offset: Int
    ): PilssResult<MobileDeviceListDto> {
        started.complete(Unit)
        release.await()
        return PilssResult.Success(deviceList("dev-a"))
    }

    override suspend fun revoke(
        address: WorkstationAddress,
        deviceId: String
    ): PilssResult<Unit> = PilssResult.Success(Unit)
}

private fun deviceDto(id: String, status: String = "active") = MobileDeviceDto(
    deviceId = id,
    displayName = null,
    platform = "android",
    appVersion = "0.6.0-stage6",
    status = status,
    pairedAt = "2026-10-05T18:11:55",
    lastSeenAt = "2026-10-05T18:14:24",
    lastIp = "10.37.132.221",
    revokedAt = null,
    revokedBy = null
)

private fun deviceList(vararg ids: String) = MobileDeviceListDto(
    devices = ids.map { deviceDto(it) },
    total = ids.size,
    limit = 200,
    offset = 0,
    staleAfterMinutes = 2,
    maxActiveDevices = 0
)

@OptIn(ExperimentalCoroutinesApi::class)
class DevicesScreensTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    // --- DevicesViewModel ---

    @Test
    fun `devices success populates the registry`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(deviceList("dev-a", "dev-b"))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(2, vm.uiState.value.devices.size)
        assertNull(vm.uiState.value.errorMessage)
    }

    @Test
    fun `devices empty list is a valid empty state not an error`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(deviceList())),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertTrue(vm.uiState.value.devices.isEmpty())
        assertNull(vm.uiState.value.errorMessage)
    }

    @Test
    fun `devices 401 means session expired`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "Your session has expired. Please sign in again.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `devices 403 means no permission`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Failure(PilssError(PilssErrorKind.FORBIDDEN))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "You do not have permission to view the mobile device registry.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `devices 500 is a server error not an empty registry`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Failure(PilssError(PilssErrorKind.SERVER_UNAVAILABLE))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "Unable to load the mobile device registry right now.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `devices unreachable workstation is reported as network`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "Unable to reach TARIS workstation.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `devices revoke success shows notice and reloads`() = runTest {
        val source = FakeDevicesDataSource(PilssResult.Success(deviceList("dev-a")))
        val vm = DevicesViewModel(source, ScriptedPairingStore())
        vm.revoke("dev-a")
        advanceUntilIdle()

        assertEquals(1, source.revokeCalls)
        assertEquals(
            "DEVICE REVOKED — its sessions were terminated",
            vm.notice.value
        )
    }

    // --- AuditViewModel ---

    @Test
    fun `audit success populates entries`() = runTest {
        val entries = listOf(
            AuditLogDto(id = "1", username = "cxrjhaan", action = "LOGIN_SUCCESS", detail = null, ipAddress = "127.0.0.1", createdAt = "2026-10-05T17:55:53"),
            AuditLogDto(id = "2", username = null, action = "DEVICE_PAIRED", detail = "device_id=dev-a", ipAddress = "192.168.1.6", createdAt = "2026-10-05T17:31:45")
        )
        val vm = AuditViewModel(
            FakeAuditDataSource(PilssResult.Success(entries)),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(2, vm.uiState.value.entries.size)
        assertNull(vm.uiState.value.errorMessage)
    }

    @Test
    fun `audit empty list is a valid empty state not an error`() = runTest {
        val vm = AuditViewModel(
            FakeAuditDataSource(PilssResult.Success(emptyList())),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertTrue(vm.uiState.value.entries.isEmpty())
        assertNull(vm.uiState.value.errorMessage)
    }

    @Test
    fun `audit 401 means session expired`() = runTest {
        val vm = AuditViewModel(
            FakeAuditDataSource(PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "Your session has expired. Please sign in again.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `audit 403 means no permission`() = runTest {
        val vm = AuditViewModel(
            FakeAuditDataSource(PilssResult.Failure(PilssError(PilssErrorKind.FORBIDDEN))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "You do not have permission to view the audit log.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `audit 500 is a server error`() = runTest {
        val vm = AuditViewModel(
            FakeAuditDataSource(PilssResult.Failure(PilssError(PilssErrorKind.SERVER_UNAVAILABLE))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(
            "Unable to load the audit log right now.",
            vm.uiState.value.errorMessage
        )
    }

    // --- device home summary (Stage 4-J) ---

    @Test
    fun `device summary derives active count and total from the response`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(deviceList("dev-a", "dev-b"))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(DeviceSummary(activeCount = 2, total = 2), vm.uiState.value.summary)
    }

    @Test
    fun `device summary counts only the backend-active status`() = runTest {
        val mixed = MobileDeviceListDto(
            devices = listOf(
                deviceDto("dev-a", "active"),
                deviceDto("dev-b", "revoked"),
                deviceDto("dev-c", "inactive")
            ),
            total = 3,
            limit = 200,
            offset = 0,
            staleAfterMinutes = 2,
            maxActiveDevices = 0
        )
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(mixed)),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(DeviceSummary(activeCount = 1, total = 3), vm.uiState.value.summary)
    }

    @Test
    fun `device summary active count is unavailable when the page is truncated`() = runTest {
        val page = deviceList("dev-a").copy(total = 300)
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(page)),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(DeviceSummary(activeCount = null, total = 300), vm.uiState.value.summary)
    }

    @Test
    fun `empty registry derives a zero summary not an error`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Success(deviceList())),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertEquals(DeviceSummary(activeCount = 0, total = 0), vm.uiState.value.summary)
        assertNull(vm.uiState.value.errorMessage)
    }

    @Test
    fun `device summary reports loading until the request completes`() = runTest {
        val source = GatedDevicesDataSource()
        val vm = DevicesViewModel(source, ScriptedPairingStore())
        vm.load()
        runCurrent()

        assertTrue(vm.uiState.value.loading)
        assertNull(vm.uiState.value.summary)

        source.release.complete(Unit)
        advanceUntilIdle()

        assertFalse(vm.uiState.value.loading)
        assertEquals(DeviceSummary(activeCount = 1, total = 1), vm.uiState.value.summary)
    }

    @Test
    fun `failed device load leaves no summary until retry recovers it`() = runTest {
        val source = FakeDevicesDataSource(
            PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
        )
        val vm = DevicesViewModel(source, ScriptedPairingStore())
        vm.load()
        advanceUntilIdle()

        assertNull(vm.uiState.value.summary)

        source.outcome = PilssResult.Success(deviceList("dev-a"))
        vm.load()
        advanceUntilIdle()

        assertNull(vm.uiState.value.errorMessage)
        assertEquals(DeviceSummary(activeCount = 1, total = 1), vm.uiState.value.summary)
    }

    @Test
    fun `forbidden registry response leaves no device data or summary`() = runTest {
        val vm = DevicesViewModel(
            FakeDevicesDataSource(PilssResult.Failure(PilssError(PilssErrorKind.FORBIDDEN))),
            ScriptedPairingStore()
        )
        vm.load()
        advanceUntilIdle()

        assertTrue(vm.uiState.value.devices.isEmpty())
        assertNull(vm.uiState.value.summary)
        assertEquals(
            "You do not have permission to view the mobile device registry.",
            vm.uiState.value.errorMessage
        )
    }

    @Test
    fun `failed reload after a successful load leaves no stale device data`() = runTest {
        val source = FakeDevicesDataSource(PilssResult.Success(deviceList("dev-a")))
        val vm = DevicesViewModel(source, ScriptedPairingStore())
        vm.load()
        advanceUntilIdle()
        assertEquals(1, vm.uiState.value.devices.size)
        assertEquals(DeviceSummary(activeCount = 1, total = 1), vm.uiState.value.summary)

        // The shell-scoped VM is shared by the developer home summary and the
        // registry tab: a failed reload must not keep the previous success's
        // rows around as if they were current.
        source.outcome = PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
        vm.load()
        advanceUntilIdle()

        assertTrue(
            "stale device rows must be cleared when a reload fails",
            vm.uiState.value.devices.isEmpty()
        )
        assertNull(vm.uiState.value.summary)
        assertEquals("Unable to reach TARIS workstation.", vm.uiState.value.errorMessage)
    }
}

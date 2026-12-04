package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.data.dto.AuthUserResponse
import org.pilss.mobile.data.dto.MobileHeartbeatRequest
import org.pilss.mobile.data.dto.MobileHeartbeatResponse
import org.pilss.mobile.data.dto.MobileLoginRequest
import org.pilss.mobile.data.dto.MobileLoginResponse
import org.pilss.mobile.data.dto.MobileManualLoginRequest
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.dto.PairingCompleteResponse
import org.pilss.mobile.data.dto.PairingServerInfo
import org.pilss.mobile.data.dto.ServerHealthResponse
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.NotificationSettingsStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.ConnectionRepository
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState
import org.pilss.mobile.domain.auth.HeartbeatManager
import org.pilss.mobile.domain.auth.LoginMode
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingAttempt
import org.pilss.mobile.domain.pairing.PairingManager
import org.pilss.mobile.ui.notify.AppNotice
import org.pilss.mobile.ui.notify.AppNotificationManager
import org.pilss.mobile.ui.notify.NoticeCategory
import org.pilss.mobile.ui.notify.NoticeSeverity
import org.pilss.mobile.ui.notify.SoundPlayer
import org.pilss.mobile.ui.notify.SystemPoster

private val NOTICE_ADDR = WorkstationAddress("192.168.1.105", 8000)

private const val NOTICE_QR = (
    "{\"type\":\"PILSS_PAIRING\",\"protocol_version\":1," +
        "\"host\":\"192.168.1.105\",\"port\":8000," +
        "\"pairing_id\":\"noticepair01\",\"pairing_token\":\"notice-token-value-0123456789\"," +
        "\"expires_at\":\"2099-01-01T12:00:00Z\"}"
    )

private class NoticeFakePairingRepository(
    var outcome: PilssResult<PairingCompleteResponse> = PilssResult.Success(
        PairingCompleteResponse(
            status = "paired",
            deviceId = "notice-device-1",
            server = PairingServerInfo("192.168.1.105", 8000),
            protocolVersion = 1
        )
    )
) : PairingRepository {
    override suspend fun complete(
        address: WorkstationAddress,
        request: PairingCompleteRequest
    ): PilssResult<PairingCompleteResponse> = outcome
}

private class NoticeFakePairingStore : PairingStore {
    var paired: PairedWorkstation? = null
    var consumed: String? = null
    override fun loadPaired(): PairedWorkstation? = paired
    override fun savePaired(paired: PairedWorkstation) {
        this.paired = paired
    }

    override fun clearPaired() {
        paired = null
    }

    override fun loadLastConsumedPairingId(): String? = consumed
    override fun saveLastConsumedPairingId(pairingId: String) {
        consumed = pairingId
    }
}

private class NoticeFakeIdentity : DeviceIdentityStore {
    override fun getOrCreateDeviceId(): String = "notice-install-id"
    override fun reset() = Unit
}

private class NoticeFakeSound : SoundPlayer {
    val played = mutableListOf<NoticeSeverity>()
    var allowed = true
    override fun play(severity: NoticeSeverity) {
        played.add(severity)
    }

    override fun deviceAllowsSound(): Boolean = allowed
    override fun release() = Unit
}

private class NoticeFakePoster : SystemPoster {
    val posted = mutableListOf<AppNotice>()
    var grant = false
    override fun canPost(): Boolean = grant
    override fun post(notice: AppNotice) {
        posted.add(notice)
    }
}

private class NoticeFakeSettings(
    var master: Boolean = true,
    var sound: Boolean = true,
    var blocked: Set<NoticeCategory> = emptySet()
) : NotificationSettingsStore {
    private val masterFlow = kotlinx.coroutines.flow.MutableStateFlow(master)
    private val soundFlow = kotlinx.coroutines.flow.MutableStateFlow(sound)
    private val versionFlow = kotlinx.coroutines.flow.MutableStateFlow(0)
    override val notificationsEnabled = masterFlow
    override val soundEnabled = soundFlow
    override val categoriesVersion = versionFlow
    override fun isCategoryEnabled(category: NoticeCategory): Boolean =
        master && category !in blocked

    override fun setNotificationsEnabled(enabled: Boolean) {
        master = enabled
        masterFlow.value = enabled
    }

    override fun setSoundEnabled(enabled: Boolean) {
        sound = enabled
        soundFlow.value = enabled
    }

    override fun setCategoryEnabled(category: NoticeCategory, enabled: Boolean) {
        if (enabled) blocked -= category else blocked += category
        versionFlow.value += 1
    }
}

private fun noticeManager(
    settings: NoticeFakeSettings = NoticeFakeSettings(),
    sound: NoticeFakeSound = NoticeFakeSound(),
    poster: NoticeFakePoster = NoticeFakePoster()
) = AppNotificationManager(settings, sound, poster)

@OptIn(ExperimentalCoroutinesApi::class)
class NoticeFlowTest {

    private val testDispatcher = StandardTestDispatcher()

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun testScope() = CoroutineScope(UnconfinedTestDispatcher())

    // --- manager gating ---

    @Test
    fun `master switch suppresses banner sound and system post`() = runTest {
        val settings = NoticeFakeSettings(master = false)
        val sound = NoticeFakeSound()
        val poster = NoticeFakePoster()
        val manager = noticeManager(settings, sound, poster)

        manager.notify(NoticeSeverity.ERROR, "Login failed", "Invalid username or password.", NoticeCategory.LOGIN_SECURITY, system = true)
        // Flush the manager's Main-immediate scope.
        testDispatcher.scheduler.advanceUntilIdle()

        assertNull(manager.current.value)
        assertTrue(sound.played.isEmpty())
        assertTrue(poster.posted.isEmpty())
    }

    @Test
    fun `disabled category suppresses only that category`() = runTest {
        val settings = NoticeFakeSettings(blocked = setOf(NoticeCategory.CONNECTION))
        val manager = noticeManager(settings)
        manager.notify(NoticeSeverity.WARNING, "Lost", "x", NoticeCategory.CONNECTION)
        manager.notify(NoticeSeverity.SUCCESS, "Kept", "y", NoticeCategory.LOGIN_SECURITY)
        testDispatcher.scheduler.advanceUntilIdle()

        assertEquals("Kept", manager.current.value?.title)
    }

    @Test
    fun `sound off still shows the banner`() = runTest {
        val sound = NoticeFakeSound()
        val manager = noticeManager(NoticeFakeSettings(sound = false), sound)
        manager.notify(NoticeSeverity.SUCCESS, "Paired", "ok", NoticeCategory.LOGIN_SECURITY)
        testDispatcher.scheduler.advanceUntilIdle()

        assertEquals("Paired", manager.current.value?.title)
        assertTrue(sound.played.isEmpty())
    }

    @Test
    fun `dismiss advances the queue`() = runTest {
        val manager = noticeManager()
        manager.notify(NoticeSeverity.INFO, "First", "1", NoticeCategory.SYSTEM)
        manager.notify(NoticeSeverity.INFO, "Second", "2", NoticeCategory.SYSTEM)
        testDispatcher.scheduler.advanceUntilIdle()
        assertEquals("First", manager.current.value?.title)

        manager.dismissCurrent()
        testDispatcher.scheduler.advanceUntilIdle()
        assertEquals("Second", manager.current.value?.title)

        manager.dismissCurrent()
        testDispatcher.scheduler.advanceUntilIdle()
        assertNull(manager.current.value)
    }

    @Test
    fun `system post requires the flag`() = runTest {
        val poster = NoticeFakePoster()
        val manager = noticeManager(poster = poster)
        manager.notify(NoticeSeverity.SUCCESS, "Login successful", "hi", NoticeCategory.LOGIN_SECURITY, system = false)
        manager.notify(NoticeSeverity.ERROR, "Device revoked", "gone", NoticeCategory.LOGIN_SECURITY, system = true)
        testDispatcher.scheduler.advanceUntilIdle()

        assertEquals(1, poster.posted.size)
        assertEquals("Device revoked", poster.posted[0].title)
    }

    // --- pairing notices ---

    private fun pairingManager(
        repo: NoticeFakePairingRepository = NoticeFakePairingRepository(),
        store: NoticeFakePairingStore = NoticeFakePairingStore(),
        notices: MutableList<AppNotice> = mutableListOf()
    ) = PairingManager(repo, store, NoticeFakeIdentity(), testScope(), { notices.add(it) })

    @Test
    fun `successful pairing emits a success notice`() = runTest {
        val seen = mutableListOf<AppNotice>()
        val manager = pairingManager(notices = seen)
        manager.pairFromQr(NOTICE_QR)

        assertEquals(PairingAttempt.PAIRED, manager.attempt.value)
        assertEquals(1, seen.size)
        assertEquals(NoticeSeverity.SUCCESS, seen[0].severity)
    }

    @Test
    fun `rejected pairing emits an error notice`() = runTest {
        val repo = NoticeFakePairingRepository(
            outcome = PilssResult.Failure(PilssError(PilssErrorKind.HTTP_ERROR, "HTTP 400"))
        )
        val seen = mutableListOf<AppNotice>()
        val manager = pairingManager(repo, notices = seen)
        manager.pairFromQr(NOTICE_QR)

        assertEquals(PairingAttempt.REJECTED_BY_SERVER, manager.attempt.value)
        assertEquals(1, seen.size)
        assertEquals(NoticeSeverity.ERROR, seen[0].severity)
    }

    @Test
    fun `reused pairing code emits a warning without network`() = runTest {
        val repo = NoticeFakePairingRepository()
        val store = NoticeFakePairingStore()
        val seen = mutableListOf<AppNotice>()
        val manager = pairingManager(repo, store, seen)
        manager.pairFromQr(NOTICE_QR)
        seen.clear()
        manager.pairFromQr(NOTICE_QR)

        assertEquals(PairingAttempt.QR_ALREADY_USED, manager.attempt.value)
        assertEquals(1, seen.size)
        assertEquals(NoticeSeverity.WARNING, seen[0].severity)
    }

    @Test
    fun `malformed qr stays silent`() = runTest {
        val seen = mutableListOf<AppNotice>()
        val manager = pairingManager(notices = seen)
        manager.pairFromQr("not a qr payload at all")

        assertEquals(PairingAttempt.QR_MALFORMED, manager.attempt.value)
        assertTrue(seen.isEmpty())
    }

    // --- heartbeat transitions ---

    private class HbFakeAuthRepository(
        var heartbeatOutcome: PilssResult<MobileHeartbeatResponse> = PilssResult.Success(
            MobileHeartbeatResponse(status = "ok")
        ),
        var loginOutcome: PilssResult<MobileLoginResponse> = PilssResult.Success(
            MobileLoginResponse(
                authenticated = true,
                accessToken = "hb-token",
                user = AuthUserResponse("u1", "hb_user", "developer", true)
            )
        ),
        var manualOutcome: PilssResult<MobileLoginResponse> = PilssResult.Success(
            MobileLoginResponse(
                authenticated = true,
                accessToken = "hb-manual-token",
                user = AuthUserResponse("u1", "hb_user", "developer", true)
            )
        )
    ) : AuthRepository {
        var heartbeatCalls = 0
        override suspend fun login(
            address: WorkstationAddress,
            request: MobileLoginRequest
        ): PilssResult<MobileLoginResponse> = loginOutcome

        override suspend fun manualLogin(
            address: WorkstationAddress,
            request: MobileManualLoginRequest
        ): PilssResult<MobileLoginResponse> = manualOutcome

        override suspend fun me(address: WorkstationAddress): PilssResult<AuthUserResponse> =
            PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))

        override suspend fun logout(address: WorkstationAddress): PilssResult<Unit> =
            PilssResult.Success(Unit)

        override suspend fun heartbeat(
            address: WorkstationAddress,
            request: MobileHeartbeatRequest
        ): PilssResult<MobileHeartbeatResponse> {
            heartbeatCalls += 1
            return heartbeatOutcome
        }
    }

    private class HbConfig(var saved: WorkstationAddress? = NOTICE_ADDR) : WorkstationConfigStore {
        override fun load(): WorkstationAddress? = saved
        override fun save(address: WorkstationAddress) {
            saved = address
        }

        override fun clear() {
            saved = null
        }
    }

    private class HbSecure(var token: String? = null) : SecureSessionStore {
        override fun saveToken(token: String) {
            this.token = token
        }

        override fun loadToken(): String? = token
        override fun clearToken() {
            token = null
        }
    }

    private fun pairedHeartbeatSetup(): Triple<
        org.pilss.mobile.domain.auth.HeartbeatManager,
        HbFakeAuthRepository,
        MutableList<Boolean>,
        > {
        val repo = HbFakeAuthRepository()
        val pairing = NoticeFakePairingStore()
        pairing.paired = PairedWorkstation(NOTICE_ADDR.host, NOTICE_ADDR.port, "hb-dev-1", 0L, 1)
        val authManager = AuthManager(repo, HbSecure(), pairing, testScope())
        authManager.login("hb_user", "secret")
        assert(authManager.state.value == org.pilss.mobile.domain.auth.AuthState.AUTHENTICATED)
        val edges = mutableListOf<Boolean>()
        val hb = org.pilss.mobile.domain.auth.HeartbeatManager(
            authRepository = repo,
            authManager = authManager,
            pairingStore = pairing,
            appVersionProvider = { "0.6.0-stage6" },
            scope = testScope(),
            onConnectivity = { edges.add(it) }
        )
        return Triple(hb, repo, edges)
    }

    @Test
    fun `heartbeat emits lost then restored edges without spam`() = runTest {
        val (hb, repo, edges) = pairedHeartbeatSetup()
        try {
            hb.send() // first success: no edge, just arms the baseline
            assertTrue(edges.isEmpty())
            assertEquals(1, repo.heartbeatCalls)

            repo.heartbeatOutcome =
                PilssResult.Failure(PilssError(PilssErrorKind.NETWORK_UNREACHABLE))
            hb.send() // lost
            hb.send() // still lost: no second edge (no spam)
            assertEquals(listOf(false), edges)
            assertEquals(3, repo.heartbeatCalls)

            repo.heartbeatOutcome = PilssResult.Success(MobileHeartbeatResponse(status = "ok"))
            hb.send() // restored
            assertEquals(listOf(false, true), edges)
        } finally {
            // send() never starts the ticker, but stop defensively so no
            // heartbeat coroutine can outlive the test worker.
            hb.onBackground()
        }
    }

    @Test
    fun `manual sessions never heartbeat`() = runTest {
        val repo = HbFakeAuthRepository()
        val pairing = NoticeFakePairingStore()
        val authManager = AuthManager(
            repo, HbSecure(), pairing, testScope(), configStore = HbConfig()
        )
        authManager.login("hb_user", "secret")
        assertEquals(
            org.pilss.mobile.domain.auth.LoginMode.MANUAL,
            authManager.loginMode.value
        )
        val edges = mutableListOf<Boolean>()
        val hb = org.pilss.mobile.domain.auth.HeartbeatManager(
            authRepository = repo,
            authManager = authManager,
            pairingStore = pairing,
            appVersionProvider = { "0.6.0-stage6" },
            scope = testScope(),
            onConnectivity = { edges.add(it) }
        )
        hb.send()
        try {
            hb.onForeground()

            assertEquals(0, repo.heartbeatCalls)
            assertTrue(edges.isEmpty())
        } finally {
            // onForeground() starts the periodic ticker: stop it here so no
            // heartbeat coroutine outlives the test worker.
            hb.onBackground()
        }
    }
}

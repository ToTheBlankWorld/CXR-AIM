package org.pilss.mobile

import android.app.Application
import android.content.Context
import okhttp3.OkHttpClient
import org.pilss.mobile.core.network.AuthInterceptor
import org.pilss.mobile.core.network.PilssNetwork
import org.pilss.mobile.data.local.KeystoreSecureSessionStore
import org.pilss.mobile.data.local.SharedPrefsDeviceIdentityStore
import org.pilss.mobile.data.local.SharedPrefsPairingStore
import org.pilss.mobile.data.local.SharedPrefsWorkstationConfigStore
import org.pilss.mobile.data.local.SecureSessionStore
import org.pilss.mobile.data.local.WorkstationConfigStore
import org.pilss.mobile.data.repository.AuthRepository
import org.pilss.mobile.data.repository.ConnectionRepository
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.data.repository.RetrofitAuthRepository
import org.pilss.mobile.data.repository.RetrofitConnectionRepository
import org.pilss.mobile.data.repository.RetrofitPairingRepository
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.pairing.ConnectionManager
import org.pilss.mobile.domain.pairing.PairingManager

/**
 * Minimal manual dependency container. ONE OkHttp client (with the
 * centralized AuthInterceptor) serves the whole app — no second network
 * stack. Repositories stay stateless so any number of screens share them.
 */
class PilssContainer(context: Context) {

    // Secure (Keystore-backed) storage FIRST: the interceptor depends on it.
    val secureSessionStore: SecureSessionStore = KeystoreSecureSessionStore(context)

    private val httpClient: OkHttpClient = PilssNetwork.okHttpClient()
        .newBuilder()
        .addInterceptor(AuthInterceptor(secureSessionStore))
        .build()

    val configStore: WorkstationConfigStore = SharedPrefsWorkstationConfigStore(context)
    val pairingStore: org.pilss.mobile.data.local.PairingStore = SharedPrefsPairingStore(context)

    /**
     * Single active-workstation endpoint: a QR pairing wins; otherwise the
     * explicit manual configuration. A MANUAL (device-unbound) session is
     * valid without pairing — backend bearer auth stays the boundary.
     */
    val workstationAddress: () -> org.pilss.mobile.core.network.WorkstationAddress? = {
        pairingStore.loadPaired()?.let {
            org.pilss.mobile.core.network.WorkstationAddress(it.host, it.port)
        } ?: configStore.load()
    }

    /** Cosmetic appearance preference (LIGHT/DARK/SYSTEM) — never credentials. */
    val themePreferenceStore: org.pilss.mobile.data.local.ThemePreferenceStore =
        org.pilss.mobile.data.local.SharedPrefsThemePreferenceStore(context)

    // Notification stack (built before the managers that report into it).
    val notificationSettings: org.pilss.mobile.data.local.NotificationSettingsStore =
        org.pilss.mobile.data.local.SharedPrefsNotificationSettingsStore(context)
    private val soundPlayer: org.pilss.mobile.ui.notify.SoundPlayer =
        org.pilss.mobile.ui.notify.MediaSoundPlayer(context)
    private val systemPoster: org.pilss.mobile.ui.notify.SystemPoster =
        org.pilss.mobile.ui.notify.AndroidSystemPoster(context)
    val appNotificationManager: org.pilss.mobile.ui.notify.AppNotificationManager =
        org.pilss.mobile.ui.notify.AppNotificationManager(
            settings = notificationSettings,
            soundPlayer = soundPlayer,
            systemPoster = systemPoster
        )
    val rememberMeStore: org.pilss.mobile.data.local.RememberMeStore =
        org.pilss.mobile.data.local.SharedPrefsRememberMeStore(context)

    val connectionRepository: ConnectionRepository = RetrofitConnectionRepository(httpClient)
    val connectionManager: ConnectionManager = ConnectionManager(connectionRepository)

    val pairingRepository: PairingRepository = RetrofitPairingRepository(httpClient)
    val deviceIdentityStore: org.pilss.mobile.data.local.DeviceIdentityStore =
        SharedPrefsDeviceIdentityStore(context)
    val pairingManager: PairingManager = PairingManager(
        pairingRepository = pairingRepository,
        pairingStore = pairingStore,
        deviceIdentityStore = deviceIdentityStore,
        onNotice = { appNotificationManager.post(it) }
    )

    val authRepository: AuthRepository = RetrofitAuthRepository(httpClient)
    val authManager: AuthManager = AuthManager(
        authRepository = authRepository,
        sessionStore = secureSessionStore,
        pairingStore = pairingStore,
        configStore = configStore,
        onNotice = { appNotificationManager.post(it) }
    )

    val heartbeatManager: org.pilss.mobile.domain.auth.HeartbeatManager =
        org.pilss.mobile.domain.auth.HeartbeatManager(
            authRepository = authRepository,
            authManager = authManager,
            pairingStore = pairingStore,
            appVersionProvider = { PILSS_APP_VERSION },
            onConnectivity = { connected ->
                val host = pairingStore.loadPaired()?.let { "${it.host}:${it.port}" }
                    ?: configStore.load()?.let { "${it.host}:${it.port}" }
                    ?: "workstation"
                if (connected) {
                    appNotificationManager.notify(
                        severity = org.pilss.mobile.ui.notify.NoticeSeverity.SUCCESS,
                        title = "TARIS workstation connection restored",
                        message = host,
                        category = org.pilss.mobile.ui.notify.NoticeCategory.CONNECTION,
                        system = true
                    )
                } else {
                    appNotificationManager.notify(
                        severity = org.pilss.mobile.ui.notify.NoticeSeverity.WARNING,
                        title = "TARIS workstation disconnected",
                        message = host,
                        category = org.pilss.mobile.ui.notify.NoticeCategory.CONNECTION,
                        system = true
                    )
                }
            }
        )

    // Realtime (Stage 6): the WS client is DERIVED from the shared OkHttp
    // client (same pool) with protocol-level ping keepalive — no second stack.
    private val realtimeClient: org.pilss.mobile.core.websocket.PilssWebSocketClient =
        org.pilss.mobile.core.websocket.PilssWebSocketClient(
            addressProvider = workstationAddress,
            tokenProvider = { secureSessionStore.loadToken() },
            client = httpClient.newBuilder()
                .pingInterval(20, java.util.concurrent.TimeUnit.SECONDS)
                .build(),
            scope = kotlinx.coroutines.CoroutineScope(
                kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO
            )
        )

    val diagnosticsDataSource: org.pilss.mobile.domain.technician.DiagnosticsDataSource =
        org.pilss.mobile.domain.technician.RetrofitDiagnosticsDataSource(httpClient)

    val devicesDataSource: org.pilss.mobile.domain.developer.DevicesDataSource =
        org.pilss.mobile.domain.developer.RetrofitDevicesDataSource(httpClient)

    val auditDataSource: org.pilss.mobile.domain.developer.AuditDataSource =
        org.pilss.mobile.domain.developer.RetrofitAuditDataSource(httpClient)

    val cameraStreamDataSource: org.pilss.mobile.core.camera.CameraStreamDataSource =
        org.pilss.mobile.core.camera.CameraStreamDataSource(
            addressProvider = workstationAddress,
            client = httpClient
        )

    val sessionDataSource: org.pilss.mobile.data.repository.SessionDataSource =
        org.pilss.mobile.data.repository.RetrofitSessionDataSource(httpClient)

    val operationsDataSource: org.pilss.mobile.data.repository.OperationsDataSource =
        org.pilss.mobile.data.repository.RetrofitOperationsDataSource(httpClient)

    val sessionRepository: org.pilss.mobile.data.repository.SessionRepository =
        org.pilss.mobile.data.repository.SessionRepository(
            dataSource = sessionDataSource,
            wsClient = realtimeClient,
            pairingStore = pairingStore,
            configStore = configStore
        )
}

class PilssApplication : Application() {

    lateinit var container: PilssContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = PilssContainer(this)
        org.pilss.mobile.ui.notify.AndroidSystemPoster(this).ensureChannels()
    }
}

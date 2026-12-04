package org.pilss.mobile

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import org.pilss.mobile.navigation.PilssNavHost
import org.pilss.mobile.ui.theme.PilssTheme
import org.pilss.mobile.ui.theme.shouldUseDarkTheme

/**
 * PILSS — GREYHOUNDS AIM TRAINING, native Android client.
 * Stage 5: lifecycle-aware device heartbeat while authenticated (start /
 * foreground); nothing runs in the background.
 */
class MainActivity : ComponentActivity() {

    private val lifecycleCallbacks = object : DefaultLifecycleObserver {
        override fun onStart(owner: LifecycleOwner) {
            (application as? PilssApplication)?.container?.heartbeatManager?.onForeground()
            (application as? PilssApplication)?.container?.sessionRepository?.onAppForeground()
        }

        override fun onStop(owner: LifecycleOwner) {
            (application as? PilssApplication)?.container?.heartbeatManager?.onBackground()
            (application as? PilssApplication)?.container?.sessionRepository?.onAppBackground()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        lifecycle.addObserver(lifecycleCallbacks)
        enableEdgeToEdge()
        setContent {
            val app = application as PilssApplication
            val themeMode by app.container.themePreferenceStore.mode.collectAsState()
            PilssTheme(darkTheme = shouldUseDarkTheme(themeMode)) {
                androidx.compose.foundation.layout.Box {
                    PilssNavHost()
                    org.pilss.mobile.ui.notify.NoticeBannerHost(
                        manager = app.container.appNotificationManager
                    )
                }
            }
        }
    }
}

package org.pilss.mobile.ui.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * System-tray posting contract (fakeable in unit tests).
 */
interface SystemPoster {
    fun canPost(): Boolean
    fun post(notice: AppNotice)
}

/**
 * Android system notifications (opt-in layer above the in-app system).
 * Channels are created once; posting requires the runtime
 * POST_NOTIFICATIONS permission on API 33+ (requested from Settings, never
 * at launch). Denial never affects in-app notices or sounds.
 */
class AndroidSystemPoster(private val appContext: Context) : SystemPoster {

    companion object {
        const val CHANNEL_IMPORTANT = "taris_important"
        const val CHANNEL_SYSTEM = "taris_system"
        const val CHANNEL_TRAINING = "taris_training"

        private var nextId = 1000
    }

    fun ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager =
            appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_IMPORTANT,
                "TARIS Important",
                NotificationManager.IMPORTANCE_HIGH
            )
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_SYSTEM,
                "TARIS System",
                NotificationManager.IMPORTANCE_DEFAULT
            )
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_TRAINING,
                "TARIS Training",
                NotificationManager.IMPORTANCE_DEFAULT
            )
        )
    }

    override fun canPost(): Boolean = hasNotificationPermission()

    override fun post(notice: AppNotice) {
        // The permission guard is intentionally inline (mirroring
        // hasNotificationPermission()) so the check is visible at the
        // notify() call site: denial fails gracefully, never crashes.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ActivityCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) return
        val channel = when (notice.category) {
            NoticeCategory.LOGIN_SECURITY, NoticeCategory.CONNECTION -> CHANNEL_IMPORTANT
            NoticeCategory.TRAINING -> CHANNEL_TRAINING
            NoticeCategory.SYSTEM -> CHANNEL_SYSTEM
        }
        val smallIcon = android.R.drawable.stat_sys_warning
        val notification = NotificationCompat.Builder(appContext, channel)
            .setSmallIcon(smallIcon)
            .setContentTitle(notice.title)
            .setContentText(notice.message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(notice.message))
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(appContext).notify(nextId++, notification)
        } catch (_: Exception) {
            // System posting is best-effort; in-app notice already shown.
        }
    }

    private fun hasNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ActivityCompat.checkSelfPermission(
            appContext,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }
}

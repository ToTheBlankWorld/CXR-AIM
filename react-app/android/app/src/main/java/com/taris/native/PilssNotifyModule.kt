package com.taris.native

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * PilssNotify — port of ui/notify/SystemNotificationPoster.kt: channels
 * taris_important / taris_system / taris_training, category → channel
 * mapping, inline POST_NOTIFICATIONS permission check before every post,
 * BigTextStyle, autoCancel.
 */
class PilssNotifyModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PilssNotify"
    const val CHANNEL_IMPORTANT = "taris_important"
    const val CHANNEL_SYSTEM = "taris_system"
    const val CHANNEL_TRAINING = "taris_training"
    const val SMALL_ICON = android.R.drawable.stat_sys_warning
  }

  override fun getName(): String = NAME

  /** ensureChannels — idempotent, called at app start. */
  @ReactMethod
  fun ensureChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val important = NotificationChannel(
        CHANNEL_IMPORTANT, "TARIS Important", NotificationManager.IMPORTANCE_HIGH
    )
    val system = NotificationChannel(
        CHANNEL_SYSTEM, "TARIS System", NotificationManager.IMPORTANCE_DEFAULT
    )
    val training = NotificationChannel(
        CHANNEL_TRAINING, "TARIS Training", NotificationManager.IMPORTANCE_DEFAULT
    )
    manager.createNotificationChannels(listOf(important, system, training))
  }

  private fun channelFor(category: String): String {
    return when (category) {
      "LOGIN_SECURITY", "CONNECTION" -> CHANNEL_IMPORTANT
      "TRAINING" -> CHANNEL_TRAINING
      else -> CHANNEL_SYSTEM
    }
  }

  @ReactMethod
  fun post(severity: String, title: String, message: String, category: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = reactContext.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
          PackageManager.PERMISSION_GRANTED
      if (!granted) return
    }
    try {
      val builder = NotificationCompat.Builder(reactContext, channelFor(category))
          .setSmallIcon(SMALL_ICON)
          .setContentTitle(title)
          .setContentText(message)
          .setStyle(NotificationCompat.BigTextStyle().bigText(message))
          .setPriority(
              when (severity) {
                "error" -> NotificationCompat.PRIORITY_HIGH
                "warning" -> NotificationCompat.PRIORITY_DEFAULT
                else -> NotificationCompat.PRIORITY_DEFAULT
              }
          )
          .setAutoCancel(true)
      NotificationManagerCompat.from(reactContext)
          .notify((System.currentTimeMillis() and 0x7FFFFFFF).toInt(), builder.build())
    } catch (e: Exception) {
      // notifications must never crash the app
    }
  }

  @ReactMethod
  fun areNotificationsEnabled(callback: com.facebook.react.bridge.Callback) {
    val manager = NotificationManagerCompat.from(reactContext)
    callback.invoke(manager.areNotificationsEnabled())
  }
}

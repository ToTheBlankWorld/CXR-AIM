package com.taris.native

import android.media.AudioAttributes
import android.media.MediaPlayer
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * PilssSound — port of ui/notify/SoundPlayer.kt: bundled WAVs via
 * MediaPlayer with USAGE_NOTIFICATION attributes; exactly one player
 * alive; never crashes (all failures swallowed).
 */
class PilssSoundModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PilssSound"
  }

  private var player: MediaPlayer? = null

  override fun getName(): String = NAME

  @ReactMethod
  fun play(severity: String) {
    stop()
    try {
      val resName = when (severity) {
        "success" -> "notice_success"
        "error" -> "notice_error"
        "warning" -> "notice_warning"
        else -> "notice_info"
      }
      val resId = reactContext.resources.getIdentifier(resName, "raw", reactContext.packageName)
      if (resId == 0) return
      val dataFd = reactContext.resources.openRawResourceFd(resId)
      val mediaPlayer = MediaPlayer()
      try {
        mediaPlayer.setDataSource(dataFd.fileDescriptor, dataFd.startOffset, dataFd.length)
        mediaPlayer.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        )
        mediaPlayer.prepare()
        mediaPlayer.setOnCompletionListener { releasePlayer() }
        mediaPlayer.setOnErrorListener { _, _, _ ->
          releasePlayer()
          true
        }
        mediaPlayer.start()
        player = mediaPlayer
      } finally {
        dataFd.close()
      }
    } catch (e: Exception) {
      // never crash on audio
      releasePlayer()
    }
  }

  @ReactMethod
  fun stop() {
    try {
      player?.let { p ->
        if (p.isPlaying) p.stop()
        p.release()
      }
    } catch (e: Exception) {
      // ignore
    } finally {
      player = null
    }
  }

  private fun releasePlayer() {
    try {
      player?.release()
    } catch (e: Exception) {
      // ignore
    } finally {
      player = null
    }
  }

  override fun onCatalystInstanceDestroy() {
    stop()
  }
}

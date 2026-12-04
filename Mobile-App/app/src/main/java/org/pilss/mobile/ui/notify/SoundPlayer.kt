package org.pilss.mobile.ui.notify

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import androidx.annotation.RawRes
import org.pilss.mobile.R

/**
 * Sound output contract (fakeable in unit tests).
 */
interface SoundPlayer {
    fun play(severity: NoticeSeverity)
    fun deviceAllowsSound(): Boolean
    fun release()
}

/**
 * Short bundled notification sounds (no audio library). Exactly one
 * MediaPlayer is ever alive: each play releases the previous one first,
 * and completion always releases. Sounds are tiny local WAVs.
 */
class MediaSoundPlayer(private val appContext: Context) : SoundPlayer {

    private var player: MediaPlayer? = null
    private val lock = Any()

    override fun play(severity: NoticeSeverity) {
        val resId = when (severity) {
            NoticeSeverity.SUCCESS -> R.raw.notice_success
            NoticeSeverity.ERROR -> R.raw.notice_error
            NoticeSeverity.WARNING -> R.raw.notice_warning
            NoticeSeverity.INFO -> R.raw.notice_info
        }
        playRes(resId)
    }

    /** True only when the device is in normal ringer mode (respects silent/vibrate/DND). */
    override fun deviceAllowsSound(): Boolean {
        val manager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        return manager == null || manager.ringerMode == AudioManager.RINGER_MODE_NORMAL
    }

    override fun release() {
        synchronized(lock) {
            player?.release()
            player = null
        }
    }

    private fun playRes(@RawRes resId: Int) {
        synchronized(lock) {
            try {
                player?.release()
                player = null
                val mp = MediaPlayer.create(appContext, resId) ?: return
                mp.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                mp.setOnCompletionListener { it.release() }
                mp.setOnErrorListener { it, _, _ ->
                    it.release()
                    true
                }
                player = mp
                mp.start()
            } catch (_: Exception) {
                // Notification sounds must never crash the app.
                try {
                    player?.release()
                } catch (_: Exception) {
                }
                player = null
            }
        }
    }
}

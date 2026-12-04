package org.pilss.mobile.ui.notify

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.pilss.mobile.data.local.NotificationSettingsStore
import java.util.concurrent.atomic.AtomicLong

/**
 * Central in-app notification center. Managers (auth, pairing, heartbeat)
 * report meaningful user-facing events here; this class applies the
 * user's gates (master switch, per-category switches, sound switch +
 * device ringer state), shows the banner queue, plays the sound, and
 * fans out to Android system notifications for the important subset.
 *
 * System posting is deliberately narrow (revocation + connectivity):
 * routine successes stay in-app only.
 */
class AppNotificationManager(
    private val settings: NotificationSettingsStore,
    private val soundPlayer: SoundPlayer,
    private val systemPoster: SystemPoster,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
) {
    private val idSeq = AtomicLong(1L)
    private val queue = ArrayDeque<AppNotice>()

    private val _current = MutableStateFlow<AppNotice?>(null)

    /** Notice currently rendered by the banner surface (null = hidden). */
    val current: StateFlow<AppNotice?> = _current.asStateFlow()

    fun notify(
        severity: NoticeSeverity,
        title: String,
        message: String,
        category: NoticeCategory,
        system: Boolean = false
    ) {
        post(
            AppNotice(
                id = idSeq.getAndIncrement(),
                severity = severity,
                title = title,
                message = message,
                category = category,
                system = system
            )
        )
    }

    /** Entry point for manager hooks (already-built notices). */
    fun post(notice: AppNotice) {
        scope.launch {
            if (!settings.notificationsEnabled.value) return@launch
            if (!settings.isCategoryEnabled(notice.category)) return@launch
            val gated = notice.copy(id = idSeq.getAndIncrement())
            queue.addLast(gated)
            if (queue.size > MAX_QUEUE) queue.removeFirst()
            if (_current.value == null) pump()
            if (settings.soundEnabled.value && soundPlayer.deviceAllowsSound()) {
                soundPlayer.play(gated.severity)
            }
            if (notice.system) {
                systemPoster.post(gated)
            }
        }
    }

    /** Banner dismissed (timeout or tap): show the next queued notice. */
    fun dismissCurrent() {
        scope.launch {
            if (_current.value != null) {
                _current.value = null
            }
            pump()
        }
    }

    private fun pump() {
        if (_current.value == null && queue.isNotEmpty()) {
            _current.value = queue.removeFirst()
        }
    }

    private companion object {
        const val MAX_QUEUE = 3
    }
}

package org.pilss.mobile.ui.notify

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.pilss.mobile.data.local.NotificationSettingsStore
import java.util.concurrent.atomic.AtomicLong

/**
 * Central in-app notification center (Stage 13B RN parity). Managers
 * (auth, pairing, heartbeat) report meaningful user-facing events
 * here; this class applies the user's gates (master switch,
 * per-category switches, sound switch + device ringer state), shows
 * the visible toast stack (up to [MAX_VISIBLE] at once, oldest
 * dropped past the cap), plays the sound, and fans out to Android
 * system notifications for the important subset.
 *
 * System posting is deliberately narrow (revocation + connectivity):
 * routine successes stay in-app only. Auto-dismiss timing lives in
 * the toast host UI (per-card), keeping this class timer-free.
 */
class AppNotificationManager(
    private val settings: NotificationSettingsStore,
    private val soundPlayer: SoundPlayer,
    private val systemPoster: SystemPoster,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
) {
    private val idSeq = AtomicLong(1L)

    private val _notices = MutableStateFlow<List<AppNotice>>(emptyList())

    /** Visible toast stack, oldest first (max [MAX_VISIBLE]). */
    val notices: StateFlow<List<AppNotice>> = _notices.asStateFlow()

    private val _current = MutableStateFlow<AppNotice?>(null)

    /** First visible notice (kept for existing callers/tests). */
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
            _notices.update { visible ->
                (visible + gated).takeLast(MAX_VISIBLE)
            }
            _current.value = _notices.value.firstOrNull()
            if (settings.soundEnabled.value && soundPlayer.deviceAllowsSound()) {
                soundPlayer.play(gated.severity)
            }
            if (notice.system) {
                systemPoster.post(gated)
            }
        }
    }

    /** Dismiss one visible notice by id (tap / auto-dismiss timer). */
    fun dismiss(id: Long) {
        scope.launch {
            _notices.update { visible -> visible.filterNot { it.id == id } }
            _current.value = _notices.value.firstOrNull()
        }
    }

    /** Banner dismissed (timeout or tap): dismisses the first visible. */
    fun dismissCurrent() {
        scope.launch {
            _notices.update { visible -> visible.drop(1) }
            _current.value = _notices.value.firstOrNull()
        }
    }

    /** Test/compat helper: visible stack copy. */
    fun visibleNotices(): List<AppNotice> = _notices.value

    private companion object {
        const val MAX_VISIBLE = 3
    }
}

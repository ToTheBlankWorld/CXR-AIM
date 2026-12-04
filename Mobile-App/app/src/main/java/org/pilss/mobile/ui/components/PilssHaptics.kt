package org.pilss.mobile.ui.components

import android.view.HapticFeedbackConstants
import androidx.compose.ui.platform.LocalView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember

/**
 * Tasteful haptics (Stage 10): short confirmation feedback on meaningful
 * moments only — pairing success, login success, new shot, session
 * completion, revoke confirmation. Compose built-in; no permission, no
 * continuous vibration.
 *
 * Usage: `val haptics = PilssHaptics(); ... haptics.confirm()`
 */
class PilssHaptics(private val view: android.view.View) {

    /** Light confirmation (success moments). */
    fun confirm() {
        view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
    }

    /** Subtle tick for realtime events (new shot). */
    fun tick() {
        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
    }

    /** Rejection / destructive warning. */
    fun reject() {
        view.performHapticFeedback(HapticFeedbackConstants.REJECT)
    }
}

@Composable
fun rememberPilssHaptics(): PilssHaptics {
    val view = LocalView.current
    return remember { PilssHaptics(view) }
}

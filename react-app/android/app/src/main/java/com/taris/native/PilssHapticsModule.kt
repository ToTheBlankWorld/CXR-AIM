package com.taris.native

import android.view.HapticFeedbackConstants
import android.view.View
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * PilssHaptics — port of ui/components/PilssHaptics.kt:
 * confirm = CONFIRM, tick = CLOCK_TICK (new shot), reject = REJECT.
 * Performed on the activity's decor view so they respect system settings.
 */
class PilssHapticsModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PilssHaptics"
  }

  override fun getName(): String = NAME

  private fun performFeedback(constant: Int) {
    try {
      val activity = reactContext.currentActivity ?: return
      val view: View = activity.window.decorView
      view.performHapticFeedback(constant)
    } catch (e: Exception) {
      // haptics are best-effort
    }
  }

  @ReactMethod
  fun confirm() {
    performFeedback(HapticFeedbackConstants.CONFIRM)
  }

  @ReactMethod
  fun tick() {
    performFeedback(HapticFeedbackConstants.CLOCK_TICK)
  }

  @ReactMethod
  fun reject() {
    performFeedback(HapticFeedbackConstants.REJECT)
  }
}

package com.taris.native

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

/** Registers the four PILSS native modules (classic modules — supported
 * through the New Architecture interop layer). */
class PilssPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(
        PilssMjpegModule(reactContext),
        PilssSoundModule(reactContext),
        PilssHapticsModule(reactContext),
        PilssNotifyModule(reactContext),
        PilssWsModule(reactContext),
    )
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<View, ReactShadowNode<*>>> {
    return emptyList()
  }
}

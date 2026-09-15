package com.godeluxe.driver

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

class NavigationChooserModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "NavigationChooser"

  @ReactMethod
  fun open(latitude: Double, longitude: Double, title: String, promise: Promise) {
    if (!latitude.isFinite() || !longitude.isFinite() || latitude !in -90.0..90.0 || longitude !in -180.0..180.0) {
      promise.reject("INVALID_COORDINATES", "Invalid destination")
      return
    }
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=$latitude,$longitude"))
    if (context.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY).isEmpty()) {
      promise.reject("NO_NAVIGATION_APP", "No compatible navigation app installed")
      return
    }
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Navigation requires an active screen")
      return
    }
    activity.runOnUiThread {
      try {
        activity.startActivity(Intent.createChooser(intent, title))
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("NAVIGATION_OPEN_FAILED", error)
      }
    }
  }
}

class NavigationChooserPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(NavigationChooserModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# React Native JNI and Core
-keep class com.facebook.react.bridge.queue.MessageQueueThreadImpl { *; }
-keep class com.facebook.react.bridge.CatalystInstanceImpl { *; }
-keep class com.facebook.react.bridge.JavaScriptExecutor { *; }
-keep class com.facebook.react.bridge.ReactBridge { *; }
-keep class com.facebook.react.bridge.BaseJavaModule { *; }
-keep class com.facebook.react.uimanager.ViewManager { *; }
-keep class com.facebook.react.turbomodule.core.interfaces.TurboModule { *; }

# Hermes Engine
-keep class com.facebook.hermes.unicode.** { *; }
-keep class com.facebook.jni.HybridData { *; }

# Google Play Services (Maps and Geolocation)
-keep class com.google.android.gms.maps.** { *; }
-keep class com.google.android.gms.location.** { *; }
-keep class com.google.android.gms.common.** { *; }

# AWS Amplify dependencies (Gen 2 / Gen 1 Client library)
-keep class com.amazonaws.** { *; }
-keep class com.google.gson.** { *; }
-keep class org.w3c.dom.** { *; }
-keep class org.xml.sax.** { *; }
-keep class com.fasterxml.jackson.** { *; }
-dontwarn com.amazonaws.**
-dontwarn com.fasterxml.jackson.**

# OkHttp & Okio (Network layer used by Amplify and React Native)
-keep class okhttp3.** { *; }
-keep class okio.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**

# Firebase Messaging and Analytics
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# Stripe React Native includes an optional Issuing push-provisioning bridge.
# GO DELUXE does not ship that optional artifact; these are the exact rules R8
# generates for the absent classes so release shrinking can keep it optional.
-dontwarn com.stripe.android.pushProvisioning.PushProvisioningActivity$f
-dontwarn com.stripe.android.pushProvisioning.PushProvisioningActivityStarter$Args
-dontwarn com.stripe.android.pushProvisioning.PushProvisioningActivityStarter$Error
-dontwarn com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
-dontwarn com.stripe.android.pushProvisioning.PushProvisioningEphemeralKeyProvider

package expo.modules.callnotify

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallNotifyModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("CallNotify")
    Events("onCallAction")

    OnStartObserving { CallNotifier.listener = { sendEvent("onCallAction", it) } }
    OnStopObserving { CallNotifier.listener = null }
    OnDestroy { CallNotifier.listener = null }

    // App already running (in the background / behind the lock screen) and opened from the notification
    OnNewIntent { intent ->
      CallNotifier.handleIntent(context, appContext.currentActivity, intent, deliver = true)
    }

    Function("showIncomingCall") { callId: String, conversationId: String, kind: String, name: String, avatarUrl: String, sound: Boolean, vibrate: Boolean ->
      CallNotifier.show(context, callId, conversationId, kind, name, avatarUrl, sound, vibrate)
    }

    Function("cancelIncomingCall") { callId: String ->
      CallNotifier.cancel(context, callId)
    }

    Function("cancelAll") {
      CallNotifier.cancelAll(context)
    }

    /** The tap that opened the app (cold start), if any — returned once. */
    Function("takePendingAction") {
      CallNotifier.takePending()
    }

    Function("isLocked") {
      CallNotifier.isLocked(context)
    }

    /** Keep the app over the lock screen (ringing / in a call opened from the lock screen) or hand it back. */
    AsyncFunction("setShowOverLockScreen") { on: Boolean ->
      val activity = appContext.currentActivity
      if (activity != null) CallNotifier.showOverLockScreen(activity, on)
      Unit
    }.runOnQueue(Queues.MAIN)

    /** Android 14+: may the app use full-screen call screens? (the person can turn it off in settings) */
    Function("canUseFullScreenIntent") {
      if (Build.VERSION.SDK_INT >= 34) context.getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() ?: true else true
    }

    Function("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        val i = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { context.startActivity(i) } catch (_: Exception) {}
      }
      Unit
    }
  }
}

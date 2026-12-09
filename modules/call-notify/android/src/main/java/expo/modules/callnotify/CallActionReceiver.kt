package expo.modules.callnotify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** "Decline" on the call notification: stop ringing without opening the app; JS tells the server. */
class CallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val callId = intent.getStringExtra(CallNotifier.EXTRA_CALL_ID) ?: return
    CallNotifier.cancel(context, callId)
    CallNotifier.dispatch(
      mapOf(
        "action" to "decline",
        "callId" to callId,
        "conversationId" to intent.getStringExtra(CallNotifier.EXTRA_CONVERSATION_ID),
        "kind" to intent.getStringExtra(CallNotifier.EXTRA_KIND),
      ),
    )
  }
}

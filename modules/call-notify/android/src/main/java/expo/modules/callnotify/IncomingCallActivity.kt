package expo.modules.callnotify

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.graphics.drawable.RoundedBitmapDrawableFactory
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL

/**
 * The incoming call screen shown when a call rings with the screen off / locked — like the phone's own call
 * screen: caller, "Incoming voice / video call", Decline and Accept. It is NOT the app: Decline rejects the call
 * and closes it; only Accept opens the app (which then picks up). It closes itself when the call stops ringing.
 */
class IncomingCallActivity : Activity() {
  companion object {
    private var current: WeakReference<IncomingCallActivity>? = null

    /** Close the call screen (for this call, or any when callId is null). */
    fun finishFor(callId: String?) {
      val a = current?.get() ?: return
      if (callId == null || a.callId == callId) a.runOnUiThread { a.finishAndRemoveTask() }
    }
  }

  private var callId = ""
  private var conversationId: String? = null
  private var kind = "audio"
  private val handler = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.parseColor("#042F2E")
    bind(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    bind(intent)
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun bind(i: Intent?) {
    if (i == null) {
      finishAndRemoveTask()
      return
    }
    val id = i.getStringExtra(CallNotifier.EXTRA_CALL_ID)
    if (id == null) {
      finishAndRemoveTask()
      return
    }
    callId = id
    conversationId = i.getStringExtra(CallNotifier.EXTRA_CONVERSATION_ID)
    kind = i.getStringExtra(CallNotifier.EXTRA_KIND) ?: "audio"
    val name = i.getStringExtra(CallNotifier.EXTRA_NAME)?.ifBlank { null } ?: "DualSphere"
    current = WeakReference(this)
    setContentView(buildUi(name, i.getStringExtra(CallNotifier.EXTRA_AVATAR)))
    handler.removeCallbacksAndMessages(null)
    handler.postDelayed({ finishAndRemoveTask() }, 60_000) // stopped ringing on its own
  }

  private fun dp(v: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  private fun circle(color: Int) = GradientDrawable().apply {
    shape = GradientDrawable.OVAL
    setColor(color)
  }

  private fun buildUi(name: String, avatarUrl: String?): View {
    val root = FrameLayout(this).apply {
      background = GradientDrawable(
        GradientDrawable.Orientation.TOP_BOTTOM,
        intArrayOf(Color.parseColor("#1E1B4B"), Color.parseColor("#0F172A"), Color.parseColor("#042F2E")),
      )
    }

    // ── caller ──
    val top = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
    }
    val avatarSize = dp(120)
    val avatar = FrameLayout(this)
    val initials = TextView(this).apply {
      text = name.trim().split(Regex("\\s+")).take(2).mapNotNull { it.firstOrNull()?.uppercaseChar() }.joinToString("")
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 40f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      background = circle(Color.argb(40, 255, 255, 255))
    }
    val photo = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
    avatar.addView(initials, FrameLayout.LayoutParams(avatarSize, avatarSize))
    avatar.addView(photo, FrameLayout.LayoutParams(avatarSize, avatarSize))
    top.addView(avatar, LinearLayout.LayoutParams(avatarSize, avatarSize))
    if (!avatarUrl.isNullOrBlank()) loadAvatar(avatarUrl, photo, avatarSize)

    top.addView(TextView(this).apply {
      text = name
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      maxLines = 2
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
      topMargin = dp(28)
      leftMargin = dp(24)
      rightMargin = dp(24)
    })
    top.addView(TextView(this).apply {
      text = if (kind == "video") "Incoming video call…" else "Incoming voice call…"
      setTextColor(Color.argb(205, 255, 255, 255))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      gravity = Gravity.CENTER
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    top.addView(TextView(this).apply {
      text = "DualSphere"
      setTextColor(Color.argb(140, 255, 255, 255))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      gravity = Gravity.CENTER
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
    root.addView(top, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP).apply { topMargin = dp(110) })

    // ── Decline · Accept ──
    val buttons = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
    }
    buttons.addView(actionButton("Decline", R.drawable.ds_call_end, Color.parseColor("#EF4444")) { decline() })
    buttons.addView(View(this), LinearLayout.LayoutParams(dp(96), 1))
    buttons.addView(actionButton("Accept", if (kind == "video") R.drawable.ds_videocam else R.drawable.ds_call, Color.parseColor("#22C55E")) { accept() })
    root.addView(buttons, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply { bottomMargin = dp(80) })
    return root
  }

  private fun actionButton(label: String, icon: Int, color: Int, onClick: () -> Unit): View {
    val col = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
    }
    val size = dp(74)
    val btn = ImageView(this).apply {
      setImageResource(icon)
      background = circle(color)
      setPadding(dp(20), dp(20), dp(20), dp(20))
      scaleType = ImageView.ScaleType.FIT_CENTER
      contentDescription = label
      isClickable = true
      isFocusable = true
      setOnClickListener { onClick() }
    }
    col.addView(btn, LinearLayout.LayoutParams(size, size))
    col.addView(TextView(this).apply {
      text = label
      setTextColor(Color.argb(220, 255, 255, 255))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      gravity = Gravity.CENTER
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
    return col
  }

  private fun loadAvatar(url: String, into: ImageView, size: Int) {
    Thread {
      try {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 5000
        conn.readTimeout = 5000
        val bytes = conn.inputStream.use { it.readBytes() }
        conn.disconnect()
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
        val bmp: Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return@Thread
        runOnUiThread {
          if (isFinishing) return@runOnUiThread
          into.setImageDrawable(RoundedBitmapDrawableFactory.create(resources, bmp).apply { isCircular = true })
        }
      } catch (_: Exception) {
        // no photo → initials stay
      }
    }.start()
  }

  private fun decline() {
    CallNotifier.cancel(this, callId)
    CallNotifier.dispatch(mapOf("action" to "decline", "callId" to callId, "conversationId" to conversationId, "kind" to kind))
    finishAndRemoveTask()
  }

  private fun accept() {
    CallNotifier.cancel(this, callId)
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    if (launch != null) {
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      launch.putExtra(CallNotifier.EXTRA_ACTION, "accept")
      launch.putExtra(CallNotifier.EXTRA_CALL_ID, callId)
      launch.putExtra(CallNotifier.EXTRA_CONVERSATION_ID, conversationId)
      launch.putExtra(CallNotifier.EXTRA_KIND, kind)
      startActivity(launch)
    }
    finishAndRemoveTask()
  }
}

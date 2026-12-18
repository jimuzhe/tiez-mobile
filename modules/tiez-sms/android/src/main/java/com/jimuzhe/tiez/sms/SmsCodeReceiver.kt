/*
 * The manifest entry and multipart handling follow SmsForwarder
 * (https://github.com/pppscn/SmsForwarder, BSD-2-Clause; see NOTICE.md).
 */
package com.jimuzhe.tiez.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import kotlin.concurrent.thread

/**
 * Wakes on every incoming SMS while "自动转发短信验证码" is on (the app enables and disables
 * this component). Messages without a code are dropped here, unread beyond the code check.
 */
class SmsCodeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION && intent.action != OPPO_SMS_RECEIVED) return
    val receivedAt = System.currentTimeMillis()
    val body = try {
      // One intent carries every part of a long SMS, in order.
      Telephony.Sms.Intents.getMessagesFromIntent(intent).orEmpty()
        .filterNotNull()
        .joinToString("") { it.displayMessageBody.orEmpty() }
    } catch (error: Exception) {
      Log.w("TieZSmsRelay", "unreadable SMS broadcast", error)
      return
    }
    val app = context.applicationContext
    val code = SmsCode.extract(body, CodeRulesStore.read(app)) ?: return
    if (!RelaySender.claim(app, body, receivedAt)) return

    val pending = goAsync()
    thread(name = "tiez-sms-relay") {
      try {
        RelaySender.sendOrQueue(app, code, receivedAt)
      } catch (error: Exception) {
        Log.w("TieZSmsRelay", "forward crashed", error)
      } finally {
        pending.finish()
      }
    }
  }

  companion object {
    const val OPPO_SMS_RECEIVED = "android.provider.OppoSpeechAssist.SMS_RECEIVED"
  }
}

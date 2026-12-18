package com.jimuzhe.tiez.sms

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TieZSmsRelayModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val receiver get() = ComponentName(context, SmsCodeReceiver::class.java)

  override fun definition() = ModuleDefinition {
    Name("TieZSmsRelay")

    /** Keeps the relay's copy of the MQTT settings current; null removes it. */
    AsyncFunction("setRelay") { configJson: String? ->
      if (configJson == null) {
        RelayConfigStore.remove(context)
      } else {
        val config = RelayConfig.fromJson(configJson)
        config.validate()
        RelayConfigStore.write(context, config)
      }
    }

    AsyncFunction("hasRelay") { RelayConfigStore.has(context) }

    /** Codes forwarded since the last call, as JSON; clears the log. */
    AsyncFunction("takeUploads") { UploadLog.take(context) }

    AsyncFunction("getForwardingState") {
      mapOf(
        "enabled" to (context.packageManager.getComponentEnabledSetting(receiver) ==
          PackageManager.COMPONENT_ENABLED_STATE_ENABLED),
        "permissionGranted" to (ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) ==
          PackageManager.PERMISSION_GRANTED),
        "batteryOptimizationIgnored" to batteryOptimizationIgnored(),
      )
    }

    /** The receiver is off unless the user turns forwarding on, so no SMS wakes the app otherwise. */
    AsyncFunction("setForwarding") { enabled: Boolean ->
      context.packageManager.setComponentEnabledSetting(
        receiver,
        if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
        PackageManager.DONT_KILL_APP,
      )
    }

    AsyncFunction("getCodeRules") {
      val rules = CodeRulesStore.read(context)
      mapOf("keywords" to rules.keywords, "pattern" to rules.pattern)
    }

    /** Rejects a pattern that isn't a valid regex, with the reason as the message. */
    AsyncFunction("setCodeRules") { keywords: List<String>, pattern: String ->
      val rules = CodeRules(keywords, pattern).normalized()
      if (rules.pattern.isNotEmpty()) {
        try {
          SmsCode.compile(rules.pattern)
        } catch (error: IllegalArgumentException) {
          throw InvalidPatternException(error.message ?: "")
        }
      }
      CodeRulesStore.write(context, rules)
    }

    /** What the relay would send for this SMS with these (unsaved) rules. */
    AsyncFunction("previewCode") { body: String, keywords: List<String>, pattern: String ->
      val rules = CodeRules(keywords, pattern).normalized()
      val patternError = if (rules.pattern.isEmpty()) null else try {
        SmsCode.compile(rules.pattern)
        null
      } catch (error: IllegalArgumentException) {
        error.message ?: ""
      }
      mapOf("code" to SmsCode.extract(body, rules), "patternError" to patternError)
    }

    /**
     * Asks to be left out of battery optimization, so the relay can still reach the network
     * when the phone has been idle. Same approach as SmsForwarder (BSD-2-Clause; see NOTICE.md).
     * Returns false when nothing could be opened.
     */
    AsyncFunction("requestIgnoreBatteryOptimizations") {
      if (batteryOptimizationIgnored()) return@AsyncFunction true
      val direct = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
      val list = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      // Some ROMs drop the direct prompt; the full list still works there.
      open(direct) || open(list)
    }
  }

  private fun batteryOptimizationIgnored(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return power.isIgnoringBatteryOptimizations(context.packageName)
  }

  private fun open(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    return try {
      if (activity != null) activity.startActivity(intent)
      else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: Exception) {
      false
    }
  }
}

/** The regex error reaches JS as the Error's message. */
class InvalidPatternException(reason: String) : CodedException("ERR_INVALID_PATTERN", reason, null)

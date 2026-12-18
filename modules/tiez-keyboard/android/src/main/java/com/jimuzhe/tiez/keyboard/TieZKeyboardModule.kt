package com.jimuzhe.tiez.keyboard

import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.view.inputmethod.InputMethodManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

class TieZKeyboardModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("TieZKeyboard")

    Function("preferredLanguages") {
      context.resources.configuration.locales.toLanguageTags().split(",")
    }
    Function("getLanguage") {
      context.getSharedPreferences("TieZ", Context.MODE_PRIVATE).getString("language", "system") ?: "system"
    }
    Function("setLanguage") { tag: String ->
      context.getSharedPreferences("TieZ", Context.MODE_PRIVATE).edit().putString("language", tag).apply()
    }

    // Android IME runs inside the same app sandbox, so shared storage is always available.
    AsyncFunction<String>("appGroupStatus") {
      "ok"
    }

    AsyncFunction<Boolean>("isHistoryEnabled") {
      KeyboardStorage.isHistoryEnabled(context)
    }

    AsyncFunction<String>("readClipboardHistory") {
      val history = KeyboardStorage.readHistory(context) ?: return@AsyncFunction "[]"
      val items = KeyboardStorage.effectiveItems(context, history)
      KeyboardClipboardItem.listToJsonArray(items).toString()
    }

    AsyncFunction("writeHistory") { items: List<String> ->
      KeyboardStorage.replaceHistory(
        context,
        items.map { KeyboardClipboardItem(kind = KeyboardItemKind.TEXT, text = it) }
      )
    }

    AsyncFunction("writeClipboardHistory") { itemsJSON: String ->
      val array = JSONArray(itemsJSON)
      val items = KeyboardClipboardItem.listFromJsonArray(array)
      KeyboardStorage.replaceHistory(context, items)
    }

    AsyncFunction<Unit>("disableHistory") {
      KeyboardConnectionStore.remove(context)
      KeyboardStorage.remove(context, KeyboardStorage.HISTORY_FILE)
      KeyboardStorage.remove(context, KeyboardStorage.REMOTE_FILE)
    }

    AsyncFunction<Boolean>("isAutoRefreshEnabled") {
      val history = KeyboardStorage.readHistory(context) ?: return@AsyncFunction false
      val connId = history.connectionID ?: return@AsyncFunction false
      val stored = KeyboardConnectionStore.read(context) ?: return@AsyncFunction false
      stored.id == connId
    }

    AsyncFunction("setAutoRefresh") { settingsJSON: String? ->
      val history = KeyboardStorage.readHistory(context) ?: return@AsyncFunction
      val nextConnectionId = if (settingsJSON != null) {
        val parsed = KeyboardWebDAVConnection.fromJson(JSONObject(settingsJSON))
          ?: throw CodedException("INVALID_WEBDAV_CONFIG", "Invalid WebDAV connection payload", null)
        if (!parsed.isValidUrl()) {
          throw CodedException("INVALID_WEBDAV_URL", "WebDAV URL must be http or https without embedded credentials", null)
        }
        val id = UUID.randomUUID().toString()
        KeyboardConnectionStore.write(context, parsed.copy(id = id))
        id
      } else {
        if (history.connectionID == null) return@AsyncFunction
        KeyboardConnectionStore.remove(context)
        null
      }

      val updated = history.copy(
        revision = UUID.randomUUID().toString(),
        connectionID = nextConnectionId
      )
      KeyboardStorage.writeHistory(context, updated)
      KeyboardStorage.remove(context, KeyboardStorage.REMOTE_FILE)
    }

    AsyncFunction<Boolean>("isKeyboardAdded") {
      val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        ?: return@AsyncFunction false
      val pkg = context.packageName
      imm.enabledInputMethodList.any { info ->
        info.packageName == pkg &&
          info.serviceName.endsWith("TieZKeyboardService")
      }
    }

    AsyncFunction<Boolean>("isKeyboardSelected") {
      try {
        val current = Settings.Secure.getString(
          context.contentResolver,
          Settings.Secure.DEFAULT_INPUT_METHOD
        ) ?: return@AsyncFunction false
        current.startsWith("${context.packageName}/") &&
          current.endsWith("TieZKeyboardService")
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction<Unit>("openKeyboardSettings") {
      val intent = Intent(Settings.ACTION_INPUT_METHOD_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    }

    AsyncFunction<Unit>("showInputMethodPicker") {
      val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        ?: return@AsyncFunction
      imm.showInputMethodPicker()
    }

    AsyncFunction<Boolean>("isAutoSwitchBackEnabled") {
      KeyboardStorage.isAutoSwitchBackEnabled(context)
    }

    AsyncFunction("setAutoSwitchBack") { enabled: Boolean ->
      KeyboardStorage.setAutoSwitchBackEnabled(context, enabled)
    }
  }
}

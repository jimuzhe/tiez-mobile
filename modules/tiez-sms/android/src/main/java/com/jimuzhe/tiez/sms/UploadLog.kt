package com.jimuzhe.tiez.sms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Codes forwarded (or not) while the app wasn't looking, kept until the app moves them into
 * its list of records uploaded from this phone. Same shape as the iOS ShortcutUploadLog.
 */
object UploadLog {
  private const val KEY = "uploads"
  private const val LIMIT = 20

  @Synchronized
  fun append(context: Context, content: String, sent: Boolean, createdAt: Long = System.currentTimeMillis()) {
    val prefs = RelayConfigStore.prefs(context)
    val entries = parse(prefs.getString(KEY, null))
    entries.put(JSONObject().put("content", content).put("createdAt", createdAt).put("status", if (sent) "sent" else "failed"))
    val kept = JSONArray()
    for (i in maxOf(0, entries.length() - LIMIT) until entries.length()) kept.put(entries.get(i))
    prefs.edit().putString(KEY, kept.toString()).commit()
  }

  /** The entries as JSON (oldest first); clears them. */
  @Synchronized
  fun take(context: Context): String {
    val prefs = RelayConfigStore.prefs(context)
    val entries = parse(prefs.getString(KEY, null))
    prefs.edit().remove(KEY).commit()
    return entries.toString()
  }

  private fun parse(json: String?): JSONArray = try {
    if (json == null) JSONArray() else JSONArray(json)
  } catch (_: Exception) {
    JSONArray()
  }
}

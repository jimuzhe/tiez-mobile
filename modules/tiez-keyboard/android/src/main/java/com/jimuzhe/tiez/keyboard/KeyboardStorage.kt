package com.jimuzhe.tiez.keyboard

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

object KeyboardStorage {
  private const val DIR_NAME = "KeyboardHistory"
  private const val PREFS_NAME = "tiez_keyboard_prefs"
  private const val KEY_AUTO_SWITCH_BACK = "auto_switch_back"
  const val HISTORY_FILE = "history.json"
  const val REMOTE_FILE = "remote.json"

  private val ioLock = Any()

  fun isAutoSwitchBackEnabled(context: Context): Boolean {
    return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .getBoolean(KEY_AUTO_SWITCH_BACK, true)
  }

  fun setAutoSwitchBackEnabled(context: Context, enabled: Boolean) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putBoolean(KEY_AUTO_SWITCH_BACK, enabled)
      .apply()
  }

  fun directory(context: Context): File {
    val dir = File(context.noBackupFilesDir, DIR_NAME)
    if (!dir.exists()) dir.mkdirs()
    return dir
  }

  fun file(context: Context, name: String = HISTORY_FILE): File =
    File(directory(context), name)

  fun isHistoryEnabled(context: Context): Boolean = synchronized(ioLock) {
    file(context, HISTORY_FILE).exists()
  }

  fun readHistory(context: Context): KeyboardHistory? = synchronized(ioLock) {
    val target = file(context, HISTORY_FILE)
    if (!target.exists()) return null
    return try {
      val text = target.readText(Charsets.UTF_8)
      KeyboardHistory.fromJson(JSONObject(text))
    } catch (_: Throwable) {
      null
    }
  }

  fun writeHistory(context: Context, history: KeyboardHistory) = synchronized(ioLock) {
    atomicWrite(file(context, HISTORY_FILE), history.toJson().toString().toByteArray(Charsets.UTF_8))
  }

  fun replaceHistory(context: Context, items: List<KeyboardClipboardItem>) = synchronized(ioLock) {
    val existing = readHistory(context)
    val capped = items.take(KeyboardLimits.ITEM_LIMIT)
    val next = KeyboardHistory(
      revision = UUID.randomUUID().toString(),
      connectionID = existing?.connectionID,
      items = capped,
      updatedAt = if (capped.isEmpty()) null else System.currentTimeMillis()
    )
    writeHistory(context, next)
    remove(context, REMOTE_FILE)
  }

  fun readRemoteCache(context: Context, history: KeyboardHistory): KeyboardRemoteCache? = synchronized(ioLock) {
    val target = file(context, REMOTE_FILE)
    if (!target.exists()) return null
    return try {
      val parsed = KeyboardRemoteCache.fromJson(JSONObject(target.readText(Charsets.UTF_8))) ?: return null
      if (parsed.matches(history)) parsed else null
    } catch (_: Throwable) {
      null
    }
  }

  fun writeRemoteCache(context: Context, cache: KeyboardRemoteCache) = synchronized(ioLock) {
    atomicWrite(file(context, REMOTE_FILE), cache.toJson().toString().toByteArray(Charsets.UTF_8))
  }

  fun effectiveItems(context: Context, history: KeyboardHistory): List<KeyboardClipboardItem> = synchronized(ioLock) {
    readRemoteCache(context, history)?.items ?: history.items
  }

  fun remove(context: Context, name: String) = synchronized(ioLock) {
    val target = file(context, name)
    if (target.exists()) target.delete()
  }

  internal fun atomicWrite(target: File, bytes: ByteArray) {
    val parent = target.parentFile
    if (parent != null && !parent.exists()) parent.mkdirs()
    val tmp = File(parent, "${target.name}.${UUID.randomUUID()}.tmp")
    try {
      FileOutputStream(tmp).use { out ->
        out.write(bytes)
        out.fd.sync()
      }
      if (!tmp.renameTo(target)) {
        tmp.copyTo(target, overwrite = true)
        tmp.delete()
      }
    } catch (err: Throwable) {
      tmp.delete()
      throw err
    }
  }
}

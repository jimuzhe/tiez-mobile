package com.jimuzhe.tiez.keyboard

import org.json.JSONArray
import org.json.JSONObject

object KeyboardLimits {
  const val ITEM_LIMIT = 30
  const val TEXT_LIMIT = 16_384
  const val LONG_TEXT_LIMIT = 512 * 1024
  const val DIRECT_COMMIT_LIMIT = 128 * 1024
  const val INLINE_MEDIA_BUDGET = 2 * 1024 * 1024
  const val HTML_LIMIT = 2 * 1024 * 1024
  const val IMAGE_LIMIT = 8 * 1024 * 1024
  const val REMOTE_MEDIA_FORMAT = 3
}

enum class KeyboardItemKind(val wireName: String) {
  TEXT("text"),
  RICH_TEXT("richText"),
  IMAGE("image");

  companion object {
    fun fromWire(value: String?): KeyboardItemKind = when (value) {
      "richText" -> RICH_TEXT
      "image" -> IMAGE
      else -> TEXT
    }
  }
}

data class KeyboardClipboardItem(
  val kind: KeyboardItemKind = KeyboardItemKind.TEXT,
  val text: String = "",
  val preview: String? = null,
  val html: String? = null,
  val image: String? = null,
  val blobHash: String? = null,
  val contentBlobHash: String? = null,
  val timestamp: Double? = null,
  val isPinned: Boolean = false
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("kind", kind.wireName)
    put("text", text)
    if (preview != null) put("preview", preview)
    if (html != null) put("html", html)
    if (image != null) put("image", image)
    if (blobHash != null) put("blobHash", blobHash)
    if (contentBlobHash != null) put("contentBlobHash", contentBlobHash)
    if (timestamp != null) put("timestamp", timestamp)
    if (isPinned) put("isPinned", true)
  }

  companion object {
    fun fromJsonElement(raw: Any?): KeyboardClipboardItem? = when (raw) {
      is String -> KeyboardClipboardItem(text = raw)
      is JSONObject -> {
        val kind = KeyboardItemKind.fromWire(raw.optStringOrNull("kind"))
        val text = raw.optStringOrNull("text") ?: ""
        KeyboardClipboardItem(
          kind = kind,
          text = text,
          preview = raw.optStringOrNull("preview"),
          html = raw.optStringOrNull("html"),
          image = raw.optStringOrNull("image"),
          blobHash = raw.optStringOrNull("blobHash"),
          contentBlobHash = raw.optStringOrNull("contentBlobHash"),
          timestamp = raw.optDoubleOrNull("timestamp"),
          isPinned = raw.optBoolean("isPinned", false)
        )
      }
      else -> null
    }

    fun listFromJsonArray(array: JSONArray): List<KeyboardClipboardItem> {
      val result = ArrayList<KeyboardClipboardItem>(array.length())
      for (i in 0 until array.length()) {
        val item = fromJsonElement(array.opt(i))
        if (item != null) result.add(item)
      }
      return result
    }

    fun listToJsonArray(items: List<KeyboardClipboardItem>): JSONArray {
      val array = JSONArray()
      for (item in items) array.put(item.toJson())
      return array
    }
  }
}

data class KeyboardHistory(
  val revision: String?,
  val connectionID: String?,
  val items: List<KeyboardClipboardItem>,
  val updatedAt: Long?
) {
  fun toJson(): JSONObject = JSONObject().apply {
    if (revision != null) put("revision", revision)
    if (connectionID != null) put("connectionID", connectionID)
    put("items", KeyboardClipboardItem.listToJsonArray(items))
    if (updatedAt != null) put("updatedAt", updatedAt)
  }

  companion object {
    fun fromJson(obj: JSONObject): KeyboardHistory {
      val itemsArray = obj.optJSONArray("items") ?: JSONArray()
      return KeyboardHistory(
        revision = obj.optStringOrNull("revision"),
        connectionID = obj.optStringOrNull("connectionID"),
        items = KeyboardClipboardItem.listFromJsonArray(itemsArray),
        updatedAt = obj.optLongOrNull("updatedAt")
      )
    }
  }
}

data class KeyboardDeviceHead(
  val latestOpSeq: Long?,
  val snapshotOpSeq: Long?,
  val snapshotUpdatedAt: Long?
) {
  fun toJson(): JSONObject = JSONObject().apply {
    if (latestOpSeq != null) put("latest_op_seq", latestOpSeq)
    if (snapshotOpSeq != null) put("snapshot_op_seq", snapshotOpSeq)
    if (snapshotUpdatedAt != null) put("snapshot_updated_at", snapshotUpdatedAt)
  }

  companion object {
    fun fromJson(obj: JSONObject): KeyboardDeviceHead = KeyboardDeviceHead(
      latestOpSeq = obj.optLongOrNull("latest_op_seq"),
      snapshotOpSeq = obj.optLongOrNull("snapshot_op_seq"),
      snapshotUpdatedAt = obj.optLongOrNull("snapshot_updated_at")
    )
  }
}

data class KeyboardRemoteCache(
  val revision: String?,
  val connectionID: String,
  val devices: Map<String, KeyboardDeviceHead>,
  val items: List<KeyboardClipboardItem>,
  val fetchedAt: Long,
  val format: Int?
) {
  fun matches(history: KeyboardHistory): Boolean =
    revision == history.revision && connectionID == history.connectionID

  fun toJson(): JSONObject = JSONObject().apply {
    if (revision != null) put("revision", revision)
    put("connectionID", connectionID)
    val devicesObj = JSONObject()
    for ((k, v) in devices) devicesObj.put(k, v.toJson())
    put("devices", devicesObj)
    put("items", KeyboardClipboardItem.listToJsonArray(items))
    put("fetchedAt", fetchedAt)
    if (format != null) put("format", format)
  }

  companion object {
    fun fromJson(obj: JSONObject): KeyboardRemoteCache? {
      val connectionID = obj.optStringOrNull("connectionID") ?: return null
      val devicesObj = obj.optJSONObject("devices") ?: JSONObject()
      val devices = LinkedHashMap<String, KeyboardDeviceHead>()
      val keys = devicesObj.keys()
      while (keys.hasNext()) {
        val key = keys.next()
        val headObj = devicesObj.optJSONObject(key) ?: continue
        devices[key] = KeyboardDeviceHead.fromJson(headObj)
      }
      val itemsArray = obj.optJSONArray("items") ?: JSONArray()
      val fetchedAt = obj.optLongOrNull("fetchedAt") ?: 0L
      return KeyboardRemoteCache(
        revision = obj.optStringOrNull("revision"),
        connectionID = connectionID,
        devices = devices,
        items = KeyboardClipboardItem.listFromJsonArray(itemsArray),
        fetchedAt = fetchedAt,
        format = obj.optIntOrNull("format")
      )
    }
  }
}

internal fun JSONObject.optStringOrNull(key: String): String? {
  if (!has(key) || isNull(key)) return null
  return optString(key)
}

internal fun JSONObject.optLongOrNull(key: String): Long? {
  if (!has(key) || isNull(key)) return null
  val raw = opt(key) ?: return null
  return when (raw) {
    is Number -> raw.toLong()
    is String -> raw.toLongOrNull()
    else -> null
  }
}

internal fun JSONObject.optIntOrNull(key: String): Int? {
  if (!has(key) || isNull(key)) return null
  val raw = opt(key) ?: return null
  return when (raw) {
    is Number -> raw.toInt()
    is String -> raw.toIntOrNull()
    else -> null
  }
}

internal fun JSONObject.optDoubleOrNull(key: String): Double? {
  if (!has(key) || isNull(key)) return null
  val raw = opt(key) ?: return null
  return when (raw) {
    is Number -> raw.toDouble()
    is String -> raw.toDoubleOrNull()
    else -> null
  }
}

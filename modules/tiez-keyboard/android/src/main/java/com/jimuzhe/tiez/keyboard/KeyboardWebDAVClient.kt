package com.jimuzhe.tiez.keyboard

import android.net.Uri
import android.os.SystemClock
import android.util.Base64
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.coroutines.coroutineContext

sealed class KeyboardWebDAVException(message: String) : Exception(message) {
  class IncompleteSync(message: String = "Incomplete sync") : KeyboardWebDAVException(message)
  class EncryptionMismatch(message: String = "Encryption key mismatch") : KeyboardWebDAVException(message)
  class AssetTooLarge(message: String = "Asset exceeds keyboard limit") : KeyboardWebDAVException(message)
  class NetworkFailure(message: String = "WebDAV request failed") : KeyboardWebDAVException(message)
}

private data class RemoteWebDAVItem(
  val contentType: String,
  val content: String,
  val preview: String?,
  val contentHash: Long?,
  val contentBlobHash: String?,
  val htmlContent: String?,
  val htmlBlobHash: String?,
  val isPinned: Boolean,
  val pinnedOrder: Long,
  val deletedAt: Long?,
  val timestamp: Long
) {
  val isDeleted: Boolean get() = (deletedAt ?: 0L) > 0L
  val isSupported: Boolean get() = contentType in SUPPORTED_TYPES
  val changeTime: Long get() = maxOf(timestamp, deletedAt ?: 0L)

  val dedupKey: String
    get() {
      if (contentHash != null && contentHash != 0L) return "$contentType:$contentHash"
      val normalized = content.replace("\r\n", "\n").replace("\r", "\n")
      val hash = KeyboardWebDAVClient.fnv1a32(normalized.toByteArray(Charsets.UTF_8))
      val nonZero = if (hash == 0u) 1u else hash
      return "$contentType:$nonZero"
    }

  companion object {
    private val SUPPORTED_TYPES = setOf("text", "url", "code", "rich_text", "image")

    fun fromJson(obj: JSONObject): RemoteWebDAVItem? {
      val contentType = obj.optStringOrNull("content_type") ?: return null
      val timestamp = obj.optLongOrNull("timestamp") ?: return null
      return RemoteWebDAVItem(
        contentType = contentType,
        content = obj.optStringOrNull("content") ?: "",
        preview = obj.optStringOrNull("preview"),
        contentHash = obj.optLongOrNull("content_hash"),
        contentBlobHash = obj.optStringOrNull("content_blob_hash"),
        htmlContent = obj.optStringOrNull("html_content"),
        htmlBlobHash = obj.optStringOrNull("html_blob_hash"),
        isPinned = obj.optBoolean("is_pinned", false),
        pinnedOrder = obj.optLongOrNull("pinned_order") ?: 0L,
        deletedAt = obj.optLongOrNull("deleted_at"),
        timestamp = timestamp
      )
    }
  }
}

private data class RemoteWebDAVBatch(
  val deviceId: String,
  val latestOpSeq: Long?,
  val seq: Long?,
  val entries: List<RemoteWebDAVItem>
) {
  companion object {
    fun fromJson(obj: JSONObject): RemoteWebDAVBatch? {
      val deviceId = obj.optStringOrNull("device_id") ?: return null
      val entriesArr = obj.optJSONArray("entries")
      val entries = ArrayList<RemoteWebDAVItem>(entriesArr?.length() ?: 0)
      if (entriesArr != null) {
        for (i in 0 until entriesArr.length()) {
          val entryObj = entriesArr.optJSONObject(i) ?: continue
          RemoteWebDAVItem.fromJson(entryObj)?.let { entries.add(it) }
        }
      }
      return RemoteWebDAVBatch(
        deviceId = deviceId,
        latestOpSeq = obj.optLongOrNull("latest_op_seq"),
        seq = obj.optLongOrNull("seq"),
        entries = entries
      )
    }
  }
}

/**
 * Lightweight WebDAV sync client matching TieZ's v1 sync & E2EE wire format
 * (`src/lib/e2eCore.ts` and `plugins/clipboard-keyboard/KeyboardWebDAVClient.swift`).
 */
class KeyboardWebDAVClient(private val connection: KeyboardWebDAVConnection) {
  private val key: SecretKey?
  private val deadlineMs: Long = SystemClock.elapsedRealtime() + TOTAL_TIMEOUT_MS
  private val basicAuthHeader: String?

  init {
    if (!connection.isValidUrl()) {
      throw KeyboardWebDAVException.NetworkFailure("Invalid WebDAV URL")
    }
    key = deriveWebDAVKey(connection.e2eKey)
    basicAuthHeader = if (connection.username.isNotEmpty()) {
      val raw = "${connection.username}:${connection.password}".toByteArray(Charsets.UTF_8)
      "Basic " + Base64.encodeToString(raw, Base64.NO_WRAP)
    } else {
      null
    }
  }

  suspend fun fetch(history: KeyboardHistory, cached: KeyboardRemoteCache?): KeyboardRemoteCache =
    withContext(Dispatchers.IO) {
      val connectionID = connection.id
      if (connectionID.isNullOrEmpty() || history.connectionID != connectionID) {
        throw KeyboardWebDAVException.IncompleteSync()
      }

      val headObj = readJson(listOf("head.json"))
      val devicesObj = headObj.optJSONObject("devices") ?: JSONObject()
      val devices = LinkedHashMap<String, KeyboardDeviceHead>()
      val keyIter = devicesObj.keys()
      while (keyIter.hasNext()) {
        val deviceId = keyIter.next()
        if (deviceId == connection.deviceID) continue
        val dObj = devicesObj.optJSONObject(deviceId) ?: continue
        devices[deviceId] = KeyboardDeviceHead.fromJson(dObj)
      }

      if (cached != null &&
        cached.devices == devices &&
        cached.format == KeyboardLimits.REMOTE_MEDIA_FORMAT
      ) {
        return@withContext cached
      }

      val entries = LinkedHashMap<String, RemoteWebDAVItem>()
      var matchedDevices = 0
      for (deviceId in devices.keys.sorted()) {
        val deviceHead = devices[deviceId] ?: continue
        try {
          val deviceEntries = readDevice(deviceId, deviceHead)
          matchedDevices += 1
          for (item in deviceEntries) {
            val current = entries[item.dedupKey]
            if (current != null && (
                current.changeTime > item.changeTime ||
                  (current.changeTime == item.changeTime && current.isDeleted)
                )
            ) {
              continue
            }
            entries[item.dedupKey] = item
          }
        } catch (_: KeyboardWebDAVException.EncryptionMismatch) {
          continue
        }
      }

      if (matchedDevices == 0 && devices.isNotEmpty()) {
        throw KeyboardWebDAVException.EncryptionMismatch()
      }

      val items = ArrayList<KeyboardClipboardItem>(KeyboardLimits.ITEM_LIMIT)
      val seenText = HashSet<String>()
      var inlineBudget = KeyboardLimits.INLINE_MEDIA_BUDGET
      val latest = entries.entries
        .filter { !it.value.isDeleted }
        .sortedWith(
          compareByDescending<Map.Entry<String, RemoteWebDAVItem>> { if (it.value.isPinned) 1 else 0 }
            .thenByDescending { if (it.value.isPinned) it.value.pinnedOrder else 0L }
            .thenByDescending { it.value.timestamp }
            .thenBy { it.key }
        )

      for ((_, item) in latest) {
        if (items.size == KeyboardLimits.ITEM_LIMIT) break
        if (item.contentType == "image") {
          var inlineImage: String? = null
          if (item.contentBlobHash == null &&
            item.content.startsWith("data:image/")
          ) {
            val byteCount = item.content.toByteArray(Charsets.UTF_8).size
            if (byteCount <= inlineBudget) {
              inlineImage = item.content
              inlineBudget -= byteCount
            }
          }
          if (inlineImage != null || item.contentBlobHash != null) {
            items.add(
              KeyboardClipboardItem(
                kind = KeyboardItemKind.IMAGE,
                text = "",
                image = inlineImage,
                blobHash = item.contentBlobHash,
                timestamp = item.timestamp.toDouble(),
                isPinned = item.isPinned
              )
            )
          }
          continue
        }

        var html: String? = null
        if (item.contentType == "rich_text" && !item.htmlContent.isNullOrEmpty()) {
          val byteCount = item.htmlContent.toByteArray(Charsets.UTF_8).size
          if (byteCount <= inlineBudget) {
            html = item.htmlContent
            inlineBudget -= byteCount
          }
        }
        val htmlHash = if (item.contentType == "rich_text") item.htmlBlobHash else null
        var text = item.content
        if (!item.contentBlobHash.isNullOrEmpty()) {
          val data = readBlob(kind = "content", hash = item.contentBlobHash, maxBytes = KeyboardLimits.TEXT_LIMIT * 3)
          text = data?.toString(Charsets.UTF_8) ?: ""
        }
        val previewSnippet = (item.preview?.trim()?.takeIf { it.isNotEmpty() }
          ?: text.take(160).trim().takeIf { it.isNotEmpty() })?.take(160)
        if (text.length > KeyboardLimits.TEXT_LIMIT) text = ""
        val normalizedText = text.trim()
        if (html != null || htmlHash != null) {
          if (normalizedText.isNotEmpty() && !seenText.add(normalizedText)) {
            continue
          }
          items.add(
            KeyboardClipboardItem(
              kind = KeyboardItemKind.RICH_TEXT,
              text = text,
              preview = if (normalizedText.isEmpty()) previewSnippet else null,
              html = html,
              blobHash = htmlHash,
              contentBlobHash = if (normalizedText.isEmpty()) item.contentBlobHash else null,
              timestamp = item.timestamp.toDouble(),
              isPinned = item.isPinned
            )
          )
        } else if (normalizedText.isNotEmpty() && seenText.add(normalizedText)) {
          items.add(
            KeyboardClipboardItem(
              kind = KeyboardItemKind.TEXT,
              text = text,
              timestamp = item.timestamp.toDouble(),
              isPinned = item.isPinned
            )
          )
        } else if (normalizedText.isEmpty() && !item.contentBlobHash.isNullOrEmpty() && seenText.add("blob:${item.contentBlobHash}")) {
          items.add(
            KeyboardClipboardItem(
              kind = KeyboardItemKind.TEXT,
              text = "",
              preview = previewSnippet,
              contentBlobHash = item.contentBlobHash,
              timestamp = item.timestamp.toDouble(),
              isPinned = item.isPinned
            )
          )
        }
      }

      KeyboardRemoteCache(
        revision = history.revision,
        connectionID = connectionID,
        devices = devices,
        items = items,
        fetchedAt = System.currentTimeMillis(),
        format = KeyboardLimits.REMOTE_MEDIA_FORMAT
      )
    }

  suspend fun fetchAsset(item: KeyboardClipboardItem): ByteArray = withContext(Dispatchers.IO) {
    val hash = item.blobHash
    if (hash.isNullOrEmpty() || item.kind == KeyboardItemKind.TEXT) {
      throw KeyboardWebDAVException.IncompleteSync()
    }
    val limit = if (item.kind == KeyboardItemKind.IMAGE) {
      ((KeyboardLimits.IMAGE_LIMIT + 2) / 3) * 4 + 128
    } else {
      KeyboardLimits.HTML_LIMIT
    }
    val kind = if (item.kind == KeyboardItemKind.IMAGE) "image" else "html"
    readBlob(kind = kind, hash = hash, maxBytes = limit)
      ?: throw KeyboardWebDAVException.AssetTooLarge()
  }

  suspend fun fetchContentText(hash: String): String = withContext(Dispatchers.IO) {
    val data = readBlob(kind = "content", hash = hash, maxBytes = KeyboardLimits.LONG_TEXT_LIMIT)
      ?: throw KeyboardWebDAVException.AssetTooLarge()
    data.toString(Charsets.UTF_8)
  }

  private suspend fun readBlob(kind: String, hash: String, maxBytes: Int): ByteArray? {
    if (hash.length < 2 || !hash.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) {
      throw KeyboardWebDAVException.IncompleteSync()
    }
    val bytes = download(
      listOf("blobs", hash.substring(0, 2), "${kind}_${hash}.blob"),
      maxBytes = maxBytes + 32
    ) ?: return null
    val data = openEnvelope(bytes, kind = "blob", key = key)
    return if (data.size <= maxBytes) data else null
  }

  private suspend fun readDevice(deviceId: String, head: KeyboardDeviceHead): List<RemoteWebDAVItem> = coroutineScope {
    val items = ArrayList<RemoteWebDAVItem>()
    var sequence = head.snapshotOpSeq ?: 0L
    if ((head.snapshotUpdatedAt ?: 0L) > 0L) {
      val snapshotObj = readJson(listOf("devices", "$deviceId.json"), kind = "snapshot")
      val snapshot = RemoteWebDAVBatch.fromJson(snapshotObj)
        ?: throw KeyboardWebDAVException.IncompleteSync()
      if (snapshot.deviceId != deviceId) throw KeyboardWebDAVException.IncompleteSync()
      sequence = snapshot.latestOpSeq ?: sequence
      items.addAll(snapshot.entries.filter { it.isSupported })
    }
    val end = head.latestOpSeq ?: 0L
    if (sequence < 0L) throw KeyboardWebDAVException.IncompleteSync()

    if (end - sequence > MAX_OPS_TO_REPLAY) {
      sequence = end - MAX_OPS_TO_REPLAY
    }

    while (sequence < end) {
      val lastInWindow = sequence + minOf(4L, end - sequence)
      val tasks = ((sequence + 1L)..lastInWindow).map { cursor ->
        async(Dispatchers.IO) {
          val name = "${deviceId}__${String.format(Locale.US, "%020d", cursor)}.json"
          val batchObj = readJson(listOf("ops", name), kind = "ops")
          val batch = RemoteWebDAVBatch.fromJson(batchObj)
            ?: throw KeyboardWebDAVException.IncompleteSync()
          if (batch.deviceId != deviceId || batch.seq != cursor) {
            throw KeyboardWebDAVException.IncompleteSync()
          }
          cursor to batch.entries.filter { it.isSupported }
        }
      }
      val batches = tasks.awaitAll().sortedBy { it.first }
      for ((_, batchEntries) in batches) {
        items.addAll(batchEntries)
      }
      sequence = lastInWindow
    }
    items
  }

  private suspend fun readJson(path: List<String>, kind: String? = null): JSONObject {
    val data = download(path, maxBytes = 8 * 1024 * 1024)
      ?: throw KeyboardWebDAVException.IncompleteSync()
    val plaintext = if (kind != null) openEnvelope(data, kind = kind, key = key) else data
    return try {
      JSONObject(String(plaintext, Charsets.UTF_8))
    } catch (_: Throwable) {
      throw KeyboardWebDAVException.IncompleteSync()
    }
  }

  private suspend fun download(path: List<String>, maxBytes: Int): ByteArray? {
    coroutineContext.ensureActive()
    var currentUrl = buildTargetUrl(path)

    for (hop in 0..MAX_REDIRECTS) {
      coroutineContext.ensureActive()
      val remaining = (deadlineMs - SystemClock.elapsedRealtime()).toInt()
      if (remaining <= 0) throw KeyboardWebDAVException.NetworkFailure("Timed out")

      val conn = (currentUrl.openConnection() as HttpURLConnection)
      try {
        conn.requestMethod = "GET"
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = remaining
        conn.readTimeout = remaining
        conn.setRequestProperty("Cache-Control", "no-cache")
        if (basicAuthHeader != null) {
          conn.setRequestProperty("Authorization", basicAuthHeader)
        }

        val status = conn.responseCode
        if (status in REDIRECT_CODES) {
          val location = conn.getHeaderField("Location")
            ?: throw KeyboardWebDAVException.NetworkFailure("Redirect without Location")
          val nextUrl = resolveSameOriginRedirect(currentUrl, location)
            ?: throw KeyboardWebDAVException.NetworkFailure("Blocked cross-origin redirect")
          currentUrl = nextUrl
          continue
        }

        if (status !in 200..299) {
          throw KeyboardWebDAVException.NetworkFailure("HTTP $status")
        }

        val contentLength = conn.contentLengthLong
        if (contentLength > maxBytes) return null

        conn.inputStream.use { input ->
          val out = ByteArrayOutputStream()
          val buf = ByteArray(16 * 1024)
          var total = 0
          while (true) {
            coroutineContext.ensureActive()
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) return null
            out.write(buf, 0, n)
          }
          return out.toByteArray()
        }
      } catch (e: CancellationException) {
        throw e
      } catch (e: KeyboardWebDAVException) {
        throw e
      } catch (e: IOException) {
        throw KeyboardWebDAVException.NetworkFailure(e.message ?: "I/O error")
      } finally {
        conn.disconnect()
      }
    }
    throw KeyboardWebDAVException.NetworkFailure("Too many redirects")
  }

  private fun buildTargetUrl(path: List<String>): URL {
    val baseSegments = connection.basePath.split('/').filter { it.isNotEmpty() }
    val allSegments = baseSegments + path
    for (seg in allSegments) {
      if (seg == "." || seg == ".." || seg.contains('/') || seg.contains('\\')) {
        throw KeyboardWebDAVException.NetworkFailure("Invalid path segment")
      }
    }
    val builder = Uri.parse(connection.url).buildUpon()
    for (seg in allSegments) {
      builder.appendPath(seg)
    }
    return URL(builder.build().toString())
  }

  companion object {
    private const val TOTAL_TIMEOUT_MS = 10_000L
    private const val MAX_OPS_TO_REPLAY = 64L
    private const val MAX_REDIRECTS = 5
    private const val GCM_TAG_BITS = 128
    private const val NONCE_LEN = 12
    private val MAGIC = byteArrayOf('T'.code.toByte(), 'Z'.code.toByte(), 'E'.code.toByte(), '1'.code.toByte())
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)

    fun resolveSameOriginRedirect(from: URL, location: String): URL? {
      return try {
        val next = URI(from.toExternalForm()).resolve(location)
        val fromUri = URI(from.toExternalForm())
        val sameScheme = next.scheme.equals(fromUri.scheme, ignoreCase = true)
        val sameHost = next.host != null && next.host.equals(fromUri.host, ignoreCase = true)
        val samePort = effectivePort(next) == effectivePort(fromUri)
        if (!sameScheme || !sameHost || !samePort || next.rawUserInfo != null) null else next.toURL()
      } catch (_: Throwable) {
        null
      }
    }

    private fun effectivePort(uri: URI): Int {
      if (uri.port != -1) return uri.port
      return when (uri.scheme?.lowercase()) {
        "https" -> 443
        "http" -> 80
        else -> -1
      }
    }

    fun fnv1a32(bytes: ByteArray): UInt {
      var hash = 2_166_136_261u
      for (b in bytes) {
        hash = (hash xor (b.toUInt() and 0xFFu)) * 16_777_619u
      }
      return hash
    }

    // Matches TieZ WebDAV v1 E2EE wire format in src/lib/e2eCore.ts.
    fun deriveWebDAVKey(encoded: String): SecretKey? {
      val trimmed = encoded.trim()
      if (trimmed.isEmpty()) return null
      val standard = trimmed.replace('-', '+').replace('_', '/')
      val padLen = (4 - standard.length % 4) % 4
      val padded = standard + "=".repeat(padLen)
      val master = try {
        Base64.decode(padded, Base64.DEFAULT)
      } catch (_: IllegalArgumentException) {
        throw KeyboardWebDAVException.EncryptionMismatch()
      }
      if (master.size != 32) throw KeyboardWebDAVException.EncryptionMismatch()
      val mac = Mac.getInstance("HmacSHA256")
      mac.init(SecretKeySpec(master, "HmacSHA256"))
      val derived = mac.doFinal("tiez-e2e-v1 webdav".toByteArray(Charsets.UTF_8))
      return SecretKeySpec(derived, "AES")
    }

    fun openEnvelope(bytes: ByteArray, kind: String, key: SecretKey?): ByteArray {
      val sealed = bytes.size >= MAGIC.size &&
        bytes[0] == MAGIC[0] &&
        bytes[1] == MAGIC[1] &&
        bytes[2] == MAGIC[2] &&
        bytes[3] == MAGIC[3]
      if (!sealed && key == null) return bytes
      if (!sealed || key == null || bytes.size < MAGIC.size + NONCE_LEN + 16) {
        throw KeyboardWebDAVException.EncryptionMismatch()
      }
      return try {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val spec = GCMParameterSpec(GCM_TAG_BITS, bytes, MAGIC.size, NONCE_LEN)
        cipher.init(Cipher.DECRYPT_MODE, key, spec)
        cipher.updateAAD("tiez-e2e-v1/$kind".toByteArray(Charsets.UTF_8))
        cipher.doFinal(bytes, MAGIC.size + NONCE_LEN, bytes.size - MAGIC.size - NONCE_LEN)
      } catch (_: Throwable) {
        throw KeyboardWebDAVException.EncryptionMismatch()
      }
    }
  }
}

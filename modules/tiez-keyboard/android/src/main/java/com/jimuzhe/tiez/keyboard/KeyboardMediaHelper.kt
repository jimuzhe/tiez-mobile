package com.jimuzhe.tiez.keyboard

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class KeyboardMediaFileProvider : FileProvider()

data class PreparedKeyboardImage(
  val uri: Uri,
  val mimeType: String
)

object KeyboardMediaHelper {
  private const val MEDIA_CACHE_DIR = "tiez_keyboard_media"
  private const val MAX_CACHED_FILES = 6
  private val DATA_URL_PREFIX = "data:image/".toByteArray(Charsets.UTF_8)

  fun extractImageBytes(content: ByteArray): ByteArray {
    val raw = if (startsWithPrefix(content, DATA_URL_PREFIX)) {
      val commaIdx = content.indexOf(','.code.toByte())
      if (commaIdx <= 0) throw KeyboardWebDAVException.IncompleteSync("Malformed data URL")
      val header = String(content, 0, commaIdx, Charsets.UTF_8)
      if (!header.endsWith(";base64")) throw KeyboardWebDAVException.IncompleteSync("Unsupported data URL")
      val b64 = String(content, commaIdx + 1, content.size - commaIdx - 1, Charsets.UTF_8)
      try {
        Base64.decode(b64, Base64.DEFAULT)
      } catch (_: IllegalArgumentException) {
        throw KeyboardWebDAVException.IncompleteSync("Invalid base64 image")
      }
    } else {
      content
    }
    if (raw.isEmpty()) throw KeyboardWebDAVException.IncompleteSync("Empty image")
    if (raw.size > KeyboardLimits.IMAGE_LIMIT) throw KeyboardWebDAVException.AssetTooLarge()
    return raw
  }

  fun detectImageMimeType(bytes: ByteArray): String? {
    if (bytes.size < 12) return null
    // Reject PDFs masquerading as image blobs.
    if (bytes[0] == 0x25.toByte() && bytes[1] == 0x50.toByte() &&
      bytes[2] == 0x44.toByte() && bytes[3] == 0x46.toByte()
    ) {
      return null
    }
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    if (opts.outWidth <= 0 || opts.outHeight <= 0) return null
    val mime = opts.outMimeType?.lowercase()
    return when {
      mime == "image/png" || mime == "image/jpeg" || mime == "image/gif" || mime == "image/webp" -> mime
      bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() -> "image/png"
      bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() -> "image/jpeg"
      bytes[0] == 0x47.toByte() && bytes[1] == 0x49.toByte() && bytes[2] == 0x46.toByte() -> "image/gif"
      bytes[0] == 0x52.toByte() && bytes[1] == 0x49.toByte() && bytes[8] == 0x57.toByte() -> "image/webp"
      else -> "image/png"
    }
  }

  fun writeTempImageForShare(context: Context, content: ByteArray): PreparedKeyboardImage {
    val imageBytes = extractImageBytes(content)
    val mime = detectImageMimeType(imageBytes)
      ?: throw KeyboardWebDAVException.IncompleteSync("Invalid image data")
    val ext = when (mime) {
      "image/jpeg" -> "jpg"
      "image/gif" -> "gif"
      "image/webp" -> "webp"
      else -> "png"
    }
    val dir = File(context.cacheDir, MEDIA_CACHE_DIR)
    if (!dir.exists()) dir.mkdirs()
    pruneOldFiles(dir)

    val outFile = File(dir, "clip_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}.$ext")
    FileOutputStream(outFile).use { it.write(imageBytes) }
    val authority = "${context.packageName}.tiezkeyboard.fileprovider"
    val uri = FileProvider.getUriForFile(context, authority, outFile)
    return PreparedKeyboardImage(uri = uri, mimeType = mime)
  }

  fun decodeThumbnailFromDataUrl(dataUrl: String, maxPx: Int = 120): Bitmap? {
    val comma = dataUrl.indexOf(',')
    if (comma <= 0 || comma >= dataUrl.length - 1) return null
    val bytes = try {
      Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
    } catch (_: Throwable) {
      return null
    }
    if (bytes.isEmpty()) return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

    var sample = 1
    while (bounds.outWidth / (sample * 2) >= maxPx && bounds.outHeight / (sample * 2) >= maxPx) {
      sample *= 2
    }
    val decodeOpts = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.RGB_565
    }
    return try {
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts)
    } catch (_: Throwable) {
      null
    }
  }

  private fun pruneOldFiles(dir: File) {
    val files = dir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
    if (files.size <= MAX_CACHED_FILES) return
    for (stale in files.drop(MAX_CACHED_FILES)) {
      stale.delete()
    }
  }

  private fun startsWithPrefix(data: ByteArray, prefix: ByteArray): Boolean {
    if (data.size < prefix.size) return false
    for (i in prefix.indices) {
      if (data[i] != prefix[i]) return false
    }
    return true
  }
}

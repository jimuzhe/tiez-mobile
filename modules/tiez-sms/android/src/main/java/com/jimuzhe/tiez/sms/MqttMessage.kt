package com.jimuzhe.tiez.sms

import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The MQTT message the desktop expects, sealed when an end-to-end key is set.
 * Byte-compatible with src/lib/e2eCore.ts and modules/tiez-shortcuts/ios/MqttSeal.swift (format v1).
 */
object MqttMessage {
  fun payload(text: String, e2eKey: String, device: String = "", nowMs: Long = System.currentTimeMillis()): ByteArray {
    val key = MqttSeal.key(e2eKey)
    val body = JSONObject()
      .put("msg", text)
      .put("sender", "mobile")
      .put("timestamp", nowMs)
    // The phone's name, left out when unnamed so older desktops see the same message as before.
    if (device.isNotBlank()) body.put("device", device.trim())
    if (key != null) body.put("id", MqttSeal.randomHex(8))
    val json = body.toString().toByteArray(Charsets.UTF_8)
    return if (key == null) json else MqttSeal.seal(json, key).toByteArray(Charsets.UTF_8)
  }
}

object MqttSeal {
  private val magic = byteArrayOf(0x54, 0x5A, 0x45, 0x31) // "TZE1"
  private val random = SecureRandom()

  /** Null when no key is set. The key is base64 (standard or URL-safe, padding optional) of 32 bytes. */
  fun key(encoded: String): ByteArray? {
    val compact = encoded.filterNot { it.isWhitespace() }
    if (compact.isEmpty()) return null
    val master = Base64Lite.decode(compact)
    if (master == null || master.size != 32) throw RelayException(RelayError.INVALID_KEY)
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(master, "HmacSHA256"))
    return mac.doFinal("tiez-e2e-v1 mqtt".toByteArray(Charsets.UTF_8))
  }

  /** "tze1:" + base64(magic | nonce | ciphertext | tag). */
  fun seal(plaintext: ByteArray, key: ByteArray, nonce: ByteArray = randomBytes(12)): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
    cipher.updateAAD("tiez-e2e-v1/mqtt".toByteArray(Charsets.UTF_8))
    return "tze1:" + Base64Lite.encode(magic + nonce + cipher.doFinal(plaintext))
  }

  fun randomHex(count: Int): String = randomBytes(count).joinToString("") { "%02x".format(it) }

  private fun randomBytes(count: Int) = ByteArray(count).also { random.nextBytes(it) }
}

/**
 * Standard base64 out; standard or URL-safe, padded or not, in. Written out because
 * java.util.Base64 needs API 26 and android.util.Base64 is a stub in JVM unit tests.
 */
internal object Base64Lite {
  private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

  fun encode(bytes: ByteArray): String {
    val out = StringBuilder((bytes.size + 2) / 3 * 4)
    var i = 0
    while (i < bytes.size) {
      val b0 = bytes[i].toInt() and 0xFF
      val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xFF else 0
      val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xFF else 0
      out.append(ALPHABET[b0 shr 2])
      out.append(ALPHABET[(b0 and 0x03) shl 4 or (b1 shr 4)])
      out.append(if (i + 1 < bytes.size) ALPHABET[(b1 and 0x0F) shl 2 or (b2 shr 6)] else '=')
      out.append(if (i + 2 < bytes.size) ALPHABET[b2 and 0x3F] else '=')
      i += 3
    }
    return out.toString()
  }

  fun decode(text: String): ByteArray? {
    val clean = text.trimEnd('=').replace('-', '+').replace('_', '/')
    if (clean.length % 4 == 1) return null
    val out = java.io.ByteArrayOutputStream(clean.length * 3 / 4)
    var buffer = 0
    var bits = 0
    for (char in clean) {
      val value = ALPHABET.indexOf(char)
      if (value < 0) return null
      buffer = buffer shl 6 or value
      bits += 6
      if (bits >= 8) {
        bits -= 8
        out.write(buffer shr bits and 0xFF)
      }
    }
    return out.toByteArray()
  }
}

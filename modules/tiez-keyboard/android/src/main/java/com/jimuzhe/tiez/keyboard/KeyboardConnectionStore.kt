package com.jimuzhe.tiez.keyboard

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class KeyboardWebDAVConnection(
  val id: String?,
  val url: String,
  val basePath: String,
  val username: String,
  val password: String,
  val e2eKey: String,
  val deviceID: String
) {
  fun isValidUrl(): Boolean {
    return try {
      val uri = URI(url)
      val scheme = uri.scheme?.lowercase() ?: return false
      (scheme == "https" || scheme == "http") &&
        !uri.host.isNullOrBlank() &&
        uri.rawUserInfo == null &&
        uri.rawQuery == null &&
        uri.rawFragment == null
    } catch (_: Throwable) {
      false
    }
  }

  fun toJson(): JSONObject = JSONObject().apply {
    if (id != null) put("id", id)
    put("url", url)
    put("basePath", basePath)
    put("username", username)
    put("password", password)
    put("e2eKey", e2eKey)
    put("deviceID", deviceID)
  }

  companion object {
    fun fromJson(obj: JSONObject): KeyboardWebDAVConnection? {
      val url = obj.optStringOrNull("url") ?: return null
      return KeyboardWebDAVConnection(
        id = obj.optStringOrNull("id"),
        url = url,
        basePath = obj.optStringOrNull("basePath") ?: "",
        username = obj.optStringOrNull("username") ?: "",
        password = obj.optStringOrNull("password") ?: "",
        e2eKey = obj.optStringOrNull("e2eKey") ?: "",
        deviceID = obj.optStringOrNull("deviceID") ?: ""
      )
    }
  }
}

/**
 * Encrypts the keyboard's WebDAV connection credentials at rest using an
 * Android Keystore AES-256-GCM key, stored inside `noBackupFilesDir`.
 */
object KeyboardConnectionStore {
  private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
  private const val KEY_ALIAS = "tiez_keyboard_webdav_v1"
  private const val CREDENTIALS_FILE = "webdav.enc"
  private const val FORMAT_VERSION: Byte = 1
  private const val GCM_TAG_BITS = 128

  private val lock = Any()

  fun read(context: Context): KeyboardWebDAVConnection? = synchronized(lock) {
    val file = KeyboardStorage.file(context, CREDENTIALS_FILE)
    if (!file.exists()) return null
    val raw = try {
      file.readBytes()
    } catch (_: Throwable) {
      return null
    }
    if (raw.size < 4 || raw[0] != FORMAT_VERSION) return null
    val ivLen = raw[1].toInt() and 0xFF
    if (ivLen <= 0 || raw.size <= 2 + ivLen) return null

    val key = existingKey() ?: return null
    return try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, raw, 2, ivLen))
      val plaintext = cipher.doFinal(raw, 2 + ivLen, raw.size - 2 - ivLen)
      KeyboardWebDAVConnection.fromJson(JSONObject(String(plaintext, Charsets.UTF_8)))
    } catch (_: Throwable) {
      null
    }
  }

  fun write(context: Context, connection: KeyboardWebDAVConnection) = synchronized(lock) {
    val key = getOrCreateKey()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key)
    val iv = cipher.iv
    val ciphertext = cipher.doFinal(connection.toJson().toString().toByteArray(Charsets.UTF_8))

    val out = ByteArrayOutputStream(2 + iv.size + ciphertext.size)
    out.write(FORMAT_VERSION.toInt())
    out.write(iv.size)
    out.write(iv)
    out.write(ciphertext)
    KeyboardStorage.atomicWrite(KeyboardStorage.file(context, CREDENTIALS_FILE), out.toByteArray())
  }

  fun remove(context: Context) = synchronized(lock) {
    KeyboardStorage.remove(context, CREDENTIALS_FILE)
  }

  private fun existingKey(): SecretKey? {
    return try {
      val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
      ks.getKey(KEY_ALIAS, null) as? SecretKey
    } catch (_: Throwable) {
      null
    }
  }

  private fun getOrCreateKey(): SecretKey {
    existingKey()?.let { return it }
    val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
    val spec = KeyGenParameterSpec.Builder(
      KEY_ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    keyGenerator.init(spec)
    return keyGenerator.generateKey()
  }
}

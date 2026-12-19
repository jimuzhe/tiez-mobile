package com.jimuzhe.tiez.sms

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The MQTT settings SMS codes are forwarded with. The app writes a copy whenever its MQTT
 * settings change (same JSON as modules/tiez-shortcuts/ios/MqttRelayConfig.swift); the
 * receiver reads it with the app in the background.
 */
data class RelayConfig(
  val protocol: String,
  val host: String,
  val port: Int,
  val path: String,
  val username: String,
  val password: String,
  val topic: String,
  val clientId: String,
  val tlsInsecure: Boolean,
  val e2eKey: String,
  /** Name the computer shows for this phone; "" = unnamed (see src/lib/deviceNameCore.ts). */
  val deviceName: String = "",
) {
  val usesWebSocket get() = protocol.startsWith("ws")
  val usesTls get() = protocol == "mqtts://" || protocol == "wss://"
  val displayUrl get() = "$protocol$host:$port${if (usesWebSocket) path else ""}"
  /** Host without IPv6 brackets, for sockets and TLS checks. */
  val bareHost get() = host.trim('[', ']')

  fun validate() {
    if (protocol !in listOf("mqtt://", "mqtts://", "ws://", "wss://") ||
      host.isEmpty() || port !in 1..65535 || topic.isEmpty()
    ) throw RelayException(RelayError.NO_CONFIG)
  }

  fun toJson(): String = JSONObject()
    .put("protocol", protocol).put("host", host).put("port", port).put("path", path)
    .put("username", username).put("password", password).put("topic", topic)
    .put("clientId", clientId).put("tlsInsecure", tlsInsecure).put("e2eKey", e2eKey)
    .put("deviceName", deviceName)
    .toString()

  companion object {
    fun fromJson(json: String): RelayConfig {
      val o = JSONObject(json)
      return RelayConfig(
        protocol = o.getString("protocol"),
        host = o.getString("host"),
        port = o.getInt("port"),
        path = o.optString("path", ""),
        username = o.optString("username", ""),
        password = o.optString("password", ""),
        topic = o.getString("topic"),
        clientId = o.optString("clientId", ""),
        tlsInsecure = o.optBoolean("tlsInsecure", false),
        e2eKey = o.optString("e2eKey", ""),
        // Missing in a copy written by an older app version.
        deviceName = o.optString("deviceName", ""),
      )
    }
  }
}

/**
 * Stores the relay config encrypted with a key that never leaves this device's keystore,
 * so a backup or a copied prefs file doesn't carry the MQTT password or end-to-end key.
 */
object RelayConfigStore {
  private const val PREFS = "tiez_sms_relay"
  private const val KEY = "config"
  private const val ALIAS = "tiez_sms_relay_config"

  fun read(context: Context): RelayConfig? {
    val stored = prefs(context).getString(KEY, null) ?: return null
    return try {
      val bytes = Base64Lite.decode(stored) ?: return null
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, bytes, 0, 12))
      RelayConfig.fromJson(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
    } catch (_: Exception) {
      null // Key lost (app data restored elsewhere, keystore reset): the app writes it again on launch.
    }
  }

  fun write(context: Context, config: RelayConfig) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    val sealed = cipher.iv + cipher.doFinal(config.toJson().toByteArray(Charsets.UTF_8))
    prefs(context).edit().putString(KEY, Base64Lite.encode(sealed)).apply()
  }

  fun remove(context: Context) {
    prefs(context).edit().remove(KEY).apply()
  }

  fun has(context: Context) = read(context) != null

  internal fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  @Synchronized
  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return generator.generateKey()
  }
}

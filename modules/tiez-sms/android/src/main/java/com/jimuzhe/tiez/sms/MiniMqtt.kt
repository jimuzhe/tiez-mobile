package com.jimuzhe.tiez.sms

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.ConnectException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.X509TrustManager

/**
 * Just enough MQTT 3.1.1 to connect, publish a few messages at QoS 1 and disconnect, over
 * TCP (mqtt://), TLS (mqtts://) or WebSocket (ws://, wss://). A Kotlin port of
 * modules/tiez-shortcuts/ios/MiniMQTT.swift; blocking, so call it off the main thread.
 */
object MiniMqtt {
  /** The desktop drops packets over 1 MiB (MAX_MQTT_PACKET in mqtt_sub.rs). */
  const val MAX_PACKET_BYTES = 1024 * 1024

  fun publish(payloads: List<ByteArray>, config: RelayConfig, timeoutMs: Long = 12_000) {
    config.validate()
    val packets = payloads.mapIndexed { index, payload ->
      MqttPacket.publish(config.topic, payload, index + 1).also {
        if (it.size > MAX_PACKET_BYTES) throw RelayException(RelayError.TOO_LARGE)
      }
    }
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
    val transport = if (config.usesWebSocket) WebSocketTransport(config) else TcpTransport(config)
    try {
      session(transport, config, packets, deadline)
    } catch (error: RelayException) {
      throw error
    } catch (error: Exception) {
      throw classify(error, deadline)
    } finally {
      transport.close()
    }
  }

  private fun session(transport: Transport, config: RelayConfig, packets: List<ByteArray>, deadline: Long) {
    transport.open(deadline)
    val reader = MqttPacketReader()
    fun nextPacket(): MqttPacketReader.Packet {
      while (true) {
        reader.next()?.let { return it }
        reader.append(transport.receive(deadline))
      }
    }

    // A fresh id per connection, so the app and the SMS relay never knock each other off the broker.
    val base = config.clientId.ifEmpty { "tiez_mobile" }
    transport.send(MqttPacket.connect("${base}_${MqttSeal.randomHex(3)}", config.username, config.password))
    val connack = nextPacket()
    if (connack.type != 2 || connack.body.size < 2) throw RelayException(RelayError.PROTOCOL, "no CONNACK")
    val code = connack.body[1].toInt() and 0xFF
    if (code != 0) throw RelayException(RelayError.REFUSED, "CONNACK $code")

    packets.forEach(transport::send)
    val unacknowledged = packets.indices.map { it + 1 }.toMutableSet()
    while (unacknowledged.isNotEmpty()) {
      val packet = nextPacket()
      if (packet.type != 4 || packet.body.size < 2) continue // PUBACK; ignore anything else
      unacknowledged.remove((packet.body[0].toInt() and 0xFF) shl 8 or (packet.body[1].toInt() and 0xFF))
    }
    try {
      transport.send(MqttPacket.DISCONNECT)
    } catch (_: Exception) {
    }
  }

  private fun classify(error: Exception, deadline: Long): RelayException = when {
    System.nanoTime() >= deadline || error is SocketTimeoutException ->
      RelayException(RelayError.TIMEOUT, cause = error)
    error is SSLHandshakeException -> RelayException(RelayError.UNTRUSTED_CERTIFICATE, error.message, error)
    error is UnknownHostException || error is ConnectException ->
      RelayException(RelayError.NETWORK, error.message, error)
    error is IOException -> RelayException(RelayError.CLOSED, error.message, error)
    else -> RelayException(RelayError.NETWORK, error.toString(), error)
  }

  internal fun remainingMs(deadline: Long): Int {
    val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
    if (left <= 0) throw RelayException(RelayError.TIMEOUT)
    return left.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
  }

  /** Accepts any certificate: only when the user turned on "skip certificate check". */
  internal val insecureTrust = object : X509TrustManager {
    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
  }

  internal fun insecureSocketFactory(): SSLSocketFactory =
    SSLContext.getInstance("TLS").apply { init(null, arrayOf(insecureTrust), SecureRandom()) }.socketFactory
}

object MqttPacket {
  fun connect(clientId: String, username: String, password: String, keepAlive: Int = 30): ByteArray {
    var flags = 0x02 // clean session
    val payload = ByteArrayOutputStream().apply { write(string(clientId)) }
    if (username.isNotEmpty()) {
      flags = flags or 0x80
      payload.write(string(username))
      if (password.isNotEmpty()) {
        flags = flags or 0x40
        payload.write(string(password))
      }
    }
    val body = ByteArrayOutputStream().apply {
      write(string("MQTT"))
      write(byteArrayOf(0x04, flags.toByte(), (keepAlive shr 8).toByte(), (keepAlive and 0xFF).toByte()))
      write(payload.toByteArray())
    }
    return packet(0x10, body.toByteArray())
  }

  /** QoS 1, not retained: a stale code must never be replayed to a reconnecting desktop. */
  fun publish(topic: String, payload: ByteArray, packetId: Int): ByteArray {
    val body = ByteArrayOutputStream().apply {
      write(string(topic))
      write(byteArrayOf((packetId shr 8).toByte(), (packetId and 0xFF).toByte()))
      write(payload)
    }
    return packet(0x32, body.toByteArray())
  }

  val DISCONNECT = byteArrayOf(0xE0.toByte(), 0x00)

  fun remainingLength(count: Int): ByteArray {
    var value = count
    val out = ByteArrayOutputStream()
    do {
      var byte = value % 128
      value /= 128
      if (value > 0) byte = byte or 0x80
      out.write(byte)
    } while (value > 0)
    return out.toByteArray()
  }

  private fun string(text: String): ByteArray {
    val utf8 = text.toByteArray(Charsets.UTF_8)
    return byteArrayOf((utf8.size shr 8).toByte(), (utf8.size and 0xFF).toByte()) + utf8
  }

  private fun packet(header: Int, body: ByteArray) = byteArrayOf(header.toByte()) + remainingLength(body.size) + body
}

/** Splits a byte stream into packets. TCP delivers arbitrary chunks; WebSocket frames may too. */
class MqttPacketReader {
  class Packet(val type: Int, val body: ByteArray)

  private var buffer = ByteArray(0)

  fun append(data: ByteArray) {
    buffer += data
  }

  fun next(): Packet? {
    if (buffer.size < 2) return null
    var length = 0
    var multiplier = 1
    var index = 1
    while (true) {
      if (index >= buffer.size) return null
      if (index > 4) throw RelayException(RelayError.PROTOCOL, "bad length")
      val byte = buffer[index].toInt() and 0xFF
      length += (byte and 0x7F) * multiplier
      multiplier *= 128
      index++
      if (byte and 0x80 == 0) break
    }
    if (length > MiniMqtt.MAX_PACKET_BYTES) throw RelayException(RelayError.PROTOCOL, "packet too large")
    if (buffer.size < index + length) return null
    val packet = Packet((buffer[0].toInt() and 0xFF) shr 4, buffer.copyOfRange(index, index + length))
    buffer = buffer.copyOfRange(index + length, buffer.size)
    return packet
  }
}

internal interface Transport {
  fun open(deadline: Long)
  fun send(data: ByteArray)
  fun receive(deadline: Long): ByteArray
  fun close()
}

internal class TcpTransport(private val config: RelayConfig) : Transport {
  private var socket: Socket? = null
  private lateinit var input: InputStream
  private lateinit var output: OutputStream

  override fun open(deadline: Long) {
    val host = config.bareHost
    val plain = Socket().also { socket = it }
    plain.connect(InetSocketAddress(host, config.port), MiniMqtt.remainingMs(deadline))
    var connected: Socket = plain
    if (config.usesTls) {
      val factory = if (config.tlsInsecure) MiniMqtt.insecureSocketFactory()
      else SSLSocketFactory.getDefault() as SSLSocketFactory
      val tls = factory.createSocket(plain, host, config.port, true) as SSLSocket
      socket = tls
      if (!isIpLiteral(host)) {
        tls.sslParameters = tls.sslParameters.apply { serverNames = listOf(SNIHostName(host)) }
      }
      tls.soTimeout = MiniMqtt.remainingMs(deadline)
      tls.startHandshake()
      // SSLSocket checks the chain, not the name; check the name the way HTTPS does.
      if (!config.tlsInsecure && !HttpsURLConnection.getDefaultHostnameVerifier().verify(host, tls.session)) {
        throw RelayException(RelayError.UNTRUSTED_CERTIFICATE, "hostname mismatch")
      }
      connected = tls
    }
    input = connected.getInputStream()
    output = connected.getOutputStream()
  }

  override fun send(data: ByteArray) {
    output.write(data)
    output.flush()
  }

  override fun receive(deadline: Long): ByteArray {
    socket?.soTimeout = MiniMqtt.remainingMs(deadline)
    val chunk = ByteArray(64 * 1024)
    val count = input.read(chunk)
    if (count < 0) throw RelayException(RelayError.CLOSED)
    return chunk.copyOf(count)
  }

  override fun close() {
    try {
      socket?.close()
    } catch (_: IOException) {
    }
  }

  private fun isIpLiteral(host: String) = host.contains(':') || host.all { it.isDigit() || it == '.' }
}

internal class WebSocketTransport(private val config: RelayConfig) : Transport {
  private sealed class Event {
    object Open : Event()
    class Data(val bytes: ByteArray) : Event()
    class Failed(val error: Throwable, val code: Int?) : Event()
    object Closed : Event()
  }

  private val events = LinkedBlockingQueue<Event>()
  private var socket: WebSocket? = null
  private var client: OkHttpClient? = null

  override fun open(deadline: Long) {
    val builder = OkHttpClient.Builder()
      .connectTimeout(MiniMqtt.remainingMs(deadline).toLong(), TimeUnit.MILLISECONDS)
      .readTimeout(0, TimeUnit.MILLISECONDS) // deadlines are enforced on the queue instead
    if (config.tlsInsecure) {
      builder.sslSocketFactory(MiniMqtt.insecureSocketFactory(), MiniMqtt.insecureTrust)
      builder.hostnameVerifier { _, _ -> true }
    }
    val client = builder.build().also { this.client = it }
    val request = Request.Builder()
      .url(config.displayUrl)
      .header("Sec-WebSocket-Protocol", "mqtt")
      .build()
    socket = client.newWebSocket(request, object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        events.put(Event.Open)
      }

      override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
        events.put(Event.Data(bytes.toByteArray()))
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        events.put(Event.Data(text.toByteArray(Charsets.UTF_8)))
      }

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        events.put(Event.Closed)
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        events.put(Event.Closed)
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        events.put(Event.Failed(t, response?.code))
      }
    })
    when (val event = take(deadline)) {
      Event.Open -> Unit
      else -> fail(event)
    }
  }

  override fun send(data: ByteArray) {
    val ws = socket ?: throw RelayException(RelayError.CLOSED)
    if (!ws.send(data.toByteString())) throw RelayException(RelayError.CLOSED)
  }

  override fun receive(deadline: Long): ByteArray = when (val event = take(deadline)) {
    is Event.Data -> event.bytes
    else -> fail(event)
  }

  override fun close() {
    socket?.cancel()
    client?.let {
      it.dispatcher.executorService.shutdown()
      it.connectionPool.evictAll()
    }
  }

  private fun take(deadline: Long): Event =
    events.poll(MiniMqtt.remainingMs(deadline).toLong(), TimeUnit.MILLISECONDS)
      ?: throw RelayException(RelayError.TIMEOUT)

  private fun fail(event: Event): Nothing = when (event) {
    is Event.Failed -> {
      val error = event.error
      when {
        event.code != null && event.code >= 500 -> throw RelayException(RelayError.NETWORK, "HTTP ${event.code}", error)
        event.code != null -> throw RelayException(RelayError.REFUSED, "HTTP ${event.code}", error)
        error is SSLHandshakeException -> throw RelayException(RelayError.UNTRUSTED_CERTIFICATE, error.message, error)
        error is SocketTimeoutException -> throw RelayException(RelayError.TIMEOUT, cause = error)
        else -> throw RelayException(RelayError.NETWORK, error.toString(), error)
      }
    }
    else -> throw RelayException(RelayError.CLOSED)
  }
}

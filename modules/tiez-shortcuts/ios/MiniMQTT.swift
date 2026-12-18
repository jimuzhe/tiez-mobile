import Foundation
import Network

/// Just enough MQTT 3.1.1 to connect, publish a few messages at QoS 1 and disconnect, over
/// TCP (mqtt://), TLS (mqtts://) or WebSocket (ws://, wss://). The app's own pushes and the
/// "Upload to Computer" shortcut both go through here, so they share one config and one code path.
enum MiniMQTT {
  /// The desktop drops packets over 1 MiB (MAX_MQTT_PACKET in mqtt_sub.rs).
  static let maxPacketBytes = 1024 * 1024

  /// Connects and disconnects without publishing: the settings page's "测试连接".
  static func check(_ config: MqttRelayConfig, timeout: TimeInterval = 12) async throws {
    try await run([], config: config, timeout: timeout)
  }

  static func publish(_ payloads: [Data], config: MqttRelayConfig, timeout: TimeInterval = 12) async throws {
    guard !payloads.isEmpty else { return try config.validate() }
    try await run(payloads, config: config, timeout: timeout)
  }

  private static func run(_ payloads: [Data], config: MqttRelayConfig, timeout: TimeInterval) async throws {
    try config.validate()
    let packets = try payloads.enumerated().map { index, payload in
      let packet = MQTTPacket.publish(topic: config.topic, payload: payload, packetID: UInt16(index + 1))
      guard packet.count <= maxPacketBytes else { throw MQTTError.tooLarge }
      return packet
    }
    let transport: MQTTTransport = config.usesWebSocket ? WebSocketTransport(config) : TCPTransport(config)
    defer { transport.close() }

    let timedOut = Flag()
    try await withThrowingTaskGroup(of: Void.self) { group in
      group.addTask { try await session(transport, config: config, packets: packets) }
      group.addTask {
        try await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
        timedOut.set()
        throw MQTTError.timeout(config.displayURL)
      }
      do {
        try await group.next()
        group.cancelAll()
      } catch {
        // Pending network callbacks only return once the connection is torn down.
        transport.close()
        group.cancelAll()
        // Tearing down can fail the session at the same moment; report the timeout, not that.
        throw timedOut.isSet ? MQTTError.timeout(config.displayURL) : error
      }
    }
  }

  private static func session(_ transport: MQTTTransport, config: MqttRelayConfig, packets: [Data]) async throws {
    try await transport.open()
    var reader = MQTTPacketReader()
    func nextPacket() async throws -> MQTTPacketReader.Packet {
      while true {
        if let packet = try reader.next() { return packet }
        reader.append(try await transport.receive())
      }
    }

    // A fresh id per connection, so the app and a shortcut never knock each other off the broker.
    let base = config.clientId.isEmpty ? "tiez_mobile" : config.clientId
    try await transport.send(MQTTPacket.connect(clientID: "\(base)_\(MqttSeal.randomHex(3))",
                                                username: config.username, password: config.password))
    let connack = try await nextPacket()
    guard connack.type == 2, connack.body.count >= 2 else { throw MQTTError.protocolViolation }
    guard connack.body[1] == 0 else { throw MQTTError.refused(connack.body[1]) }

    for packet in packets { try await transport.send(packet) }
    var unacknowledged = Set(packets.indices.map { UInt16($0 + 1) })
    while !unacknowledged.isEmpty {
      let packet = try await nextPacket()
      guard packet.type == 4, packet.body.count >= 2 else { continue } // PUBACK; ignore anything else
      unacknowledged.remove(UInt16(packet.body[0]) << 8 | UInt16(packet.body[1]))
    }
    try? await transport.send(MQTTPacket.disconnect)
  }
}

enum MQTTError: LocalizedError, Equatable {
  case incompleteConfig
  case lockedSinceRestart
  case keychain(OSStatus)
  case invalidKey
  case emptyText
  case tooLarge
  case timeout(String)
  case timeoutUnknown
  case connectionFailed(String)
  case untrustedCertificate
  case closed
  case refused(UInt8)
  case protocolViolation

  var errorDescription: String? {
    switch self {
    case .incompleteConfig: return ShortcutStrings.text("TieZ 还没有可用的 MQTT 配置。请在 TieZ「设置 → 云端同步」填写，或扫码导入。")
    case .lockedSinceRestart: return ShortcutStrings.text("手机重启后还没解锁过，暂时读不到 MQTT 配置。解锁一次后再试。")
    case .keychain(let status): return ShortcutStrings.text("读不到 MQTT 配置，请打开 TieZ 重新保存。（错误码 %@）", String(status))
    case .invalidKey: return ShortcutStrings.text("端到端加密的密钥不对，请在 TieZ「设置 → 端到端加密」重新导入。")
    case .emptyText: return ShortcutStrings.text("没有要上传的内容。")
    case .tooLarge: return ShortcutStrings.text("内容太大，单条不能超过 1 MB。")
    case .timeout(let url): return ShortcutStrings.text("连接 MQTT 服务器超时（%@），请检查网络、服务器地址和端口。", url)
    case .timeoutUnknown: return ShortcutStrings.text("连接 MQTT 服务器超时，请检查网络、服务器地址和端口。")
    case .connectionFailed(let reason): return ShortcutStrings.text("无法连接 MQTT 服务器：%@", reason)
    case .untrustedCertificate: return ShortcutStrings.text("MQTT 服务器的证书无法验证。请确认服务器使用受信任的证书，并且地址与证书一致。")
    case .closed: return ShortcutStrings.text("MQTT 服务器断开了连接。")
    case .refused(let code):
      switch code {
      case 1: return ShortcutStrings.text("MQTT 服务器不支持这个协议版本。")
      case 2: return ShortcutStrings.text("MQTT 服务器拒绝了客户端 ID。")
      case 3: return ShortcutStrings.text("MQTT 服务暂时不可用。")
      case 4, 5: return ShortcutStrings.text("MQTT 服务器拒绝连接：用户名或密码错误，或没有权限。")
      default: return ShortcutStrings.text("MQTT 服务器拒绝连接（%@）。", String(code))
      }
    case .protocolViolation: return ShortcutStrings.text("MQTT 服务器返回了无法识别的数据。")
    }
  }
}

extension MQTTError {
  /// System network errors in words a user can act on; the raw text otherwise.
  static func network(_ error: Error) -> MQTTError {
    if let error = error as? NWError {
      switch error {
      case .posix(.ECONNREFUSED): return .connectionFailed(ShortcutStrings.text("连接被拒绝，请检查服务器地址、端口和协议。"))
      case .posix(.ENETDOWN), .posix(.ENETUNREACH), .posix(.EHOSTUNREACH), .posix(.EHOSTDOWN):
        return .connectionFailed(ShortcutStrings.text("网络不可用，请检查手机网络。"))
      case .posix(.ETIMEDOUT): return .timeoutUnknown
      case .posix(.ECONNRESET), .posix(.EPIPE): return .closed
      case .dns: return .connectionFailed(ShortcutStrings.text("找不到这个服务器地址，请确认没有填错。"))
      case .tls: return .untrustedCertificate
      default: break
      }
    }
    if let error = error as? URLError {
      switch error.code {
      case .cannotFindHost, .dnsLookupFailed: return .connectionFailed(ShortcutStrings.text("找不到这个服务器地址，请确认没有填错。"))
      case .cannotConnectToHost: return .connectionFailed(ShortcutStrings.text("连接被拒绝，请检查服务器地址、端口和协议。"))
      case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff:
        return .connectionFailed(ShortcutStrings.text("网络不可用，请检查手机网络。"))
      case .timedOut: return .timeoutUnknown
      case .networkConnectionLost: return .closed
      case .badServerResponse, .badURL, .unsupportedURL:
        return .connectionFailed(ShortcutStrings.text("服务器没有接受 WebSocket 连接，请检查端口和 WS 路径。"))
      case .serverCertificateUntrusted, .serverCertificateHasBadDate, .serverCertificateHasUnknownRoot,
           .serverCertificateNotYetValid, .secureConnectionFailed, .clientCertificateRejected:
        return .untrustedCertificate
      default: break
      }
    }
    return .connectionFailed(error.localizedDescription)
  }
}

// MARK: - Packets

enum MQTTPacket {
  static func connect(clientID: String, username: String, password: String, keepAlive: UInt16 = 30) -> Data {
    var flags: UInt8 = 0x02 // clean session
    var payload = string(clientID)
    if !username.isEmpty {
      flags |= 0x80
      payload += string(username)
      if !password.isEmpty {
        flags |= 0x40
        payload += string(password)
      }
    }
    var body = string("MQTT") + [0x04, flags, UInt8(keepAlive >> 8), UInt8(keepAlive & 0xFF)]
    body += payload
    return packet(0x10, body)
  }

  /// QoS 1, not retained: a stale code must never be replayed to a reconnecting desktop.
  static func publish(topic: String, payload: Data, packetID: UInt16) -> Data {
    var body = string(topic) + [UInt8(packetID >> 8), UInt8(packetID & 0xFF)]
    body += payload
    return packet(0x32, body)
  }

  static let disconnect = Data([0xE0, 0x00])

  static func remainingLength(_ count: Int) -> [UInt8] {
    var value = count
    var bytes: [UInt8] = []
    repeat {
      var byte = UInt8(value % 128)
      value /= 128
      if value > 0 { byte |= 0x80 }
      bytes.append(byte)
    } while value > 0
    return bytes
  }

  private static func string(_ text: String) -> Data {
    let utf8 = Data(text.utf8)
    return Data([UInt8(utf8.count >> 8), UInt8(utf8.count & 0xFF)]) + utf8
  }

  private static func packet(_ header: UInt8, _ body: Data) -> Data {
    Data([header] + remainingLength(body.count)) + body
  }
}

/// Splits a byte stream into packets. TCP delivers arbitrary chunks; WebSocket frames may too.
struct MQTTPacketReader {
  struct Packet {
    let type: UInt8
    let body: [UInt8]
  }

  private var buffer: [UInt8] = []

  mutating func append(_ data: Data) { buffer.append(contentsOf: data) }

  mutating func next() throws -> Packet? {
    guard buffer.count >= 2 else { return nil }
    var length = 0
    var multiplier = 1
    var index = 1
    while true {
      guard index < buffer.count else { return nil }
      guard index <= 4 else { throw MQTTError.protocolViolation }
      let byte = buffer[index]
      length += Int(byte & 0x7F) * multiplier
      multiplier *= 128
      index += 1
      if byte & 0x80 == 0 { break }
    }
    guard length <= MiniMQTT.maxPacketBytes else { throw MQTTError.protocolViolation }
    guard buffer.count >= index + length else { return nil }
    let packet = Packet(type: buffer[0] >> 4, body: Array(buffer[index..<index + length]))
    buffer.removeFirst(index + length)
    return packet
  }
}

// MARK: - Transports

protocol MQTTTransport: AnyObject, Sendable {
  func open() async throws
  func send(_ data: Data) async throws
  func receive() async throws -> Data
  func close()
}

private final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var value = false
  var isSet: Bool { lock.lock(); defer { lock.unlock() }; return value }
  func set() { lock.lock(); value = true; lock.unlock() }
}

/// Resumes a continuation at most once; network callbacks can fire after a failure or a close.
private final class Once<T>: @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<T, Error>?

  init(_ continuation: CheckedContinuation<T, Error>) { self.continuation = continuation }

  func resume(_ result: Result<T, Error>) {
    lock.lock()
    let continuation = self.continuation
    self.continuation = nil
    lock.unlock()
    continuation?.resume(with: result)
  }
}

final class TCPTransport: MQTTTransport, @unchecked Sendable {
  private let connection: NWConnection
  private let queue = DispatchQueue(label: "tiez.mqtt.tcp")

  init(_ config: MqttRelayConfig) {
    let parameters: NWParameters
    if config.usesTLS {
      let tls = NWProtocolTLS.Options()
      if config.tlsInsecure {
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, _, complete in complete(true) },
                                              DispatchQueue(label: "tiez.mqtt.tls"))
      }
      parameters = NWParameters(tls: tls, tcp: NWProtocolTCP.Options())
    } else {
      parameters = .tcp
    }
    let host = config.host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(integerLiteral: UInt16(config.port)),
                              using: parameters)
  }

  func open() async throws {
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      let once = Once(continuation)
      connection.stateUpdateHandler = { state in
        switch state {
        case .ready: once.resume(.success(()))
        // .waiting means no route right now (offline, refused); don't sit out the whole timeout.
        case .waiting(let error), .failed(let error):
          once.resume(.failure(MQTTError.network(error)))
        case .cancelled: once.resume(.failure(MQTTError.closed))
        default: break
        }
      }
      connection.start(queue: queue)
    }
  }

  func send(_ data: Data) async throws {
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      connection.send(content: data, completion: .contentProcessed { error in
        if let error { continuation.resume(throwing: MQTTError.network(error)) }
        else { continuation.resume() }
      })
    }
  }

  func receive() async throws -> Data {
    try await withCheckedThrowingContinuation { continuation in
      connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
        if let data, !data.isEmpty { continuation.resume(returning: data) }
        else if let error { continuation.resume(throwing: MQTTError.network(error)) }
        else if isComplete { continuation.resume(throwing: MQTTError.closed) }
        else { continuation.resume(returning: Data()) }
      }
    }
  }

  func close() { connection.cancel() }
}

final class WebSocketTransport: NSObject, MQTTTransport, URLSessionWebSocketDelegate, @unchecked Sendable {
  private let url: URL?
  private let tlsInsecure: Bool
  private var session: URLSession?
  private var task: URLSessionWebSocketTask?
  private var opening: Once<Void>?

  init(_ config: MqttRelayConfig) {
    url = URL(string: config.displayURL)
    tlsInsecure = config.tlsInsecure
  }

  func open() async throws {
    guard let url else { throw MQTTError.incompleteConfig }
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      opening = Once(continuation)
      let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
      self.session = session
      let task = session.webSocketTask(with: url, protocols: ["mqtt"])
      task.maximumMessageSize = MiniMQTT.maxPacketBytes + 16
      self.task = task
      task.resume()
    }
  }

  func send(_ data: Data) async throws {
    guard let task else { throw MQTTError.closed }
    do { try await task.send(.data(data)) } catch { throw MQTTError.network(error) }
  }

  func receive() async throws -> Data {
    guard let task else { throw MQTTError.closed }
    do {
      switch try await task.receive() {
      case .data(let data): return data
      case .string(let text): return Data(text.utf8)
      @unknown default: return Data()
      }
    } catch {
      throw MQTTError.network(error)
    }
  }

  func close() {
    task?.cancel(with: .normalClosure, reason: nil)
    session?.invalidateAndCancel()
    opening?.resume(.failure(MQTTError.closed))
  }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
    opening?.resume(.success(()))
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    opening?.resume(.failure(error.map(MQTTError.network) ?? MQTTError.closed))
  }

  func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                  completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    if tlsInsecure, challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
       let trust = challenge.protectionSpace.serverTrust {
      completionHandler(.useCredential, URLCredential(trust: trust))
    } else {
      completionHandler(.performDefaultHandling, nil)
    }
  }
}

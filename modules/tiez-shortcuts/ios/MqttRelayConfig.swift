import Foundation
import Security

/// The MQTT settings the "Send to Computer" shortcut publishes with. The app writes a copy to the
/// keychain whenever its MQTT settings change; the shortcut reads it, often with the phone locked.
/// Shared by the TieZShortcuts module and the app target (copied in by withShortcutIntent).
struct MqttRelayConfig: Codable {
  /// "mqtt://", "mqtts://", "ws://" or "wss://".
  let `protocol`: String
  /// Host only, as the app normalizes it (an IPv6 literal keeps its brackets).
  let host: String
  let port: Int
  /// WebSocket path with its leading "/"; unused for mqtt(s).
  let path: String
  let username: String
  let password: String
  let topic: String
  let clientId: String
  let tlsInsecure: Bool
  let e2eKey: String
  /// Name the computer shows for this phone; nil or "" = unnamed. Optional so a copy
  /// written by an older app version still decodes.
  let deviceName: String?

  var usesWebSocket: Bool { self.protocol.hasPrefix("ws") }
  var usesTLS: Bool { self.protocol == "mqtts://" || self.protocol == "wss://" }
  var displayURL: String { "\(self.protocol)\(host):\(port)\(usesWebSocket ? path : "")" }

  func validate() throws {
    guard ["mqtt://", "mqtts://", "ws://", "wss://"].contains(self.protocol),
          !host.isEmpty, (1...65535).contains(port), !topic.isEmpty else {
      throw MQTTError.incompleteConfig
    }
  }

  // MARK: Keychain

  private static func query() -> [String: Any] {
    var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: "TieZShortcut",
                                kSecAttrAccount as String: "mqtt"]
    // The keyboard's App Group, so an extension could read it too.
    if let group = Bundle.main.object(forInfoDictionaryKey: "TieZKeyboardAppGroup") as? String {
      query[kSecAttrAccessGroup as String] = group
    }
    return query
  }

  static func read() throws -> MqttRelayConfig? {
    var query = query()
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    if status == errSecInteractionNotAllowed { throw MQTTError.lockedSinceRestart }
    guard status == errSecSuccess, let data = result as? Data else { throw MQTTError.keychain(status) }
    return try JSONDecoder().decode(MqttRelayConfig.self, from: data)
  }

  func write() throws {
    let query = Self.query()
    let values: [String: Any] = [kSecValueData as String: try JSONEncoder().encode(self),
                                 // Readable while locked (SMS often arrives then), never synced or backed up.
                                 kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
    var status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(query.merging(values) { _, new in new } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw MQTTError.keychain(status) }
  }

  static func remove() throws {
    let status = SecItemDelete(query() as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw MQTTError.keychain(status) }
  }
}

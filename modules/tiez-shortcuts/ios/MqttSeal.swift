import CryptoKit
import Foundation

/// The MQTT message the desktop expects, sealed when an end-to-end key is set.
/// Byte-compatible with src/lib/e2eCore.ts and tiez-clipboard docs/E2E-ENCRYPTION.md (format v1).
enum MqttMessage {
  private struct Body: Encodable {
    let msg: String
    let sender: String
    let timestamp: Int64
    let id: String?
    /// The phone's name, left out when unnamed (see src/lib/deviceNameCore.ts).
    let device: String?
  }

  static func payload(_ text: String, e2eKey: String, device: String? = nil, now: Date = Date()) throws -> Data {
    let key = try MqttSeal.key(e2eKey)
    let name = device?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let body = Body(msg: text, sender: "mobile", timestamp: Int64(now.timeIntervalSince1970 * 1000),
                    id: key == nil ? nil : MqttSeal.randomHex(8), device: name.isEmpty ? nil : name)
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.withoutEscapingSlashes]
    let json = try encoder.encode(body)
    guard let key else { return json }
    return Data(try MqttSeal.seal(json, key: key).utf8)
  }
}

enum MqttSeal {
  private static let magic = Data([0x54, 0x5A, 0x45, 0x31]) // "TZE1"

  /// Nil when no key is set. The key is base64 (standard or URL-safe, padding optional) of 32 bytes.
  static func key(_ encoded: String) throws -> SymmetricKey? {
    let compact = encoded.components(separatedBy: .whitespacesAndNewlines).joined()
    guard !compact.isEmpty else { return nil }
    var standard = compact.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    while standard.hasSuffix("=") { standard.removeLast() }
    standard += String(repeating: "=", count: (4 - standard.count % 4) % 4)
    guard let master = Data(base64Encoded: standard), master.count == 32 else { throw MQTTError.invalidKey }
    let mqttKey = HMAC<SHA256>.authenticationCode(for: Data("tiez-e2e-v1 mqtt".utf8), using: SymmetricKey(data: master))
    return SymmetricKey(data: Data(mqttKey))
  }

  /// "tze1:" + base64(magic | nonce | ciphertext | tag).
  static func seal(_ plaintext: Data, key: SymmetricKey, nonce: AES.GCM.Nonce = AES.GCM.Nonce()) throws -> String {
    let box = try AES.GCM.seal(plaintext, using: key, nonce: nonce, authenticating: Data("tiez-e2e-v1/mqtt".utf8))
    guard let combined = box.combined else { throw MQTTError.invalidKey }
    return "tze1:" + (magic + combined).base64EncodedString()
  }

  static func randomHex(_ count: Int) -> String {
    var bytes = [UInt8](repeating: 0, count: count)
    _ = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
    return bytes.map { String(format: "%02x", $0) }.joined()
  }
}

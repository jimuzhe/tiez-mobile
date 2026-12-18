import Foundation

/// Texts the "上传到电脑" action sent (or failed to send), kept until the app moves them
/// into its own list of records uploaded from this phone. Compiled into both the app
/// target (the action writes) and the Expo module (the app reads), so the two copies
/// meet only in the app's standard defaults under the same key.
enum ShortcutUploadLog {
  private static let key = "TieZShortcutUploads"
  private static let limit = 20
  private static let lock = NSLock()

  static func append(_ text: String, sent: Bool) {
    let content = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !content.isEmpty else { return }
    lock.lock()
    defer { lock.unlock() }
    var entries = UserDefaults.standard.array(forKey: key) as? [[String: Any]] ?? []
    entries.append([
      "content": content,
      "createdAt": (Date().timeIntervalSince1970 * 1000).rounded(),
      "status": sent ? "sent" : "failed",
    ])
    UserDefaults.standard.set(Array(entries.suffix(limit)), forKey: key)
  }

  /// Returns the entries as JSON (oldest first) and clears them.
  static func take() -> String {
    lock.lock()
    defer { lock.unlock() }
    let entries = UserDefaults.standard.array(forKey: key) as? [[String: Any]] ?? []
    UserDefaults.standard.removeObject(forKey: key)
    guard let data = try? JSONSerialization.data(withJSONObject: entries) else { return "[]" }
    return String(decoding: data, as: UTF8.self)
  }
}

import ExpoModulesCore
import Foundation
import UIKit

public final class TieZKeyboardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TieZKeyboard")

    Function("preferredLanguages") { () -> [String] in
      Locale.preferredLanguages
    }
    Function("getLanguage") { () -> String in
      UserDefaults.standard.string(forKey: "TieZLanguage") ?? "system"
    }
    Function("setLanguage") { (tag: String) in
      UserDefaults.standard.set(tag, forKey: "TieZLanguage")
      if let group = KeyboardHistory.resolvedAppGroup() {
        UserDefaults(suiteName: group)?.set(tag, forKey: "TieZLanguage")
      }
    }

    // Why keyboard history can't be stored, if it can't: "ok", "missingConfig"
    // (the app's Info.plist has no group name) or "unavailable" (the build
    // isn't signed with that App Group, so iOS gives no shared folder).
    AsyncFunction("appGroupStatus") { () -> String in
      if KeyboardHistory.resolvedAppGroup() != nil {
        return "ok"
      }
      let hasConfigured = (Bundle.main.object(forInfoDictionaryKey: "TieZKeyboardAppGroup") as? String) != nil
      return hasConfigured ? "unavailable" : "missingConfig"
    }

    // Whether TieZ's keyboard is listed in Settings → Keyboards: true / false,
    // or nil when iOS doesn't say. `AppleKeyboards` isn't a documented API, so
    // callers treat nil as "can't tell" and never block the user on it.
    AsyncFunction("iosKeyboardAdded") { () -> Bool? in
      Self.keyboardAddedState()
    }

    // When the keyboard last opened with Full Access (seconds since 1970), or
    // nil if never seen. Without Full Access the keyboard can't write to the
    // shared App Group, so it can only ever report "on", never "off".
    AsyncFunction("keyboardFullAccessSeenAt") { () -> Double? in
      guard let group = KeyboardHistory.resolvedAppGroup(),
            let defaults = UserDefaults(suiteName: group),
            defaults.object(forKey: Self.fullAccessSeenKey) != nil else { return nil }
      return defaults.double(forKey: Self.fullAccessSeenKey)
    }

    // Reading changeCount and hasStrings never triggers the iOS 16+ system paste banner.
    AsyncFunction("getPasteboardState") { () -> [String: Any] in
      let pasteboard = UIPasteboard.general
      return [
        "changeCount": pasteboard.changeCount,
        "hasStrings": pasteboard.hasStrings,
      ]
    }

    AsyncFunction("isHistoryEnabled") { () -> Bool in
      guard let file = try? KeyboardHistory.fileURL() else { return false }
      return FileManager.default.fileExists(atPath: file.path)
    }

    /// Same items the keyboard shows: prefer a matching `remote.json` pull,
    /// otherwise the published `history.json` snapshot.
    AsyncFunction("readClipboardHistory") { () -> String in
      guard let history = try? KeyboardHistory.read() else { return "[]" }
      let items = Self.effectiveClipboardItems(for: history)
      let data = try JSONEncoder().encode(items)
      return String(data: data, encoding: .utf8) ?? "[]"
    }

    AsyncFunction("writeHistory") { (items: [String]) in
      try KeyboardHistory.replace(with: items.map { KeyboardClipboardItem(text: $0) })
    }

    AsyncFunction("writeClipboardHistory") { (itemsJSON: String) in
      let items = try JSONDecoder().decode([KeyboardClipboardItem].self, from: Data(itemsJSON.utf8))
      try KeyboardHistory.replace(with: items)
    }

    AsyncFunction("disableHistory") {
      try KeyboardWebDAVConnection.remove()
      try KeyboardHistory.remove("history.json")
      try KeyboardHistory.remove("remote.json")
    }

    AsyncFunction("isAutoRefreshEnabled") { () -> Bool in
      guard let id = (try? KeyboardHistory.read())?.connectionID else { return false }
      return try KeyboardWebDAVConnection.read()?.id == id
    }

    AsyncFunction("setAutoRefresh") { (settingsJSON: String?) in
      guard let history = try? KeyboardHistory.read() else { return }
      var updated = history
      if let settingsJSON {
        var connection = try JSONDecoder().decode(KeyboardWebDAVConnection.self, from: Data(settingsJSON.utf8))
        guard connection.isValidURL else { throw URLError(.unsupportedURL) }
        let id = UUID()
        connection.id = id
        try connection.write()
        updated.connectionID = id
      } else {
        guard history.connectionID != nil else { return }
        try KeyboardWebDAVConnection.remove()
        updated.connectionID = nil
      }
      updated.revision = UUID()
      try KeyboardHistory.write(updated)
      try KeyboardHistory.remove("remote.json")
    }
  }

  /// Written by the keyboard extension (KeyboardViewController.viewWillAppear).
  private static let fullAccessSeenKey = "TieZKeyboardFullAccessSeenAt"

  /// Bundle IDs of the keyboard extensions shipped in this app. Read at run
  /// time because re-signing tools (AltStore, ESign…) rewrite bundle IDs.
  private static func keyboardExtensionIDs() -> [String] {
    guard let plugIns = Bundle.main.builtInPlugInsURL,
          let urls = try? FileManager.default.contentsOfDirectory(at: plugIns, includingPropertiesForKeys: nil)
    else { return [] }
    return urls.filter { $0.pathExtension == "appex" }.compactMap { url in
      guard let bundle = Bundle(url: url),
            let ext = bundle.object(forInfoDictionaryKey: "NSExtension") as? [String: Any],
            ext["NSExtensionPointIdentifier"] as? String == "com.apple.keyboard-service"
      else { return nil }
      return bundle.bundleIdentifier
    }
  }

  private static func keyboardAddedState() -> Bool? {
    let ids = keyboardExtensionIDs()
    guard !ids.isEmpty,
          let enabled = UserDefaults.standard.array(forKey: "AppleKeyboards") as? [String]
    else { return nil }
    return enabled.contains { ids.contains($0) }
  }

  private static func effectiveClipboardItems(for history: KeyboardHistory) -> [KeyboardClipboardItem] {
    if let remote = try? readRemoteCache(), remote.matches(history) {
      return remote.items
    }
    return history.items
  }

  private static func readRemoteCache() throws -> KeyboardRemoteSnapshot {
    let data = try Data(contentsOf: KeyboardHistory.fileURL("remote.json"))
    return try JSONDecoder().decode(KeyboardRemoteSnapshot.self, from: data)
  }
}

/// Minimal decode of the keyboard extension's `remote.json` pull cache.
private struct KeyboardRemoteSnapshot: Decodable {
  let revision: UUID?
  let connectionID: UUID
  let items: [KeyboardClipboardItem]

  func matches(_ history: KeyboardHistory) -> Bool {
    revision == history.revision && connectionID == history.connectionID
  }
}

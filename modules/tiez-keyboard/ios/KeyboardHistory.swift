import Foundation

struct KeyboardClipboardItem: Codable, Equatable {
  enum Kind: String, Codable { case text, richText, image }

  let kind: Kind
  let text: String
  let preview: String?
  let html: String?
  let image: String?
  let blobHash: String?
  let contentBlobHash: String?
  let timestamp: Double?
  let isPinned: Bool?

  init(kind: Kind = .text, text: String = "", preview: String? = nil, html: String? = nil, image: String? = nil,
       blobHash: String? = nil, contentBlobHash: String? = nil, timestamp: Double? = nil, isPinned: Bool? = nil) {
    self.kind = kind
    self.text = text
    self.preview = preview
    self.html = html
    self.image = image
    self.blobHash = blobHash
    self.contentBlobHash = contentBlobHash
    self.timestamp = timestamp
    self.isPinned = isPinned
  }

  init(from decoder: Decoder) throws {
    if let text = try? decoder.singleValueContainer().decode(String.self) {
      self.init(text: text)
      return
    }
    let item = try decoder.container(keyedBy: CodingKeys.self)
    self.init(kind: try item.decode(Kind.self, forKey: .kind),
              text: try item.decode(String.self, forKey: .text),
              preview: try item.decodeIfPresent(String.self, forKey: .preview),
              html: try item.decodeIfPresent(String.self, forKey: .html),
              image: try item.decodeIfPresent(String.self, forKey: .image),
              blobHash: try item.decodeIfPresent(String.self, forKey: .blobHash),
              contentBlobHash: try item.decodeIfPresent(String.self, forKey: .contentBlobHash),
              timestamp: try item.decodeIfPresent(Double.self, forKey: .timestamp),
              isPinned: try item.decodeIfPresent(Bool.self, forKey: .isPinned))
  }
}

struct KeyboardHistory: Codable {
  var revision: UUID?
  var connectionID: UUID?
  let items: [KeyboardClipboardItem]
  let updatedAt: Date?

  static let itemLimit = 30
  static let textLimit = 16_384
  static let longTextLimit = 256 * 1024
  static let inlineMediaBudget = 2 * 1024 * 1024
  static let htmlLimit = 2 * 1024 * 1024
  static let imageLimit = 8 * 1024 * 1024

  private static let resolvedGroup: String? = {
    for candidate in candidateAppGroups() {
      if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: candidate) != nil {
        return candidate
      }
    }
    return nil
  }()

  static func resolvedAppGroup() -> String? {
    resolvedGroup
  }

  static func appGroup() throws -> String {
    guard let group = resolvedAppGroup() else {
      throw CocoaError(.fileNoSuchFile)
    }
    return group
  }

  private static func candidateAppGroups() -> [String] {
    var result: [String] = []
    var seen = Set<String>()
    func append(_ raw: String?) {
      guard let value = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
            !value.isEmpty,
            seen.insert(value).inserted else { return }
      result.append(value)
    }

    // 1. Configured default in Info.plist (official / TrollStore / matching Xcode builds).
    append(Bundle.main.object(forInfoDictionaryKey: "TieZKeyboardAppGroup") as? String)

    // 2. AltStore / SideStore rewritten App Groups in Info.plist.
    if let altGroups = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] {
      altGroups.forEach { append($0) }
    }

    // 3. Provisioning profile entitlements (p12 resigners like ESign / Feather / Sideloadly / Xcode).
    let ordered = provisioningProfileAppGroups().sorted { lhs, rhs in
      let lTiez = lhs.localizedCaseInsensitiveContains("tiez")
      let rTiez = rhs.localizedCaseInsensitiveContains("tiez")
      if lTiez != rTiez { return lTiez }
      return lhs < rhs
    }
    ordered.forEach { append($0) }

    return result
  }

  private static func provisioningProfileAppGroups() -> [String] {
    guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
          let data = try? Data(contentsOf: url),
          let start = data.range(of: Data("<plist".utf8)),
          let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex) else {
      return []
    }
    let plistData = data[start.lowerBound..<end.upperBound]
    guard let plist = try? PropertyListSerialization.propertyList(from: plistData, format: nil) as? [String: Any],
          let entitlements = plist["Entitlements"] as? [String: Any],
          let groups = entitlements["com.apple.security.application-groups"] as? [String] else {
      return []
    }
    return groups
  }

  static func fileURL(_ name: String = "history.json") throws -> URL {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: try appGroup()) else {
      throw CocoaError(.fileNoSuchFile)
    }
    return container.appendingPathComponent("KeyboardHistory", isDirectory: true)
      .appendingPathComponent(name)
  }

  static func read() throws -> KeyboardHistory {
    try JSONDecoder().decode(Self.self, from: Data(contentsOf: fileURL()))
  }

  static func write<T: Encodable>(_ value: T, to name: String = "history.json") throws {
    try JSONEncoder().encode(value).write(to: fileURL(name), options: [.atomic, .completeFileProtection])
  }

  static func replace(with items: [KeyboardClipboardItem]) throws {
    var directory = try fileURL().deletingLastPathComponent()
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var resources = URLResourceValues()
    resources.isExcludedFromBackup = true
    try directory.setResourceValues(resources)

    let history = KeyboardHistory(revision: UUID(), connectionID: (try? read())?.connectionID,
                                  items: Array(items.prefix(itemLimit)), updatedAt: items.isEmpty ? nil : Date())
    try write(history)
    try remove("remote.json")
  }

  static func remove(_ name: String) throws {
    do {
      try FileManager.default.removeItem(at: fileURL(name))
    } catch CocoaError.fileNoSuchFile {
      // The requested state already exists.
    }
  }
}

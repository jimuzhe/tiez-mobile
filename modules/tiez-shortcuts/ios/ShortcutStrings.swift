import Foundation

/// Messages for the shortcut and the app's MQTT errors, in the language picked in TieZ
/// ("TieZLanguage", set by TieZKeyboardModule), like the keyboard. Keys are the Simplified
/// Chinese text, as in src/i18n/catalog.ts; the strings live in <lang>.lproj/Localizable.strings
/// in the app bundle (plugins/shortcut-intent).
enum ShortcutStrings {
  private static var bundle: Bundle {
    let tag = UserDefaults.standard.string(forKey: "TieZLanguage") ?? "system"
    guard tag != "system",
          let path = Bundle.main.path(forResource: tag, ofType: "lproj"),
          let bundle = Bundle(path: path) else { return .main }
    return bundle
  }

  static func text(_ key: String, _ args: CVarArg...) -> String {
    let format = bundle.localizedString(forKey: key, value: key, table: nil)
    return args.isEmpty ? format : String(format: format, arguments: args)
  }
}

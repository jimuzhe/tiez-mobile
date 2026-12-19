import AppIntents
import Foundation

/// The Shortcuts action "上传到电脑": publishes text to the MQTT topic the desktop subscribes
/// to, without opening the app. Typical use is a Messages automation that matches a
/// verification code and passes it here. Built into the app target by withShortcutIntent;
/// its strings are in <lang>.lproj/Localizable.strings and AppShortcuts.strings next to it.
@available(iOS 16, *)
struct UploadToComputerIntent: AppIntent {
  static var title: LocalizedStringResource = "上传到电脑"
  static var description = IntentDescription("把文字上传到电脑的剪贴板，使用 TieZ 里保存的 MQTT 配置。")
  static var openAppWhenRun = false

  @Parameter(title: "内容")
  var text: String

  static var parameterSummary: some ParameterSummary {
    Summary("把\(\.$text)上传到电脑")
  }

  func perform() async throws -> some IntentResult {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw MQTTError.emptyText }
    // Both outcomes go into the app's records, where a failed one can be retried.
    do {
      guard let config = try MqttRelayConfig.read() else { throw MQTTError.incompleteConfig }
      try await MiniMQTT.publish([try MqttMessage.payload(text, e2eKey: config.e2eKey, device: config.deviceName)], config: config)
    } catch {
      ShortcutUploadLog.append(text, sent: false)
      throw error
    }
    ShortcutUploadLog.append(text, sent: true)
    return .result()
  }
}

@available(iOS 16, *)
extension MQTTError: CustomLocalizedStringResourceConvertible {
  var localizedStringResource: LocalizedStringResource { "\(errorDescription ?? ShortcutStrings.text("上传失败"))" }
}

@available(iOS 16, *)
struct TieZShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: UploadToComputerIntent(), phrases: ["用\(.applicationName)上传到电脑"],
                shortTitle: "上传到电脑", systemImageName: "desktopcomputer")
  }
}

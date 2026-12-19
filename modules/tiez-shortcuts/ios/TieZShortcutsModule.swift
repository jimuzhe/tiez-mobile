import ExpoModulesCore
import Foundation

public final class TieZShortcutsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TieZShortcuts")

    /// Keeps the shortcut's copy of the MQTT settings current; nil removes it.
    AsyncFunction("setRelay") { (configJSON: String?) in
      guard let configJSON else { return try MqttRelayConfig.remove() }
      let config = try JSONDecoder().decode(MqttRelayConfig.self, from: Data(configJSON.utf8))
      try config.validate()
      try config.write()
    }

    AsyncFunction("hasRelay") { () -> Bool in
      (try? MqttRelayConfig.read()) != nil
    }

    /// The app's own pushes, with the settings it has in hand.
    AsyncFunction("publish") { (configJSON: String, texts: [String]) async throws in
      let config = try JSONDecoder().decode(MqttRelayConfig.self, from: Data(configJSON.utf8))
      let payloads = try texts.map { try MqttMessage.payload($0, e2eKey: config.e2eKey, device: config.deviceName) }
      do {
        try await MiniMQTT.publish(payloads, config: config)
      } catch let error as MQTTError {
        throw ShortcutsException(error.errorDescription ?? ShortcutStrings.text("上传失败"))
      }
    }

    /// What the Shortcuts action uploaded since the last call, as JSON; clears the log.
    AsyncFunction("takeUploads") { () -> String in
      ShortcutUploadLog.take()
    }

    /// The settings page's "测试连接": connect and disconnect with the settings being edited.
    AsyncFunction("check") { (configJSON: String) async throws in
      let config = try JSONDecoder().decode(MqttRelayConfig.self, from: Data(configJSON.utf8))
      do {
        try await MiniMQTT.check(config)
      } catch let error as MQTTError {
        throw ShortcutsException(error.errorDescription ?? ShortcutStrings.text("上传失败"))
      }
    }
  }
}

/// Carries the readable message to JS as the Error's message.
final class ShortcutsException: GenericException<String> {
  override var reason: String { param }
}

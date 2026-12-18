import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { t } from '../i18n/core';
import { mqttEndpoint } from './mqttUrl';
import type { MobileSyncSettings } from './sync';

/**
 * iOS talks MQTT natively (modules/tiez-shortcuts): over TCP and TLS as well as
 * WebSocket, and from the "上传到电脑" Shortcuts action, which reads a keychain
 * copy of these settings because it runs without the JS app.
 */
type ShortcutsModule = {
  setRelay(configJSON: string | null): Promise<void>;
  hasRelay(): Promise<boolean>;
  publish(configJSON: string, texts: string[]): Promise<void>;
  check(configJSON: string): Promise<void>;
  takeUploads(): Promise<string>;
};

const shortcuts = Platform.OS === 'ios'
  ? requireOptionalNativeModule<ShortcutsModule>('TieZShortcuts')
  : null;

/** mqtt:// and mqtts:// need the native client; mqtt.js in React Native only has WebSocket. */
export const nativeMqttAvailable = shortcuts !== null;

/** Field names match MqttRelayConfig.swift. Null when the settings can't reach a broker. */
export function relayConfigFrom(settings: MobileSyncSettings) {
  const { protocol, host, port, path } = mqttEndpoint(settings);
  const portNumber = Number(port);
  const topic = settings.mqttTopic.trim();
  if (!host || !topic || !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
    return null;
  }
  return {
    protocol,
    host,
    port: portNumber,
    path,
    username: settings.mqttUsername.trim(),
    password: settings.mqttPassword,
    topic,
    clientId: settings.mqttClientId.trim(),
    tlsInsecure: settings.mqttTlsInsecure,
    e2eKey: settings.e2eKey.trim(),
  };
}

/** Keeps the shortcut's copy current; called after every save and once at launch. */
export async function syncShortcutRelay(settings: MobileSyncSettings) {
  if (!shortcuts) return;
  const config = relayConfigFrom(settings);
  await shortcuts.setRelay(config ? JSON.stringify(config) : null);
}

export async function isShortcutReady() {
  return shortcuts ? shortcuts.hasRelay() : false;
}

// Expo wraps native errors as "Calling the 'publish' function has failed → Caused by: <reason>".
async function callNative(run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.split('Caused by:').pop()?.trim() || message);
  }
}

function nativeConfig(settings: MobileSyncSettings) {
  const config = relayConfigFrom(settings);
  if (!shortcuts || !config) throw new Error(t("MQTT 配置不完整"));
  return { module: shortcuts, json: JSON.stringify(config) };
}

export async function publishNative(settings: MobileSyncSettings, texts: string[]) {
  const { module, json } = nativeConfig(settings);
  await callNative(() => module.publish(json, texts));
}

/** Connects without publishing, so the topic may still be empty while testing. */
export async function checkNative(settings: MobileSyncSettings) {
  const { module, json } = nativeConfig({ ...settings, mqttTopic: settings.mqttTopic.trim() || 'tiez' });
  await callNative(() => module.check(json));
}

export type ShortcutUpload = { content: string; createdAt: number; status: 'sent' | 'failed' };

/** What the Shortcuts action uploaded since the last call (oldest first). Clears the native log. */
export async function takeShortcutUploads(): Promise<ShortcutUpload[]> {
  if (!shortcuts) return [];
  const parsed: unknown = JSON.parse(await shortcuts.takeUploads());
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is ShortcutUpload =>
    typeof item?.content === 'string'
    && typeof item?.createdAt === 'number'
    && (item?.status === 'sent' || item?.status === 'failed'));
}

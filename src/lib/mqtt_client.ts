import { t } from '../i18n/core.ts';
import mqtt, { type MqttClient } from 'mqtt';
import type { MobileSyncSettings } from './sync';
import { parseE2eKey, sealMqttMessage } from './e2e';
import { buildMqttUrl } from './mqttUrl';
import { buildMqttMessage } from './deviceNameCore';

const MQTT_CONNECT_TIMEOUT_MS = 10_000;
const MQTT_PUBLISH_TIMEOUT_MS = 12_000;
const MQTT_IDLE_DISCONNECT_MS = 45_000;

type PooledClient = {
  key: string;
  client: MqttClient;
  idleTimer: ReturnType<typeof setTimeout> | null;
};

let pooled: PooledClient | null = null;

function disposePooled() {
  if (!pooled) return;
  const current = pooled;
  pooled = null;
  if (current.idleTimer) clearTimeout(current.idleTimer);
  try {
    current.client.end(true);
  } catch {}
}

function scheduleIdleClose(entry: PooledClient) {
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => {
    if (pooled === entry) disposePooled();
  }, MQTT_IDLE_DISCONNECT_MS);
}

/** The message the desktop expects; sealed when an end-to-end key is set. */
function buildPayload(content: string, settings: MobileSyncSettings) {
  const message = buildMqttMessage(content, settings.deviceName);
  const keys = parseE2eKey(settings.e2eKey);
  return keys ? sealMqttMessage(keys, message) : JSON.stringify(message);
}

function poolKey(url: string, settings: MobileSyncSettings) {
  return `${url}|${settings.mqttUsername}|${settings.mqttPassword}|${settings.mqttClientId}`;
}

function formatMqttError(url: string, err: Error) {
  const isMqttProtocol = url.startsWith('mqtt');
  let msg = err.message;
  if (isMqttProtocol && msg.includes('stream')) {
    msg += t(" (当前环境可能不支持原生 MQTT 协议，建议尝试使用 ws:// 或 wss:// 协议)");
  }
  return msg;
}

async function acquireClient(settings: MobileSyncSettings): Promise<{ client: MqttClient; entry: PooledClient; url: string }> {
  if (!settings.mqttServer.trim() || !settings.mqttTopic.trim()) {
    throw new Error(t("MQTT 配置不完整"));
  }

  const url = buildMqttUrl(settings);
  const key = poolKey(url, settings);

  if (pooled && pooled.key === key && pooled.client.connected) {
    if (pooled.idleTimer) clearTimeout(pooled.idleTimer);
    return { client: pooled.client, entry: pooled, url };
  }

  disposePooled();

  if (__DEV__) console.log(`[MQTT] Connecting to ${url}...`);

  return new Promise((resolve, reject) => {
    let settled = false;
    const client = mqtt.connect(url, {
      username: settings.mqttUsername || undefined,
      password: settings.mqttPassword || undefined,
      clientId: settings.mqttClientId || `mobile_${Math.random().toString(16).slice(2, 10)}`,
      connectTimeout: MQTT_CONNECT_TIMEOUT_MS,
      reconnectPeriod: 0,
    });

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      client.end(true);
      reject(new Error(t("MQTT 连接超时（{0}）", url)));
    }, MQTT_PUBLISH_TIMEOUT_MS);

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      const msg = formatMqttError(url, err);
      if (__DEV__) console.error('[MQTT] Error:', msg);
      client.end(true);
      reject(new Error(t("MQTT 连接失败：{0}", msg)));
    };

    client.once('error', onError);
    client.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      client.off('error', onError);

      const entry: PooledClient = { key, client, idleTimer: null };
      pooled = entry;
      client.on('close', () => {
        if (pooled === entry) disposePooled();
      });
      client.on('error', () => {
        if (pooled === entry) disposePooled();
      });
      resolve({ client, entry, url });
    });
  });
}

function publishOne(client: MqttClient, topic: string, payload: string, url: string) {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(t("MQTT 上传超时（{0}）", url)));
    }, MQTT_PUBLISH_TIMEOUT_MS);

    client.publish(topic, payload, { qos: 1 }, (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (err) reject(new Error(t("MQTT 上传失败：{0}", formatMqttError(url, err))));
      else resolve();
    });
  });
}

export async function publishBatchToMqtt(contents: string[], settings: MobileSyncSettings) {
  if (contents.length === 0) return;
  const { client, entry, url } = await acquireClient(settings);
  try {
    for (const content of contents) {
      const payload = buildPayload(content, settings);
      await publishOne(client, settings.mqttTopic.trim(), payload, url);
    }
    scheduleIdleClose(entry);
  } catch (error) {
    disposePooled();
    throw error;
  }
}

export async function publishToMqtt(content: string, settings: MobileSyncSettings) {
  return publishBatchToMqtt([content], settings);
}

/** Tests broker reachability & authentication using the provided draft settings. */
export async function testMqttConnection(settings: MobileSyncSettings): Promise<void> {
  if (!settings.mqttServer.trim()) {
    throw new Error(t("请先填写 MQTT 服务器地址"));
  }
  const url = buildMqttUrl(settings);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const client = mqtt.connect(url, {
      username: settings.mqttUsername || undefined,
      password: settings.mqttPassword || undefined,
      clientId: `${settings.mqttClientId || 'tiez_mobile'}_test_${Math.random().toString(16).slice(2, 6)}`,
      connectTimeout: 8000,
      reconnectPeriod: 0,
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      client.end(true);
      reject(new Error(t("连接超时（{0}）", url)));
    }, 9000);
    client.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end(true);
      resolve();
    });
    client.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end(true);
      reject(new Error(formatMqttError(url, err)));
    });
  });
}

import { t } from '../i18n/core.ts';
import type { MobileSyncSettings, MqttProtocol } from './sync';
import { parseE2eKey } from './e2eCore';

export type TiezMqttQrPayload = {
  v: 1;
  type: 'tiez-mqtt';
  mqtt: {
    server?: string;
    port?: string;
    protocol?: string;
    wsPath?: string;
    username?: string;
    password?: string;
    topic?: string;
  };
  /** End-to-end key when the desktop has encryption on (docs/E2E-ENCRYPTION.md). */
  e2eKey?: string;
};

export type TiezWebdavQrPayload = {
  v: 1;
  type: 'tiez-webdav';
  webdav: {
    url?: string;
    username?: string;
    password?: string;
    basePath?: string;
  };
  e2eKey?: string;
};

export type ParsedConfigQr =
  | { kind: 'mqtt'; payload: TiezMqttQrPayload; warnings: string[] }
  | { kind: 'webdav'; payload: TiezWebdavQrPayload; warnings: string[] };

const asTrimmed = (value: unknown) => String(value ?? '').trim();

const normalizeMqttProtocol = (
  raw: string,
  warnings: string[],
  tcp: boolean
): { protocol: MqttProtocol; portHint?: string } => {
  const protocol = raw.trim().toLowerCase();
  if (protocol === 'ws://' || protocol === 'wss://') {
    return { protocol };
  }
  // With the native client (iOS) the phone uses the desktop's protocol as is.
  if (tcp && (protocol === 'mqtt://' || protocol === 'mqtts://')) {
    return { protocol };
  }
  if (protocol === 'mqtt://') {
    warnings.push(t("电脑端使用 mqtt://，手机端已改为 ws://。若连不上请确认 Broker 已开启 WebSocket 端口。"));
    return { protocol: 'ws://', portHint: '8083' };
  }
  if (protocol === 'mqtts://') {
    warnings.push(t("电脑端使用 mqtts://，手机端已改为 wss://。若连不上请确认 Broker 已开启安全 WebSocket 端口。"));
    return { protocol: 'wss://', portHint: '8084' };
  }
  return { protocol: 'wss://' };
};

export function parseTiezConfigQr(raw: string): ParsedConfigQr {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw ?? '').trim());
  } catch {
    throw new Error(t("不是有效的 TieZ 配置二维码"));
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error(t("配置二维码格式不正确"));
  }

  const data = parsed as Record<string, unknown>;
  const type = asTrimmed(data.type);
  const warnings: string[] = [];

  if (type === 'tiez-mqtt') {
    const mqtt = (data.mqtt && typeof data.mqtt === 'object' ? data.mqtt : {}) as Record<string, unknown>;
    const server = asTrimmed(mqtt.server);
    const topic = asTrimmed(mqtt.topic);
    if (!server || !topic) {
      throw new Error(t("MQTT 配置不完整，请确认电脑端已填写服务器和主题"));
    }
    return {
      kind: 'mqtt',
      warnings,
      payload: {
        v: 1,
        type: 'tiez-mqtt',
        mqtt: {
          server,
          port: asTrimmed(mqtt.port),
          protocol: asTrimmed(mqtt.protocol) || 'wss://',
          wsPath: asTrimmed(mqtt.wsPath) || '/mqtt',
          username: asTrimmed(mqtt.username),
          password: String(mqtt.password ?? ''),
          topic,
        },
        e2eKey: asTrimmed(data.e2eKey),
      },
    };
  }

  if (type === 'tiez-webdav') {
    const webdav = (data.webdav && typeof data.webdav === 'object' ? data.webdav : {}) as Record<string, unknown>;
    const url = asTrimmed(webdav.url);
    if (!url) {
      throw new Error(t("WebDAV 配置不完整，请确认电脑端已填写服务器地址"));
    }
    return {
      kind: 'webdav',
      warnings,
      payload: {
        v: 1,
        type: 'tiez-webdav',
        webdav: {
          url,
          username: asTrimmed(webdav.username),
          password: String(webdav.password ?? ''),
          basePath: asTrimmed(webdav.basePath) || 'tiez-sync',
        },
        e2eKey: asTrimmed(data.e2eKey),
      },
    };
  }

  throw new Error(t("请扫描电脑端 MQTT 或 WebDAV 设置里的配置二维码"));
}

export function applyConfigQrToSettings(
  current: MobileSyncSettings,
  parsed: ParsedConfigQr,
  options: { tcp?: boolean } = {}
): { next: MobileSyncSettings; warnings: string[] } {
  const warnings = [...parsed.warnings];
  // The code mirrors the desktop: its key, or none when encryption is off
  // there (a phone keeping an old key would send what the desktop can't read).
  const e2eKey = parseE2eKey(parsed.payload.e2eKey) ? parsed.payload.e2eKey! : '';
  if (e2eKey && e2eKey !== current.e2eKey) {
    warnings.push(t("已导入端到端加密密钥。"));
  } else if (!e2eKey && current.e2eKey) {
    warnings.push(t("电脑端没有开启端到端加密，手机端已关闭加密。"));
  }

  if (parsed.kind === 'mqtt') {
    const mqtt = parsed.payload.mqtt;
    const { protocol, portHint } = normalizeMqttProtocol(mqtt.protocol || 'wss://', warnings, !!options.tcp);
    const rawPort = asTrimmed(mqtt.port);
    const shouldSwapDefaultPort =
      !!portHint &&
      (!rawPort || rawPort === '1883' || rawPort === '8883' || rawPort === '80' || rawPort === '443');

    return {
      warnings,
      next: {
        ...current,
        mqttServer: asTrimmed(mqtt.server),
        mqttPort: shouldSwapDefaultPort ? portHint! : rawPort || current.mqttPort,
        mqttProtocol: protocol,
        mqttWsPath: asTrimmed(mqtt.wsPath) || '/mqtt',
        mqttUsername: asTrimmed(mqtt.username),
        mqttPassword: String(mqtt.password ?? ''),
        mqttTopic: asTrimmed(mqtt.topic),
        e2eKey,
        pushStrategy: 'mqtt',
      },
    };
  }

  const webdav = parsed.payload.webdav;
  return {
    warnings,
    next: {
      ...current,
      webdavUrl: asTrimmed(webdav.url),
      webdavUsername: asTrimmed(webdav.username),
      webdavPassword: String(webdav.password ?? ''),
      webdavBasePath: asTrimmed(webdav.basePath) || 'tiez-sync',
      e2eKey,
      pushStrategy: 'webdav',
    },
  };
}

import { t } from '../i18n/core.ts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { parseLanKey } from './lanSealCore';

export type TransferConnection = {
  baseUrl: string;
  accessToken: string | null;
  /** From the pairing QR's #k= fragment; null for desktops without encryption. */
  lanKey: Uint8Array | null;
};

const STORED_TRANSFER_CONNECTION_KEY = 'lastDeviceIp';

export function parseTransferConnection(rawValue: string): TransferConnection {
  const value = rawValue.trim();
  if (!value) {
    throw new Error(t("连接地址为空"));
  }

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `http://${value}`;
  const parsed = new URL(withProtocol);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(t("不支持的连接协议"));
  }
  if (!parsed.hostname || !parsed.port) {
    throw new Error(t("连接地址缺少设备 IP 或端口"));
  }

  return {
    baseUrl: `${parsed.protocol}//${parsed.host}`,
    accessToken: parsed.searchParams.get('auth')?.trim() || null,
    lanKey: parseLanKey(new URLSearchParams(parsed.hash.slice(1)).get('k')),
  };
}

/** Name for a saved computer; the desktop doesn't report its own name. */
export function transferDeviceLabel(rawValue: string) {
  try {
    const host = new URL(parseTransferConnection(rawValue).baseUrl).hostname;
    return t("电脑 {0}", host);
  } catch {
    return t("电脑");
  }
}

export function buildTransferUrl(connection: TransferConnection, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${connection.baseUrl}${normalizedPath}`;
}

/**
 * The token goes in an Authorization header (see openTransferSocket), never
 * in the URL, where proxies and logs could keep it.
 */
export function buildTransferWebSocketUrl(connection: TransferConnection): string {
  const url = new URL(buildTransferUrl(connection, '/ws'));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  // Every frame is a sealed box (docs/LAN-TRANSFER-ENCRYPTION.md).
  if (connection.lanKey) url.searchParams.set('s', '1');
  return url.toString();
}

/** React Native's WebSocket takes headers as a third argument. */
type HeaderedWebSocket = new (url: string, protocols?: string | string[] | null, options?: { headers: Record<string, string> }) => WebSocket;

export function openTransferSocket(connection: TransferConnection): WebSocket {
  const Socket = WebSocket as unknown as HeaderedWebSocket;
  return new Socket(buildTransferWebSocketUrl(connection), null, { headers: buildTransferHeaders(connection) });
}

export function buildTransferHeaders(
  connection: TransferConnection,
  headers: Record<string, string> = {},
): Record<string, string> {
  if (!connection.accessToken) return headers;
  return {
    ...headers,
    Authorization: `Bearer ${connection.accessToken}`,
  };
}

async function canUseSecureStore() {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function loadStoredTransferConnection() {
  const legacyValue = await AsyncStorage.getItem(STORED_TRANSFER_CONNECTION_KEY);
  if (!(await canUseSecureStore())) return legacyValue;

  const secureValue = await SecureStore.getItemAsync(STORED_TRANSFER_CONNECTION_KEY);
  if (secureValue != null) {
    if (legacyValue != null) {
      await AsyncStorage.removeItem(STORED_TRANSFER_CONNECTION_KEY);
    }
    return secureValue;
  }

  if (legacyValue != null) {
    await SecureStore.setItemAsync(STORED_TRANSFER_CONNECTION_KEY, legacyValue);
    await AsyncStorage.removeItem(STORED_TRANSFER_CONNECTION_KEY);
  }
  return legacyValue;
}

export async function saveStoredTransferConnection(value: string) {
  if (!(await canUseSecureStore())) {
    await AsyncStorage.setItem(STORED_TRANSFER_CONNECTION_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(STORED_TRANSFER_CONNECTION_KEY, value);
  await AsyncStorage.removeItem(STORED_TRANSFER_CONNECTION_KEY);
}

export async function clearStoredTransferConnection() {
  await AsyncStorage.removeItem(STORED_TRANSFER_CONNECTION_KEY);
  if (await canUseSecureStore()) {
    await SecureStore.deleteItemAsync(STORED_TRANSFER_CONNECTION_KEY);
  }
}

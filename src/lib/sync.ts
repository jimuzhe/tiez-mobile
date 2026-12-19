import { getLanguage, t } from '../i18n/core.ts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import {
  loadStoredTransferConnection,
  parseTransferConnection,
} from './transferConnection';
import { clearTransferMediaCache, sendTransferText } from './transferApi';
import {
  clearKeyboardClipboardDuring,
  keyboardClipboardAvailable,
  isKeyboardAutoRefreshEnabled,
  isKeyboardClipboardEnabled,
  KEYBOARD_INLINE_MEDIA_BUDGET,
  MAX_KEYBOARD_HISTORY_ITEMS,
  MAX_KEYBOARD_TEXT_LENGTH,
  publishKeyboardClipboard,
  readKeyboardClipboardHistory,
  setKeyboardAutoRefreshConnection,
  startKeyboardClipboardRefresh,
  type KeyboardClipboardItem,
} from './keyboardClipboard';
import { decodeBase64Bytes } from './base64';
import {
  clearManagedDiskCaches,
  getCachedImageBlobUri,
  getManagedDiskCacheBytes,
  readCachedTextBlob,
  readImageFileAsDataUrl,
  writeCachedImageBlob,
  writeCachedTextBlob,
} from './blobCache';
import {
  buildWebDavPaths,
  DEFAULT_WEBDAV_BASE_PATH,
  deleteWebDavFile,
  ensureWebDavDirectories,
  fetchWebDavBlob,
  fetchWebDavJson,
  invalidateEnsuredWebDavSpaces,
  listWebDavCollection,
  logWebDavDebug,
  normalizeWebDavBasePath,
  parseSnapshotIds,
  parseWebDavOpRefs,
  putWebDavJson,
  reportE2eMismatch,
  resetE2eMismatchFlag,
  setE2eMismatchListener,
  testWebDavConnection,
  webDavOpsFilename,
  type WebDavOpRef,
  type WebDavPaths,
} from './webdavClient';
import { publishBatchToMqtt, publishToMqtt, testMqttConnection as testMqttOverWebSocket } from './mqtt_client';
import { checkNative, nativeMqttAvailable, publishNative, syncShortcutRelay, takeShortcutUploads } from './shortcutRelay';
import { buildRecordEdit, type RecordEdit } from './recordEdit';
import { phoneSourceApp, sanitizeDeviceName } from './deviceNameCore';
import { setThisPhoneName } from './records';

export { setE2eMismatchListener, testWebDavConnection };

/** Tests broker reachability and sign-in with the draft settings, natively where available. */
export async function testMqttConnection(settings: MobileSyncSettings) {
  if (!nativeMqttAvailable) return testMqttOverWebSocket(settings);
  if (!settings.mqttServer.trim()) throw new Error(t("请先填写 MQTT 服务器地址"));
  await checkNative(settings);
}

export type PushStrategy = 'mqtt' | 'webdav';
// mqtt:// and mqtts:// work only where the native client is (iOS, see shortcutRelay.ts).
export type MqttProtocol = 'mqtt://' | 'mqtts://' | 'ws://' | 'wss://';

export type MobileSyncSettings = {
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
  webdavBasePath: string;
  mqttServer: string;
  mqttPort: string;
  mqttUsername: string;
  mqttPassword: string;
  mqttTopic: string;
  mqttClientId: string;
  mqttProtocol: MqttProtocol;
  mqttWsPath: string;
  mqttTlsInsecure: boolean;
  /** Shared end-to-end key (base64url); "" = encryption off. See lib/e2eCore.ts. */
  e2eKey: string;
  autoPushOnLaunch: boolean;
  pushStrategy: PushStrategy;
  /** Name the computer shows for this phone; '' = a generic "手机". See lib/deviceNameCore.ts. */
  deviceName: string;
};

export type SyncedEntry = {
  id: string;
  content_type: string;
  content: string;
  html_content?: string | null;
  source_app: string;
  timestamp: number;
  preview: string;
  is_pinned?: boolean;
  tags: string[];
  use_count?: number;
  pinned_order?: number;
  /** Copied with formatting on the desktop (content_type is reported as text). */
  is_rich_text?: boolean;
  /** Identifies the record on every device (content type + content hash). */
  sync_key?: string;
};

export type LocalClipboardEntry = {
  id: string;
  content: string;
  createdAt: number;
  /** Result of the last upload. Entries saved before this field existed were all sent. */
  status?: 'sent' | 'failed';
};

type CloudSyncItem = {
  content_type: string;
  content: string;
  content_hash: number;
  deleted_at: number;
  html_content?: string | null;
  content_blob_hash?: string | null;
  html_blob_hash?: string | null;
  source_app: string;
  timestamp: number;
  preview: string;
  is_pinned: boolean;
  tags: string[];
  use_count: number;
  pinned_order: number;
  /** When the desktop last edited the tags (0 or missing: unknown). */
  tags_updated_at?: number;
};

type WebDavDeviceSnapshot = {
  device_id: string;
  updated_at: number;
  latest_op_seq: number;
  entries: CloudSyncItem[];
};

type WebDavOpsBatch = {
  device_id: string;
  seq: number;
  updated_at: number;
  entries: CloudSyncItem[];
};

type WebDavDeviceHead = {
  latest_op_seq: number;
  snapshot_updated_at: number;
  snapshot_op_seq: number;
  settings_updated_at: number;
};

type WebDavSyncHead = {
  updated_at: number;
  devices: Record<string, WebDavDeviceHead>;
};

type SnapshotCursorEntry = {
  snapshotUpdatedAt: number;
  snapshotOpSeq: number;
};

export const STORAGE_KEYS = {
  webdavUrl: 'mobile.cloud_sync_webdav_url',
  webdavUsername: 'mobile.cloud_sync_webdav_username',
  webdavPassword: 'mobile.cloud_sync_webdav_password',
  webdavBasePath: 'mobile.cloud_sync_webdav_base_path',
  mqttServer: 'mobile.sync_mqtt_server',
  mqttPort: 'mobile.sync_mqtt_port',
  mqttUsername: 'mobile.sync_mqtt_username',
  mqttPassword: 'mobile.sync_mqtt_password',
  mqttTopic: 'mobile.sync_mqtt_topic',
  mqttClientId: 'mobile.sync_mqtt_client_id',
  mqttProtocol: 'mobile.sync_mqtt_protocol',
  mqttWsPath: 'mobile.sync_mqtt_ws_path',
  mqttTlsInsecure: 'mobile.sync_mqtt_tls_insecure',
  e2eKey: 'mobile.e2e_key',
  autoPushOnLaunch: 'mobile.auto_push_on_launch',
  pushStrategy: 'mobile.push_strategy',
  deviceName: 'mobile.device_name',
  pushHistory: 'mobile.push_clipboard_history',
  webdavDeviceId: 'mobile.cloud_sync_webdav_device_id',
  webdavLocalSeq: 'mobile.cloud_sync_webdav_local_seq',
  webdavOpCursorMap: 'mobile.cloud_sync_webdav_op_cursor_map',
  webdavSnapshotCursorMap: 'mobile.cloud_sync_webdav_snapshot_cursor_map',
  webdavCacheSchemaVersion: 'mobile.cloud_sync_webdav_cache_schema_version',
  webdavLocalIndex: 'mobile.cloud_sync_webdav_local_index',
  webdavLocalItems: 'mobile.cloud_sync_webdav_local_items',
  webdavPulledItems: 'mobile.cloud_sync_webdav_pulled_items',
  keyboardAutoRefreshOptOut: 'mobile.keyboard_auto_refresh_opt_out',
} as const;

const CACHE_KEY_PREFIXES = [
  STORAGE_KEYS.webdavOpCursorMap,
  STORAGE_KEYS.webdavSnapshotCursorMap,
  STORAGE_KEYS.webdavCacheSchemaVersion,
  STORAGE_KEYS.webdavLocalIndex,
  STORAGE_KEYS.webdavLocalItems,
  STORAGE_KEYS.webdavPulledItems,
] as const;

const DEFAULT_SETTINGS: MobileSyncSettings = {
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  webdavBasePath: DEFAULT_WEBDAV_BASE_PATH,
  mqttServer: '',
  mqttPort: '443',
  mqttUsername: '',
  mqttPassword: '',
  mqttTopic: '',
  mqttClientId: `tiez_mobile_${Math.random().toString(36).substring(2, 10)}`,
  mqttProtocol: 'wss://',
  mqttWsPath: '/mqtt',
  mqttTlsInsecure: false,
  e2eKey: '',
  autoPushOnLaunch: false,
  pushStrategy: 'mqtt',
  deviceName: '',
};

const MAX_LOCAL_SYNC_ITEMS = 200;
const MAX_REMOTE_SYNC_ITEMS = 400;
const MAX_REMOTE_TOMBSTONES = 800;
const WEBDAV_CACHE_SCHEMA_VERSION = '3';
const BLOB_CONCURRENCY = 4;
const OPS_CONCURRENCY = 4;
const LAN_PUSH_TIMEOUT_MS = 2500;

const SENSITIVE_SETTING_KEYS = [
  STORAGE_KEYS.webdavUsername,
  STORAGE_KEYS.webdavPassword,
  STORAGE_KEYS.mqttUsername,
  STORAGE_KEYS.mqttPassword,
  STORAGE_KEYS.e2eKey,
] as const;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

// Serialize local WebDAV pushes so rapid uploads never reuse the same op seq.
let webdavPushChain: Promise<void> = Promise.resolve();

function enqueueWebDavPush<T>(task: () => Promise<T>): Promise<T> {
  const next = webdavPushChain.then(task);
  webdavPushChain = next.then(() => undefined, () => undefined);
  return next;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runWorker = async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function isSecureStoreAvailable() {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

async function loadSensitiveSetting(key: (typeof SENSITIVE_SETTING_KEYS)[number]) {
  const legacyValue = await AsyncStorage.getItem(key);
  if (!(await isSecureStoreAvailable())) {
    return legacyValue;
  }

  const secureValue = await SecureStore.getItemAsync(key);
  if (secureValue != null) {
    if (legacyValue != null) {
      await AsyncStorage.removeItem(key);
    }
    return secureValue;
  }

  if (legacyValue != null) {
    await SecureStore.setItemAsync(key, legacyValue);
    await AsyncStorage.removeItem(key);
  }
  return legacyValue;
}

async function saveSensitiveSetting(
  key: (typeof SENSITIVE_SETTING_KEYS)[number],
  value: string,
) {
  if (!(await isSecureStoreAvailable())) {
    await AsyncStorage.setItem(key, value);
    return;
  }

  if (value) {
    await SecureStore.setItemAsync(key, value);
  } else {
    await SecureStore.deleteItemAsync(key);
  }
  await AsyncStorage.removeItem(key);
}

function nowMs() {
  return Date.now();
}

function estimateStorageBytes(value: string | null) {
  if (!value) return 0;
  return value.length * 2;
}

export function formatCacheSize(bytes: number) {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getWebDavSyncSpaceKey(
  settings?: Pick<MobileSyncSettings, 'webdavUrl' | 'webdavUsername' | 'webdavBasePath'> | null,
): string {
  if (!settings) return 'default';
  const url = (settings.webdavUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  const username = (settings.webdavUsername || '').trim().toLowerCase();
  const basePath = normalizeWebDavBasePath(settings.webdavBasePath || '');
  if (!url) return 'default';

  let hash = 0;
  const raw = `${url}::${username}::${basePath}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) - hash) + raw.charCodeAt(i);
    hash |= 0;
  }
  const safePrefix = url.replace(/[^a-z0-9]/gi, '_').slice(0, 24);
  return `${safePrefix}_${(hash >>> 0).toString(36)}`;
}

/** Full WebDAV source fingerprint (including password & E2E key) to detect any config change. */
export function getWebDavAccountFingerprint(
  settings: Pick<MobileSyncSettings, 'webdavUrl' | 'webdavUsername' | 'webdavPassword' | 'webdavBasePath' | 'e2eKey'>,
): string {
  return [
    settings.webdavUrl.trim().replace(/\/+$/, ''),
    settings.webdavUsername.trim(),
    settings.webdavPassword,
    normalizeWebDavBasePath(settings.webdavBasePath),
    settings.e2eKey.trim(),
  ].join('\u0000');
}

function getScopedStorageKey(baseKey: string, spaceKey: string): string {
  return `${baseKey}.${spaceKey}`;
}

async function listAllCacheStorageKeys(): Promise<string[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    return keys.filter((key) =>
      CACHE_KEY_PREFIXES.some((prefix) => key === prefix || key.startsWith(`${prefix}.`)),
    );
  } catch {
    return [...CACHE_KEY_PREFIXES];
  }
}

export async function getLocalSyncCacheSize(_settings?: MobileSyncSettings) {
  const [cacheKeys, diskBytes] = await Promise.all([
    listAllCacheStorageKeys(),
    getManagedDiskCacheBytes(),
  ]);
  let storageBytes = 0;
  if (cacheKeys.length > 0) {
    const pairs = await AsyncStorage.multiGet(cacheKeys).catch(() => []);
    storageBytes = pairs.reduce((total, [, value]) => total + estimateStorageBytes(value), 0);
  }
  return storageBytes + diskBytes;
}

export async function clearLocalSyncCache(_settings?: MobileSyncSettings) {
  const cacheKeys = await listAllCacheStorageKeys();
  await clearKeyboardClipboardDuring(async () => {
    if (cacheKeys.length > 0) {
      await AsyncStorage.multiRemove(cacheKeys);
    }
    await clearManagedDiskCaches();
    clearTransferMediaCache();
    invalidateEnsuredWebDavSpaces();
  });
}

function hashString(input: string) {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function hashBytes(bytes: Uint8Array) {
  let hash = 2166136261;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 1;
}

function computeSyncContentHash(contentType: string, content: string) {
  if (contentType === 'image') {
    const trimmed = content.trim();
    const commaIndex = trimmed.indexOf(',');
    if (trimmed.startsWith('data:') && commaIndex >= 0) {
      const decoded = decodeBase64Bytes(trimmed.slice(commaIndex + 1));
      if (decoded) return hashBytes(decoded);
    }
  }
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return hashBytes(utf8Encoder.encode(normalized));
}

function resolvedContentHash(item: CloudSyncItem) {
  // Prefer the wire `content_hash` when present so live items and deletion
  // tombstones match identically across desktop, mobile app, and native keyboards.
  if (item.content_hash && item.content_hash !== 0) {
    return item.content_hash;
  }
  return computeSyncContentHash(item.content_type, item.content);
}

function syncKeyForItem(item: CloudSyncItem) {
  const hash = resolvedContentHash(item);
  if (!hash) return null;
  return `${item.content_type}:${hash}`;
}

function syncDigestForItem(item: CloudSyncItem) {
  const digestSeed = JSON.stringify({
    contentHash: resolvedContentHash(item),
    contentBlobHash: item.content_blob_hash ?? '',
    deletedAt: item.deleted_at,
    htmlContent: item.html_content ?? '',
    htmlBlobHash: item.html_blob_hash ?? '',
    isPinned: item.is_pinned,
    pinnedOrder: item.pinned_order,
    preview: item.preview,
    sourceApp: item.source_app,
    tags: item.tags,
    timestamp: item.timestamp,
    useCount: item.use_count,
  });
  return String(hashString(digestSeed));
}

function normalizeCloudItem(item: Partial<CloudSyncItem> & Pick<CloudSyncItem, 'content_type' | 'content'>): CloudSyncItem {
  const deletedAt = item.deleted_at ?? 0;
  const contentHash =
    item.content_hash && item.content_hash !== 0
      ? item.content_hash
      : computeSyncContentHash(item.content_type, item.content);

  return {
    content_type: item.content_type,
    content: item.content,
    content_hash: contentHash,
    deleted_at: deletedAt,
    html_content: item.html_content ?? null,
    content_blob_hash: item.content_blob_hash ?? null,
    html_blob_hash: item.html_blob_hash ?? null,
    source_app: item.source_app ?? 'mobile',
    timestamp: item.timestamp ?? nowMs(),
    preview: item.preview ?? item.content.slice(0, 160),
    is_pinned: item.is_pinned ?? false,
    tags: item.tags ?? [],
    use_count: item.use_count ?? 0,
    pinned_order: item.pinned_order ?? 0,
    ...(item.tags_updated_at ? { tags_updated_at: item.tags_updated_at } : {}),
  };
}

function toSyncedEntry(item: CloudSyncItem, index: number): SyncedEntry {
  const isRichText = item.content_type === 'rich_text';
  return {
    id: `${resolvedContentHash(item)}-${item.timestamp}-${index}`,
    content_type: isRichText ? 'text' : item.content_type,
    content: item.content,
    html_content: null,
    source_app: item.source_app,
    timestamp: item.timestamp,
    preview: item.preview,
    is_pinned: item.is_pinned,
    tags: item.tags,
    use_count: item.use_count,
    pinned_order: item.pinned_order,
    is_rich_text: isRichText,
    sync_key: syncKeyForItem(item) ?? undefined,
  };
}

function itemChangeTime(item: CloudSyncItem) {
  return Math.max(item.timestamp || 0, item.deleted_at || 0);
}

function collapseItemsBySyncKey(items: CloudSyncItem[]) {
  const map = new Map<string, CloudSyncItem>();

  items.forEach((rawItem) => {
    const item = normalizeCloudItem(rawItem);
    const syncKey = syncKeyForItem(item);
    if (!syncKey) return;

    const existing = map.get(syncKey);
    if (!existing) {
      map.set(syncKey, item);
      return;
    }

    const existingChange = itemChangeTime(existing);
    const incomingChange = itemChangeTime(item);
    const existingDeleted = (existing.deleted_at ?? 0) > 0;
    const incomingDeleted = (item.deleted_at ?? 0) > 0;
    if (
      incomingChange > existingChange ||
      (incomingChange === existingChange && (incomingDeleted || !existingDeleted))
    ) {
      map.set(syncKey, item);
    }
  });

  return map;
}

function sortCloudItemsDesc(items: CloudSyncItem[]) {
  return [...items].sort((left, right) => right.timestamp - left.timestamp);
}

/** Matches HomeScreen ordering: pinned items first (by pinned_order, then newest), then recent. */
function sortCloudItemsForDisplay(items: CloudSyncItem[]) {
  return [...items].sort((left, right) => {
    const leftPinned = left.is_pinned ? 1 : 0;
    const rightPinned = right.is_pinned ? 1 : 0;
    if (leftPinned !== rightPinned) return rightPinned - leftPinned;
    if (leftPinned) {
      const orderDiff = (right.pinned_order ?? 0) - (left.pinned_order ?? 0);
      if (orderDiff !== 0) return orderDiff;
    }
    return right.timestamp - left.timestamp;
  });
}

function pruneKeyboardShadowItems(items: CloudSyncItem[], dropAll = false): CloudSyncItem[] {
  if (dropAll) {
    return items.filter((item) => item.source_app !== 'keyboard');
  }
  const realItems = items.filter((item) => item.source_app !== 'keyboard' && isVisibleCloudItem(item));
  const realTexts = new Set(
    realItems
      .filter((item) => item.content_type !== 'image' && item.content.trim().length > 0)
      .map((item) => item.content.trim()),
  );
  const realHtmlBlobs = new Set(
    realItems.map((item) => item.html_blob_hash).filter((v): v is string => !!v),
  );
  const realContentBlobs = new Set(
    realItems.map((item) => item.content_blob_hash).filter((v): v is string => !!v),
  );
  return items.filter((item) => {
    if (item.source_app !== 'keyboard') return true;
    if (item.content_type !== 'image' && !item.content.trim()) return false;
    if (item.content_type !== 'image' && realTexts.has(item.content.trim())) return false;
    if (item.html_blob_hash && realHtmlBlobs.has(item.html_blob_hash)) return false;
    if (item.content_blob_hash && realContentBlobs.has(item.content_blob_hash)) return false;
    return true;
  });
}

/**
 * Resolves a single item's blob from disk cache first, falling back to WebDAV.
 * Images are written as local `file://` files to avoid keeping multi-MB Base64
 * strings in JS memory and AsyncStorage.
 */
async function enrichCloudItem(
  item: CloudSyncItem,
  settings: MobileSyncSettings,
  blobsPath: string,
  spaceKey: string,
) {
  if (item.content_blob_hash) {
    if (item.content_type === 'image') {
      const cachedUri = await getCachedImageBlobUri(spaceKey, item.content_blob_hash);
      if (cachedUri) {
        item.content = cachedUri;
      } else {
        const bytes = await fetchWebDavBlob(settings, blobsPath, 'image', item.content_blob_hash);
        const { uri, rawBytes } = await writeCachedImageBlob(spaceKey, item.content_blob_hash, bytes);
        item.content = uri;
        if (!item.content_hash) {
          item.content_hash = hashBytes(rawBytes);
        }
      }
    } else {
      const cachedText = await readCachedTextBlob(spaceKey, item.content_blob_hash);
      if (cachedText !== null) {
        item.content = cachedText;
      } else {
        const bytes = await fetchWebDavBlob(settings, blobsPath, 'content', item.content_blob_hash);
        const text = utf8Decoder.decode(bytes);
        await writeCachedTextBlob(spaceKey, item.content_blob_hash, text).catch(() => {});
        item.content = text;
        if (!item.content_hash) {
          item.content_hash = computeSyncContentHash(item.content_type, text);
        }
      }
    }
  }

  // Mobile displays plain text for rich entries; the keyboard fetches HTML
  // blobs lazily on copy. Keep small inline HTML (when there is no blob hash)
  // so keyboard snapshots published by the app match direct WebDAV pulls.
  if (item.content_type === 'rich_text' && (item.html_blob_hash || (item.html_content?.length ?? 0) > 32_768)) {
    item.html_content = null;
  }

  if (!item.preview.trim()) {
    item.preview = item.content_type === 'image' ? '图片' : item.content.slice(0, 160);
  }

  if (!item.content_hash && item.deleted_at === 0 && item.content && !item.content_blob_hash) {
    item.content_hash = computeSyncContentHash(item.content_type, item.content);
  }
}

/**
 * Fills in blob contents concurrently (up to 4 in flight). An item whose blob
 * cannot be read (missing, server error, different key) is skipped individually
 * instead of discarding the whole device snapshot.
 */
async function enrichCloudItemsAfterPull(
  items: CloudSyncItem[],
  settings: MobileSyncSettings,
  blobsPath: string,
  spaceKey: string,
): Promise<CloudSyncItem[]> {
  const results = await mapWithConcurrency(items, BLOB_CONCURRENCY, async (item) => {
    try {
      await enrichCloudItem(item, settings, blobsPath, spaceKey);
      return item;
    } catch (error) {
      logWebDavDebug('Skipping item whose blob failed to download', {
        blob: item.content_blob_hash,
        error: String(error),
      });
      return null;
    }
  });
  return results.filter((item): item is CloudSyncItem => item !== null);
}

/** Re-attaches cached local blob files (`file://` / full text) to compact disk entries. */
async function hydrateItemsFromBlobCache(items: CloudSyncItem[], spaceKey: string): Promise<CloudSyncItem[]> {
  return mapWithConcurrency(items, 8, async (item) => {
    if (!item.content_blob_hash) return item;
    if (item.content_type === 'image') {
      if (item.content.startsWith('file://') || item.content.startsWith('data:image/')) return item;
      const uri = await getCachedImageBlobUri(spaceKey, item.content_blob_hash);
      return uri ? { ...item, content: uri } : item;
    }
    const text = await readCachedTextBlob(spaceKey, item.content_blob_hash);
    return text !== null ? { ...item, content: text } : item;
  });
}

function isVisibleCloudItem(item: CloudSyncItem) {
  if (item.deleted_at > 0) return false;
  return ['text', 'code', 'url', 'rich_text', 'image'].includes(item.content_type);
}

function dedupeEntries(entries: SyncedEntry[]) {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = [
      entry.content_type,
      entry.content,
      entry.preview,
      entry.timestamp,
      entry.tags.join('|'),
    ].join('::');

    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadJsonStorage<T>(key: string, fallback: T): Promise<T> {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWebDavDebug('AsyncStorage read failed', { key, message });
    if (message.includes('CursorWindow') || message.includes('Row too big')) {
      await AsyncStorage.removeItem(key).catch(() => {});
    }
    return fallback;
  }

  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function saveJsonStorage(key: string, value: unknown) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

function compactCloudItemForCache(item: CloudSyncItem): CloudSyncItem {
  const normalized = normalizeCloudItem(item);
  if (normalized.content_type === 'rich_text') normalized.html_content = null;

  if (!normalized.content_blob_hash && !normalized.html_blob_hash) {
    return normalized;
  }

  // Keep `file://` URI for cached images (tiny string!) so cold start shows
  // thumbnails immediately; large text blobs stay on disk via blobCache.
  const compactContent = normalized.content_blob_hash
    ? (normalized.content_type === 'image'
      ? (normalized.content.startsWith('file://') ? normalized.content : '[image content]')
      : normalized.preview.slice(0, 160))
    : normalized.content;

  return {
    ...normalized,
    content: compactContent,
    html_content: normalized.html_blob_hash ? null : normalized.html_content,
  };
}

async function getMobileWebDavDeviceId() {
  const existing = await AsyncStorage.getItem(STORAGE_KEYS.webdavDeviceId);
  if (existing?.trim()) return existing;

  const generated = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await AsyncStorage.setItem(STORAGE_KEYS.webdavDeviceId, generated);
  return generated;
}

async function loadLocalWebDavSeq(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavLocalSeq, spaceKey);
  const raw = await AsyncStorage.getItem(scopedKey);
  if (raw !== null) return Number(raw) || 0;
  if (spaceKey === 'default') {
    const legacy = await AsyncStorage.getItem(STORAGE_KEYS.webdavLocalSeq);
    return legacy ? Number(legacy) || 0 : 0;
  }
  return 0;
}

async function saveLocalWebDavSeq(seq: number, settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await AsyncStorage.setItem(getScopedStorageKey(STORAGE_KEYS.webdavLocalSeq, spaceKey), String(seq));
}

async function loadWebDavOpCursorMap(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavOpCursorMap, spaceKey);
  const scoped = await loadJsonStorage<Record<string, number> | null>(scopedKey, null);
  if (scoped) return scoped;
  if (spaceKey === 'default') {
    return loadJsonStorage<Record<string, number>>(STORAGE_KEYS.webdavOpCursorMap, {});
  }
  return {};
}

async function saveWebDavOpCursorMap(map: Record<string, number>, settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await saveJsonStorage(getScopedStorageKey(STORAGE_KEYS.webdavOpCursorMap, spaceKey), map);
}

async function loadWebDavSnapshotCursorMap(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavSnapshotCursorMap, spaceKey);
  return loadJsonStorage<Record<string, SnapshotCursorEntry>>(scopedKey, {});
}

async function saveWebDavSnapshotCursorMap(map: Record<string, SnapshotCursorEntry>, settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await saveJsonStorage(getScopedStorageKey(STORAGE_KEYS.webdavSnapshotCursorMap, spaceKey), map);
}

async function loadWebDavLocalIndex(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavLocalIndex, spaceKey);
  const scoped = await loadJsonStorage<Record<string, string> | null>(scopedKey, null);
  if (scoped) return scoped;
  if (spaceKey === 'default') {
    return loadJsonStorage<Record<string, string>>(STORAGE_KEYS.webdavLocalIndex, {});
  }
  return {};
}

async function saveWebDavLocalIndex(index: Record<string, string>, settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await saveJsonStorage(getScopedStorageKey(STORAGE_KEYS.webdavLocalIndex, spaceKey), index);
}

async function loadWebDavLocalItems(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavLocalItems, spaceKey);
  let rawItems = await loadJsonStorage<CloudSyncItem[] | null>(scopedKey, null);
  if (!rawItems && spaceKey === 'default') {
    rawItems = await loadJsonStorage<CloudSyncItem[]>(STORAGE_KEYS.webdavLocalItems, []);
  }
  return (rawItems || []).map((item) => normalizeCloudItem(item)).slice(0, MAX_LOCAL_SYNC_ITEMS);
}

async function saveWebDavLocalItems(items: CloudSyncItem[], settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await saveJsonStorage(
    getScopedStorageKey(STORAGE_KEYS.webdavLocalItems, spaceKey),
    sortCloudItemsDesc(items)
      .slice(0, MAX_LOCAL_SYNC_ITEMS)
      .map((item) => compactCloudItemForCache(item)),
  );
}

async function loadWebDavPulledItems(settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.webdavPulledItems, spaceKey);
  let rawItems = await loadJsonStorage<CloudSyncItem[] | null>(scopedKey, null);
  if (!rawItems && spaceKey === 'default') {
    rawItems = await loadJsonStorage<CloudSyncItem[]>(STORAGE_KEYS.webdavPulledItems, []);
  }
  const normalized = pruneKeyboardShadowItems(
    (rawItems || []).map((item) => normalizeCloudItem(item)),
  );
  return hydrateItemsFromBlobCache(normalized, spaceKey);
}

async function saveWebDavPulledItems(items: CloudSyncItem[], settings?: MobileSyncSettings) {
  const spaceKey = getWebDavSyncSpaceKey(settings);
  await saveJsonStorage(
    getScopedStorageKey(STORAGE_KEYS.webdavPulledItems, spaceKey),
    capCloudItemsWithTombstones(items, MAX_REMOTE_SYNC_ITEMS)
      .map((item) => compactCloudItemForCache(item)),
  );
}

async function listWebDavSnapshotIds(settings: MobileSyncSettings, devicesPath: string) {
  return parseSnapshotIds(await listWebDavCollection(settings, devicesPath));
}

async function listWebDavOpRefs(settings: MobileSyncSettings, opsPath: string) {
  return parseWebDavOpRefs(await listWebDavCollection(settings, opsPath));
}

async function fetchWebDavSnapshot(
  settings: MobileSyncSettings,
  devicesPath: string,
  blobsPath: string,
  deviceId: string,
  spaceKey: string,
) {
  const snapshot = await fetchWebDavJson<WebDavDeviceSnapshot>(
    settings,
    `${devicesPath}/${deviceId}.json`,
    'snapshot',
  );
  if (!snapshot) return null;

  const normalized = {
    ...snapshot,
    latest_op_seq: snapshot.latest_op_seq ?? 0,
    entries: Array.isArray(snapshot.entries)
      ? snapshot.entries.map((entry) => normalizeCloudItem(entry))
      : [],
  };

  normalized.entries = await enrichCloudItemsAfterPull(normalized.entries, settings, blobsPath, spaceKey);
  return normalized;
}

async function fetchWebDavOpsBatch(
  settings: MobileSyncSettings,
  opsPath: string,
  blobsPath: string,
  opRef: WebDavOpRef,
  spaceKey: string,
) {
  const batch = await fetchWebDavJson<WebDavOpsBatch>(
    settings,
    `${opsPath}/${webDavOpsFilename(opRef.device_id, opRef.seq)}`,
    'ops',
  );
  if (!batch) return null;

  const normalized = {
    ...batch,
    entries: Array.isArray(batch.entries)
      ? batch.entries.map((entry) => normalizeCloudItem(entry))
      : [],
  };

  normalized.entries = await enrichCloudItemsAfterPull(normalized.entries, settings, blobsPath, spaceKey);
  return normalized;
}

async function fetchWebDavSyncHead(settings: MobileSyncSettings, headPath: string) {
  const head = await fetchWebDavJson<WebDavSyncHead>(settings, headPath);
  if (!head) return null;

  const normalizedDevices = Object.fromEntries(
    Object.entries(head.devices ?? {}).map(([deviceId, deviceHead]) => [
      deviceId,
      {
        latest_op_seq: deviceHead.latest_op_seq ?? 0,
        snapshot_updated_at: deviceHead.snapshot_updated_at ?? 0,
        snapshot_op_seq: deviceHead.snapshot_op_seq ?? 0,
        settings_updated_at: deviceHead.settings_updated_at ?? 0,
      },
    ]),
  );

  return {
    updated_at: head.updated_at ?? 0,
    devices: normalizedDevices,
  };
}

function updateWebDavHeadDevice(
  head: WebDavSyncHead,
  deviceId: string,
  updater: (device: WebDavDeviceHead) => void,
) {
  const current = head.devices[deviceId] ?? {
    latest_op_seq: 0,
    snapshot_updated_at: 0,
    snapshot_op_seq: 0,
    settings_updated_at: 0,
  };
  updater(current);
  head.devices[deviceId] = current;
}

function mergeWebDavSyncHeads(base: WebDavSyncHead, incoming: WebDavSyncHead) {
  for (const [deviceId, incomingDevice] of Object.entries(incoming.devices)) {
    updateWebDavHeadDevice(base, deviceId, (device) => {
      device.latest_op_seq = Math.max(device.latest_op_seq, incomingDevice.latest_op_seq);
      device.snapshot_updated_at = Math.max(device.snapshot_updated_at, incomingDevice.snapshot_updated_at);
      device.snapshot_op_seq = Math.max(device.snapshot_op_seq, incomingDevice.snapshot_op_seq);
      device.settings_updated_at = Math.max(device.settings_updated_at, incomingDevice.settings_updated_at);
    });
  }
  base.updated_at = Math.max(base.updated_at, incoming.updated_at);
}

function webDavSyncHeadCovers(actual: WebDavSyncHead, expected: WebDavSyncHead) {
  return Object.entries(expected.devices).every(([deviceId, expectedDevice]) => {
    const actualDevice = actual.devices[deviceId];
    return (
      actualDevice != null &&
      actualDevice.latest_op_seq >= expectedDevice.latest_op_seq &&
      actualDevice.snapshot_updated_at >= expectedDevice.snapshot_updated_at &&
      actualDevice.snapshot_op_seq >= expectedDevice.snapshot_op_seq &&
      actualDevice.settings_updated_at >= expectedDevice.settings_updated_at
    );
  });
}

async function uploadWebDavSyncHead(
  settings: MobileSyncSettings,
  headPath: string,
  head: WebDavSyncHead,
) {
  const candidate: WebDavSyncHead = {
    updated_at: head.updated_at,
    devices: Object.fromEntries(
      Object.entries(head.devices).map(([deviceId, device]) => [deviceId, { ...device }]),
    ),
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const latest = await fetchWebDavSyncHead(settings, headPath).catch(() => null);
    if (latest) mergeWebDavSyncHeads(candidate, latest);

    candidate.updated_at = Math.max(candidate.updated_at, nowMs());
    await putWebDavJson(settings, headPath, candidate);

    const verified = await fetchWebDavSyncHead(settings, headPath);
    if (verified && webDavSyncHeadCovers(verified, candidate)) {
      head.updated_at = verified.updated_at;
      head.devices = verified.devices;
      return;
    }

    if (verified) mergeWebDavSyncHeads(candidate, verified);
  }

  throw new Error(t("另一台设备正在同步，稍后再试一次"));
}

async function uploadWebDavOpsBatch(
  settings: MobileSyncSettings,
  opsPath: string,
  deviceId: string,
  seq: number,
  entries: CloudSyncItem[],
) {
  const batch: WebDavOpsBatch = {
    device_id: deviceId,
    seq,
    updated_at: nowMs(),
    entries,
  };
  await putWebDavJson(settings, `${opsPath}/${webDavOpsFilename(deviceId, seq)}`, batch, 'ops');
}

async function uploadWebDavSnapshot(
  settings: MobileSyncSettings,
  devicesPath: string,
  deviceId: string,
  latestOpSeq: number,
  entries: CloudSyncItem[],
) {
  const snapshot: WebDavDeviceSnapshot = {
    device_id: deviceId,
    updated_at: nowMs(),
    latest_op_seq: latestOpSeq,
    entries,
  };
  await putWebDavJson(settings, `${devicesPath}/${deviceId}.json`, snapshot, 'snapshot');
}

async function rebuildWebDavSyncHead(settings: MobileSyncSettings, paths: WebDavPaths, spaceKey: string) {
  const head: WebDavSyncHead = { updated_at: nowMs(), devices: {} };

  const [opRefs, snapshotIds] = await Promise.all([
    listWebDavOpRefs(settings, paths.opsPath),
    listWebDavSnapshotIds(settings, paths.devicesPath),
  ]);

  opRefs.forEach((opRef) => {
    updateWebDavHeadDevice(head, opRef.device_id, (device) => {
      device.latest_op_seq = Math.max(device.latest_op_seq, opRef.seq);
    });
  });

  const snapshots = await mapWithConcurrency(snapshotIds, 3, async (deviceId) => ({
    deviceId,
    snapshot: await fetchWebDavSnapshot(settings, paths.devicesPath, paths.blobsPath, deviceId, spaceKey).catch(() => null),
  }));

  snapshots.forEach(({ deviceId, snapshot }) => {
    if (!snapshot) return;
    updateWebDavHeadDevice(head, deviceId, (device) => {
      device.latest_op_seq = Math.max(device.latest_op_seq, snapshot.latest_op_seq ?? 0);
      device.snapshot_updated_at = Math.max(device.snapshot_updated_at, snapshot.updated_at ?? 0);
      device.snapshot_op_seq = Math.max(device.snapshot_op_seq, snapshot.latest_op_seq ?? 0);
    });
  });

  return head;
}

async function resolveWebDavSyncHead(settings: MobileSyncSettings, paths: WebDavPaths, spaceKey: string) {
  const existing = await fetchWebDavSyncHead(settings, paths.headPath);
  if (existing) return existing;
  return rebuildWebDavSyncHead(settings, paths, spaceKey);
}

function capCloudItemsWithTombstones(items: CloudSyncItem[], maxActive: number) {
  const active = sortCloudItemsDesc(items.filter((item) => (item.deleted_at ?? 0) <= 0)).slice(0, maxActive);
  const tombstones = [...items.filter((item) => (item.deleted_at ?? 0) > 0)]
    .sort((left, right) => itemChangeTime(right) - itemChangeTime(left))
    .slice(0, MAX_REMOTE_TOMBSTONES);
  return [...active, ...tombstones];
}

function mergeCloudItems(current: CloudSyncItem[], incoming: CloudSyncItem[], maxItems: number) {
  const merged = collapseItemsBySyncKey([...current, ...incoming]);
  return capCloudItemsWithTombstones(Array.from(merged.values()), maxItems);
}

function localEntryToCloudItem(entry: LocalClipboardEntry, sourceApp: string): CloudSyncItem {
  const content = entry.content.trim();
  return normalizeCloudItem({
    content_type: 'text',
    content,
    source_app: sourceApp,
    timestamp: entry.createdAt,
    preview: content.slice(0, 160),
  });
}

async function collectLocalIncrementalItems(localItems: CloudSyncItem[], settings?: MobileSyncSettings) {
  const collapsed = collapseItemsBySyncKey(localItems);
  const previousIndex = await loadWebDavLocalIndex(settings);
  const nextIndex: Record<string, string> = {};
  const deltas: CloudSyncItem[] = [];

  for (const [syncKey, item] of collapsed.entries()) {
    const digest = syncDigestForItem(item);
    nextIndex[syncKey] = digest;
    if (previousIndex[syncKey] !== digest) {
      deltas.push(item);
    }
  }

  deltas.sort((left, right) => left.timestamp - right.timestamp);
  return { deltas, nextIndex, collapsedItems: Array.from(collapsed.values()) };
}

/**
 * Deletes this phone's spent ops before `keepSeq` once a newer snapshot has
 * superseded them, preventing `ops/` from growing unbounded on the server.
 */
async function deleteOlderOwnOps(
  settings: MobileSyncSettings,
  opsPath: string,
  deviceId: string,
  keepSeq: number,
) {
  const refs = await listWebDavOpRefs(settings, opsPath);
  const stale = refs.filter((ref) => ref.device_id === deviceId && ref.seq < keepSeq);
  await mapWithConcurrency(stale, 4, async (ref) => {
    await deleteWebDavFile(settings, `${opsPath}/${webDavOpsFilename(deviceId, ref.seq)}`);
  });
}

async function syncEntriesToWebDavIncrementally(
  entries: LocalClipboardEntry[],
  settings: MobileSyncSettings,
) {
  if (!entries.length || !isWebDavConfigured(settings)) return;
  // `mobile`, or `mobile:<name>` when this phone was given a name to show on the computer.
  const sourceApp = phoneSourceApp(settings.deviceName);
  return pushOwnCloudItems(entries.map((entry) => localEntryToCloudItem(entry, sourceApp)), settings);
}

/** Adds items to this phone's WebDAV snapshot and publishes them as a new ops batch. */
async function pushOwnCloudItems(incomingLocalItems: CloudSyncItem[], settings: MobileSyncSettings) {
  return enqueueWebDavPush(async () => {
    const spaceKey = getWebDavSyncSpaceKey(settings);
    const deviceId = await getMobileWebDavDeviceId();
    const paths = await ensureWebDavDirectories(settings, spaceKey);
    const syncHead = await resolveWebDavSyncHead(settings, paths, spaceKey);
    const existingLocalItems = await loadWebDavLocalItems(settings);
    const nextLocalItems = mergeCloudItems(existingLocalItems, incomingLocalItems, MAX_LOCAL_SYNC_ITEMS);
    const { deltas, nextIndex, collapsedItems } = await collectLocalIncrementalItems(nextLocalItems, settings);

    let nextSeq = Math.max(
      await loadLocalWebDavSeq(settings),
      syncHead.devices[deviceId]?.latest_op_seq ?? 0,
    );
    if (deltas.length > 0) {
      nextSeq += 1;
      await uploadWebDavOpsBatch(settings, paths.opsPath, deviceId, nextSeq, deltas);
      await saveLocalWebDavSeq(nextSeq, settings);
    }

    await saveWebDavLocalItems(nextLocalItems, settings);
    await saveWebDavLocalIndex(nextIndex, settings);
    await uploadWebDavSnapshot(settings, paths.devicesPath, deviceId, nextSeq, collapsedItems);

    updateWebDavHeadDevice(syncHead, deviceId, (device) => {
      device.latest_op_seq = Math.max(device.latest_op_seq, nextSeq);
      device.snapshot_updated_at = nowMs();
      device.snapshot_op_seq = Math.max(device.snapshot_op_seq, nextSeq);
    });
    syncHead.updated_at = nowMs();
    await uploadWebDavSyncHead(settings, paths.headPath, syncHead);
    await deleteOlderOwnOps(settings, paths.opsPath, deviceId, nextSeq).catch(() => {});
  });
}

export type { RecordEdit };

/**
 * Deletes, pins or unpins a record that came from WebDAV, for every device
 * (see buildRecordEdit). A delete removes the record on the desktop too,
 * pinned and tagged ones included.
 */
export async function editWebDavRecord(settings: MobileSyncSettings, syncKey: string, edit: RecordEdit) {
  if (!isWebDavConfigured(settings)) throw new Error(t("还没有配置 WebDAV"));
  const cached = await loadMergedCachedCloudItems(settings);
  const target = cached.find((item) => item.deleted_at <= 0 && syncKeyForItem(item) === syncKey);
  if (!target) throw new Error(t("这条记录已经不在了，请下拉刷新"));

  const pinnedOrders = cached.filter((item) => item.deleted_at <= 0 && item.is_pinned).map((item) => item.pinned_order);
  const { wire, local } = buildRecordEdit({ ...target, content_hash: resolvedContentHash(target) }, pinnedOrders, edit, nowMs());

  await pushOwnCloudItems([wire], settings);

  const next = mergeCloudItems(cached, [local], MAX_REMOTE_SYNC_ITEMS);
  await saveWebDavPulledItems(next, settings).catch(() => {});
  const keyboardEnabled = await isKeyboardClipboardEnabled().catch(() => false);
  if (keyboardEnabled) {
    const refresh = startKeyboardClipboardRefresh();
    const keyboardItems = await buildKeyboardClipboardItems(next);
    await publishKeyboardClipboard(
      refresh,
      () => keyboardItems,
      async () => sameKeyboardClipboardSource(settings, await loadMobileSyncSettings()),
    ).catch(() => {});
  }
  return visibleEntries(next);
}

function visibleEntries(items: CloudSyncItem[]): SyncedEntry[] {
  return dedupeEntries(
    items
      .filter((item) => isVisibleCloudItem(item))
      .map((item, index) => toSyncedEntry(item, index)),
  ).sort((left, right) => right.timestamp - left.timestamp);
}

/** Removes a text from this phone's upload history (it was never on WebDAV, or is shown as such). */
export async function removeFromPushHistory(content: string) {
  const trimmed = content.trim();
  const existing = await loadPushClipboardHistory();
  const next = existing.filter((entry) => entry.content !== trimmed);
  if (next.length !== existing.length) await savePushClipboardHistory(next);
  return next;
}

async function pullRemoteWebDavOpsFromHead(
  settings: MobileSyncSettings,
  paths: WebDavPaths,
  head: WebDavSyncHead,
  spaceKey: string,
  baseItems: CloudSyncItem[],
) {
  const localDeviceId = await getMobileWebDavDeviceId();
  const cursorMap = await loadWebDavOpCursorMap(settings);
  let nextRemoteItems = baseItems;
  let headStale = false;
  let changed = false;

  for (const [deviceId, deviceHead] of Object.entries(head.devices)) {
    if (deviceId === localDeviceId || deviceHead.latest_op_seq <= 0) continue;

    let lastSeq = cursorMap[deviceId] ?? 0;
    // The snapshot holds everything up to snapshot_op_seq and the PC prunes
    // older ops after compaction: advance past snapshot_op_seq on every pull.
    if (lastSeq < (deviceHead.snapshot_op_seq ?? 0)) {
      lastSeq = deviceHead.snapshot_op_seq ?? 0;
      cursorMap[deviceId] = lastSeq;
      changed = true;
      logWebDavDebug('Advance incremental baseline to snapshot_op_seq', {
        deviceId,
        snapshotOpSeq: lastSeq,
        latestOpSeq: deviceHead.latest_op_seq,
      });
    }
    if (deviceHead.latest_op_seq <= lastSeq) continue;

    let seq = lastSeq + 1;
    while (seq <= deviceHead.latest_op_seq) {
      const windowEnd = Math.min(deviceHead.latest_op_seq, seq + OPS_CONCURRENCY - 1);
      const seqWindow: number[] = [];
      for (let s = seq; s <= windowEnd; s += 1) seqWindow.push(s);

      const batches = await Promise.all(
        seqWindow.map(async (s) => {
          try {
            const batch = await fetchWebDavOpsBatch(
              settings,
              paths.opsPath,
              paths.blobsPath,
              { device_id: deviceId, seq: s },
              spaceKey,
            );
            return { seq: s, ok: true as const, batch };
          } catch (error) {
            return { seq: s, ok: false as const, error };
          }
        }),
      );

      let stopped = false;
      for (const result of batches) {
        if (!result.ok) {
          // Transient error: stop advancing this device and retry next pull.
          stopped = true;
          break;
        }
        if (!result.batch) {
          // 404 / compacted op: advance past it so newer ops aren't stuck.
          lastSeq = Math.max(lastSeq, result.seq);
          cursorMap[deviceId] = lastSeq;
          changed = true;
          continue;
        }
        if (result.batch.device_id !== deviceId) {
          headStale = true;
          stopped = true;
          break;
        }
        nextRemoteItems = mergeCloudItems(nextRemoteItems, result.batch.entries, MAX_REMOTE_SYNC_ITEMS);
        lastSeq = Math.max(lastSeq, result.batch.seq, result.seq);
        cursorMap[deviceId] = lastSeq;
        changed = true;
      }
      if (stopped) break;
      seq = windowEnd + 1;
    }
  }

  if (changed) {
    await saveWebDavOpCursorMap(cursorMap, settings);
  }
  return { headStale, items: nextRemoteItems };
}

/**
 * Pulls snapshots ONLY for remote devices whose `snapshot_updated_at` or
 * `snapshot_op_seq` advanced since the last successful pull (or when local
 * cache is empty), eliminating redundant full-snapshot + blob downloads.
 */
async function pullRemoteWebDavSnapshotsFromHead(
  settings: MobileSyncSettings,
  paths: WebDavPaths,
  head: WebDavSyncHead,
  spaceKey: string,
  baseItems: CloudSyncItem[],
) {
  const localDeviceId = await getMobileWebDavDeviceId();
  const snapshotCursors = await loadWebDavSnapshotCursorMap(settings);
  const hasCachedItems = baseItems.length > 0;
  let nextRemoteItems = baseItems;
  let cursorsChanged = false;

  const remoteDevices = Object.entries(head.devices)
    .filter(([deviceId, deviceHead]) => deviceId !== localDeviceId && deviceHead.snapshot_updated_at > 0)
    .sort((left, right) => right[1].snapshot_updated_at - left[1].snapshot_updated_at);

  const staleDeviceIds: Array<[string, WebDavDeviceHead]> = [];
  for (const [deviceId, deviceHead] of remoteDevices) {
    const prev = snapshotCursors[deviceId];
    const unchanged =
      hasCachedItems &&
      prev != null &&
      prev.snapshotUpdatedAt === deviceHead.snapshot_updated_at &&
      prev.snapshotOpSeq === deviceHead.snapshot_op_seq;
    if (!unchanged) {
      staleDeviceIds.push([deviceId, deviceHead]);
    }
  }

  for (const [deviceId, deviceHead] of staleDeviceIds) {
    const snapshot = await fetchWebDavSnapshot(
      settings,
      paths.devicesPath,
      paths.blobsPath,
      deviceId,
      spaceKey,
    ).catch((error) => {
      logWebDavDebug('Failed to fetch remote device snapshot', { deviceId, error: String(error) });
      return null;
    });
    if (!snapshot) continue;
    nextRemoteItems = mergeCloudItems(nextRemoteItems, snapshot.entries, MAX_REMOTE_SYNC_ITEMS);
    snapshotCursors[deviceId] = {
      snapshotUpdatedAt: deviceHead.snapshot_updated_at,
      snapshotOpSeq: deviceHead.snapshot_op_seq,
    };
    cursorsChanged = true;
  }

  if (cursorsChanged) {
    await saveWebDavSnapshotCursorMap(snapshotCursors, settings);
  }
  await saveWebDavPulledItems(nextRemoteItems, settings);
  return nextRemoteItems;
}

export async function loadMobileSyncSettings(): Promise<MobileSyncSettings> {
  const [
    webdavUrl,
    webdavUsername,
    webdavPassword,
    webdavBasePath,
    mqttServer,
    mqttPort,
    mqttUsername,
    mqttPassword,
    mqttTopic,
    mqttClientId,
    mqttProtocol,
    mqttWsPath,
    mqttTlsInsecure,
    e2eKey,
    autoPushOnLaunch,
    pushStrategy,
    deviceName,
  ] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.webdavUrl),
    loadSensitiveSetting(STORAGE_KEYS.webdavUsername),
    loadSensitiveSetting(STORAGE_KEYS.webdavPassword),
    AsyncStorage.getItem(STORAGE_KEYS.webdavBasePath),
    AsyncStorage.getItem(STORAGE_KEYS.mqttServer),
    AsyncStorage.getItem(STORAGE_KEYS.mqttPort),
    loadSensitiveSetting(STORAGE_KEYS.mqttUsername),
    loadSensitiveSetting(STORAGE_KEYS.mqttPassword),
    AsyncStorage.getItem(STORAGE_KEYS.mqttTopic),
    AsyncStorage.getItem(STORAGE_KEYS.mqttClientId),
    AsyncStorage.getItem(STORAGE_KEYS.mqttProtocol),
    AsyncStorage.getItem(STORAGE_KEYS.mqttWsPath),
    AsyncStorage.getItem(STORAGE_KEYS.mqttTlsInsecure),
    loadSensitiveSetting(STORAGE_KEYS.e2eKey),
    AsyncStorage.getItem(STORAGE_KEYS.autoPushOnLaunch),
    AsyncStorage.getItem(STORAGE_KEYS.pushStrategy),
    AsyncStorage.getItem(STORAGE_KEYS.deviceName),
  ]);

  setThisPhoneName(deviceName ?? '');
  return {
    webdavUrl: webdavUrl ?? DEFAULT_SETTINGS.webdavUrl,
    webdavUsername: webdavUsername ?? DEFAULT_SETTINGS.webdavUsername,
    webdavPassword: webdavPassword ?? DEFAULT_SETTINGS.webdavPassword,
    webdavBasePath: webdavBasePath ?? DEFAULT_SETTINGS.webdavBasePath,
    mqttServer: mqttServer ?? DEFAULT_SETTINGS.mqttServer,
    mqttPort: mqttPort ?? DEFAULT_SETTINGS.mqttPort,
    mqttUsername: mqttUsername ?? DEFAULT_SETTINGS.mqttUsername,
    mqttPassword: mqttPassword ?? DEFAULT_SETTINGS.mqttPassword,
    mqttTopic: mqttTopic ?? DEFAULT_SETTINGS.mqttTopic,
    mqttClientId: mqttClientId ?? DEFAULT_SETTINGS.mqttClientId,
    mqttProtocol: (mqttProtocol as MqttProtocol) ?? DEFAULT_SETTINGS.mqttProtocol,
    mqttWsPath: mqttWsPath ?? DEFAULT_SETTINGS.mqttWsPath,
    mqttTlsInsecure: mqttTlsInsecure === 'true',
    e2eKey: e2eKey ?? DEFAULT_SETTINGS.e2eKey,
    autoPushOnLaunch: autoPushOnLaunch === 'true',
    pushStrategy: (pushStrategy as PushStrategy) ?? DEFAULT_SETTINGS.pushStrategy,
    deviceName: sanitizeDeviceName(deviceName),
  };
}

function sameKeyboardClipboardSource(left: MobileSyncSettings, right: MobileSyncSettings) {
  return getWebDavAccountFingerprint(left) === getWebDavAccountFingerprint(right);
}

export async function saveMobileSyncSettings(settings: MobileSyncSettings) {
  const current = await loadMobileSyncSettings().catch(() => null);
  const sourceChanged = !current || !sameKeyboardClipboardSource(settings, current);

  const persistAll = async () => {
    await persistMobileSyncSettings(settings);
    if (sourceChanged) {
      invalidateEnsuredWebDavSpaces();
      // Changing E2E key or credentials on the same URL/path must reset remote
      // cursors so previously skipped/unreadable snapshots and ops are re-pulled.
      const spaceKey = getWebDavSyncSpaceKey(settings);
      await AsyncStorage.multiRemove([
        getScopedStorageKey(STORAGE_KEYS.webdavOpCursorMap, spaceKey),
        getScopedStorageKey(STORAGE_KEYS.webdavSnapshotCursorMap, spaceKey),
      ]).catch(() => {});
    }
  };

  if (keyboardClipboardAvailable && sourceChanged) {
    await clearKeyboardClipboardDuring(persistAll, true);
  } else {
    await persistAll();
  }

  if (keyboardClipboardAvailable) {
    await syncKeyboardAutoRefreshIfEligible(settings, { force: sourceChanged }).catch(() => {});
  }
}

async function buildKeyboardWebDavConnection(settings: MobileSyncSettings) {
  const url = settings.webdavUrl.trim();
  if (!/^https?:\/\//i.test(url)) return null;
  return {
    url,
    basePath: normalizeWebDavBasePath(settings.webdavBasePath),
    username: settings.webdavUsername.trim(),
    password: settings.webdavPassword,
    e2eKey: settings.e2eKey.trim(),
    deviceID: await getMobileWebDavDeviceId(),
  };
}

export async function setKeyboardAutoRefresh(enabled: boolean) {
  if (enabled) {
    await AsyncStorage.removeItem(STORAGE_KEYS.keyboardAutoRefreshOptOut).catch(() => {});
  } else {
    await AsyncStorage.setItem(STORAGE_KEYS.keyboardAutoRefreshOptOut, '1').catch(() => {});
  }
  return setKeyboardAutoRefreshConnection(async () => {
    if (!enabled) return null;
    const settings = await loadMobileSyncSettings();
    const conn = await buildKeyboardWebDavConnection(settings);
    if (!conn) throw new Error(t("请先保存 WebDAV 同步地址。"));
    return conn;
  });
}

/**
 * Automatically syncs the saved WebDAV connection into the native keyboard
 * whenever keyboard history is enabled and WebDAV is configured, unless the
 * user explicitly turned off "键盘自动拉取".
 */
export async function syncKeyboardAutoRefreshIfEligible(
  providedSettings?: MobileSyncSettings,
  options: { force?: boolean } = {},
): Promise<boolean> {
  if (!keyboardClipboardAvailable) return false;
  if (!(await isKeyboardClipboardEnabled())) return false;
  const optedOut = (await AsyncStorage.getItem(STORAGE_KEYS.keyboardAutoRefreshOptOut).catch(() => null)) === '1';
  if (optedOut) return false;

  const settings = providedSettings ?? (await loadMobileSyncSettings());
  if (!isWebDavConfigured(settings)) return false;
  if (!options.force && (await isKeyboardAutoRefreshEnabled())) return true;

  await setKeyboardAutoRefreshConnection(() => buildKeyboardWebDavConnection(settings));
  return await isKeyboardAutoRefreshEnabled();
}

async function persistMobileSyncSettings(settings: MobileSyncSettings) {
  await AsyncStorage.multiSet([
    [STORAGE_KEYS.webdavUrl, settings.webdavUrl.trim()],
    [STORAGE_KEYS.webdavBasePath, normalizeWebDavBasePath(settings.webdavBasePath)],
    [STORAGE_KEYS.mqttServer, settings.mqttServer.trim()],
    [STORAGE_KEYS.mqttPort, settings.mqttPort.trim()],
    [STORAGE_KEYS.mqttTopic, settings.mqttTopic.trim()],
    [STORAGE_KEYS.mqttClientId, settings.mqttClientId.trim()],
    [STORAGE_KEYS.mqttProtocol, settings.mqttProtocol],
    [STORAGE_KEYS.mqttWsPath, settings.mqttWsPath.trim()],
    [STORAGE_KEYS.mqttTlsInsecure, String(settings.mqttTlsInsecure)],
    [STORAGE_KEYS.autoPushOnLaunch, String(settings.autoPushOnLaunch)],
    [STORAGE_KEYS.pushStrategy, settings.pushStrategy],
    [STORAGE_KEYS.deviceName, sanitizeDeviceName(settings.deviceName)],
  ]);
  setThisPhoneName(settings.deviceName);
  await Promise.all([
    saveSensitiveSetting(STORAGE_KEYS.webdavUsername, settings.webdavUsername.trim()),
    saveSensitiveSetting(STORAGE_KEYS.webdavPassword, settings.webdavPassword),
    saveSensitiveSetting(STORAGE_KEYS.mqttUsername, settings.mqttUsername.trim()),
    saveSensitiveSetting(STORAGE_KEYS.mqttPassword, settings.mqttPassword),
    saveSensitiveSetting(STORAGE_KEYS.e2eKey, settings.e2eKey.trim()),
  ]);
  // The 上传到电脑 shortcut runs without JS, so it reads its own copy of these settings.
  await syncShortcutRelay(settings).catch((error) => console.warn('[Shortcut] relay sync failed', error));
}

export async function loadPushClipboardHistory(): Promise<LocalClipboardEntry[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.pushHistory);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as LocalClipboardEntry[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.createdAt - a.createdAt) : [];
  } catch {
    return [];
  }
}

export async function savePushClipboardHistory(entries: LocalClipboardEntry[]) {
  await AsyncStorage.setItem(STORAGE_KEYS.pushHistory, JSON.stringify(entries.slice(0, 20)));
}

export async function addClipboardSnapshotToHistory(content: string, status: 'sent' | 'failed' = 'sent') {
  return mergeIntoPushHistory([{ content, createdAt: Date.now(), status }]);
}

/** The latest attempt for a text replaces earlier ones; newest first, at most 20. */
async function mergeIntoPushHistory(items: Array<Omit<LocalClipboardEntry, 'id'>>) {
  const existing = await loadPushClipboardHistory();
  let next = existing;
  for (const item of items) {
    const content = item.content.trim();
    if (!content) continue;
    next = [
      { id: `local-${item.createdAt}-${next.length}`, content, createdAt: item.createdAt, status: item.status },
      ...next.filter((entry) => entry.content !== content),
    ];
  }
  if (next === existing) return existing;
  next = next.sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
  await savePushClipboardHistory(next);
  return next;
}

/** Moves what the Shortcuts action uploaded into this phone's upload history. */
export async function importShortcutUploads() {
  const uploads = await takeShortcutUploads();
  if (uploads.length) await mergeIntoPushHistory(uploads);
}

export function isWebDavConfigured(settings: MobileSyncSettings) {
  return settings.webdavUrl.trim().length > 0;
}

export function isMqttConfigured(settings: MobileSyncSettings) {
  return settings.mqttServer.trim().length > 0 && settings.mqttTopic.trim().length > 0;
}

async function buildKeyboardClipboardItems(cloudItems: CloudSyncItem[]): Promise<KeyboardClipboardItem[]> {
  const items: KeyboardClipboardItem[] = [];
  const seen = new Set<string>();
  let remaining = KEYBOARD_INLINE_MEDIA_BUDGET;

  const embed = (value: string | null | undefined) => {
    if (!value || value.length > remaining) return undefined;
    const bytes = utf8Encoder.encode(value).byteLength;
    if (bytes > remaining) return undefined;
    remaining -= bytes;
    return value;
  };

  for (const item of sortCloudItemsForDisplay(cloudItems)) {
    if (items.length >= MAX_KEYBOARD_HISTORY_ITEMS) break;
    if (!isVisibleCloudItem(item)) continue;
    const isPinned = item.is_pinned ? true : undefined;
    if (item.content_type === 'image') {
      const key = `image:${item.content_hash}`;
      if (seen.has(key)) continue;
      let image: string | undefined;
      if (item.content.startsWith('data:image/')) {
        image = embed(item.content);
      } else if (item.content.startsWith('file://') && remaining > 4096) {
        // Reserve ~3/4 of remaining budget since base64 expands bytes by 4/3.
        const maxRawBytes = Math.floor((remaining * 3) / 4);
        const dataUrl = await readImageFileAsDataUrl(item.content, maxRawBytes);
        image = embed(dataUrl);
      }
      if (image || item.content_blob_hash) {
        items.push({
          kind: 'image',
          text: '',
          image,
          blobHash: item.content_blob_hash ?? undefined,
          timestamp: item.timestamp,
          isPinned,
        });
        seen.add(key);
      }
      continue;
    }

    const text = item.content.length <= MAX_KEYBOARD_TEXT_LENGTH
      && (!item.content_blob_hash || item.content_hash === computeSyncContentHash(item.content_type, item.content))
      ? item.content : '';
    const normalizedText = text.trim();
    const previewSnippet = (item.preview?.trim() || item.content.slice(0, 160).trim()).slice(0, 160);
    if (item.content_type === 'rich_text') {
      const key = `richText:${item.content_hash}`;
      if (seen.has(key) || (normalizedText && seen.has(`text:${normalizedText}`))) continue;
      const html = embed(item.html_content);
      if (html || item.html_blob_hash || item.content_blob_hash) {
        items.push({
          kind: 'richText',
          text,
          preview: normalizedText ? undefined : (previewSnippet || undefined),
          html,
          blobHash: item.html_blob_hash ?? undefined,
          contentBlobHash: normalizedText ? undefined : (item.content_blob_hash ?? undefined),
          timestamp: item.timestamp,
          isPinned,
        });
        seen.add(key);
        if (normalizedText) seen.add(`text:${normalizedText}`);
        continue;
      }
    }
    if (normalizedText && !seen.has(`text:${normalizedText}`)) {
      items.push({ kind: 'text', text, timestamp: item.timestamp, isPinned });
      seen.add(`text:${normalizedText}`);
    } else if (!normalizedText && item.content_blob_hash && !seen.has(`contentBlob:${item.content_blob_hash}`)) {
      items.push({
        kind: 'text',
        text: '',
        preview: previewSnippet || undefined,
        contentBlobHash: item.content_blob_hash,
        timestamp: item.timestamp,
        isPinned,
      });
      seen.add(`contentBlob:${item.content_blob_hash}`);
    }
  }
  return items;
}

/** Turn a keyboard snapshot row into a cloud item when it has enough identity. */
function keyboardItemToCloudItem(item: KeyboardClipboardItem): CloudSyncItem | null {
  const timestamp = item.timestamp && item.timestamp > 0 ? item.timestamp : nowMs();
  const isPinned = !!item.isPinned;
  if (item.kind === 'image') {
    const content = item.image?.startsWith('data:image/') ? item.image : '';
    if (!content && !item.blobHash) return null;
    return normalizeCloudItem({
      content_type: 'image',
      content,
      content_blob_hash: item.blobHash ?? null,
      content_hash: content
        ? undefined
        : hashBytes(utf8Encoder.encode(`blob:${item.blobHash}`)),
      timestamp,
      preview: '图片',
      is_pinned: isPinned,
      source_app: 'keyboard',
    });
  }

  if (item.kind === 'richText') {
    const text = (item.text ?? '').trim();
    // Oversized rich_text items clear `text` in the keyboard; never fabricate an
    // empty-content ghost row in the app's cache when we have no full text.
    if (!text) return null;
    return normalizeCloudItem({
      content_type: 'rich_text',
      content: item.text,
      html_content: item.html ?? null,
      html_blob_hash: item.blobHash ?? null,
      content_blob_hash: null,
      timestamp,
      preview: item.preview?.trim() || text.slice(0, 160),
      is_pinned: isPinned,
      source_app: 'keyboard',
    });
  }

  const text = (item.text ?? '').trim();
  if (!text) return null;
  return normalizeCloudItem({
    content_type: 'text',
    content: item.text,
    timestamp,
    preview: text.slice(0, 160),
    is_pinned: isPinned,
    source_app: 'keyboard',
  });
}

function cloudItemsFingerprint(items: CloudSyncItem[]) {
  return items
    .map((item) =>
      [
        item.content_type,
        item.content_hash,
        item.timestamp,
        item.content_blob_hash ?? '',
        item.html_blob_hash ?? '',
        item.content.length,
      ].join(':'),
    )
    .join('|');
}

function mergePulledWithKeyboard(appItems: CloudSyncItem[], keyboardItems: KeyboardClipboardItem[]): CloudSyncItem[] {
  const converted = keyboardItems
    .map(keyboardItemToCloudItem)
    .filter((item): item is CloudSyncItem => item != null);
  if (converted.length === 0) return appItems;

  const byBlob = new Map<string, CloudSyncItem>();
  const knownText = new Set<string>();
  for (const item of appItems) {
    if (!isVisibleCloudItem(item)) continue;
    if (item.content_blob_hash) byBlob.set(`content:${item.content_blob_hash}`, item);
    if (item.html_blob_hash) byBlob.set(`html:${item.html_blob_hash}`, item);
    if (item.content_type !== 'image' && item.content.trim()) {
      knownText.add(item.content.trim());
    }
  }

  const enrichedFromBlobs: CloudSyncItem[] = [];
  const hashMergeable: CloudSyncItem[] = [];

  for (const item of converted) {
    const blobKey = item.content_blob_hash
      ? `content:${item.content_blob_hash}`
      : item.html_blob_hash
        ? `html:${item.html_blob_hash}`
        : null;
    const existing = blobKey ? byBlob.get(blobKey) : undefined;
    if (existing) {
      const existingHasFile = existing.content.startsWith('file://');
      const richerContent = existingHasFile
        ? existing.content
        : (item.content.length > existing.content.length ? item.content : existing.content);
      const richerHtml =
        (item.html_content?.length ?? 0) > (existing.html_content?.length ?? 0)
          ? item.html_content
          : existing.html_content;
      enrichedFromBlobs.push(
        normalizeCloudItem({
          ...existing,
          content: richerContent,
          html_content: richerHtml,
          content_blob_hash: existing.content_blob_hash ?? item.content_blob_hash,
          html_blob_hash: existing.html_blob_hash ?? item.html_blob_hash,
          timestamp: Math.max(existing.timestamp, item.timestamp),
        }),
      );
      continue;
    }
    // Skip if the app already has this exact text under any content_type (code/url/rich_text/text)
    // so the keyboard never injects a duplicate `source_app: "keyboard"` row.
    if (item.content_type !== 'image' && knownText.has(item.content.trim())) {
      continue;
    }
    hashMergeable.push(item);
  }

  return mergeCloudItems([...appItems, ...enrichedFromBlobs], hashMergeable, MAX_REMOTE_SYNC_ITEMS);
}

/** App disk cache merged with whatever the keyboard currently shows. */
async function loadMergedCachedCloudItems(settings: MobileSyncSettings): Promise<CloudSyncItem[]> {
  const cachedItems = await loadWebDavPulledItems(settings);
  if (!keyboardClipboardAvailable) return cachedItems;

  const keyboardItems = await readKeyboardClipboardHistory().catch(() => []);
  if (keyboardItems.length === 0) return cachedItems;

  const merged = mergePulledWithKeyboard(cachedItems, keyboardItems);
  if (cloudItemsFingerprint(merged) !== cloudItemsFingerprint(cachedItems)) {
    await saveWebDavPulledItems(merged, settings).catch(() => {});
  }
  return merged;
}

/** Last successful pull, for showing the list before a background refresh. */
export async function loadCachedWebDavEntries(settings: MobileSyncSettings): Promise<SyncedEntry[]> {
  if (!isWebDavConfigured(settings)) return [];
  const cachedItems = await loadMergedCachedCloudItems(settings);
  if (cachedItems.length === 0) return [];
  return visibleEntries(cachedItems);
}

/**
 * Pulls incremental ops and changed device snapshots from WebDAV.
 * Does NOT swallow errors with stale cache: the caller already hydrates from
 * disk via `loadCachedWebDavEntries`, so throwing lets the UI keep cached rows
 * visible while honestly displaying a sync error status.
 */
export async function fetchWebDavEntries(settings: MobileSyncSettings): Promise<SyncedEntry[]> {
  if (!isWebDavConfigured(settings)) {
    return [];
  }

  resetE2eMismatchFlag();
  const spaceKey = getWebDavSyncSpaceKey(settings);
  const keyboardRefresh = startKeyboardClipboardRefresh();
  // Read-only pull uses paths directly without issuing 5 serial MKCOL requests.
  const paths = buildWebDavPaths(settings);
  const schemaKey = getScopedStorageKey(STORAGE_KEYS.webdavCacheSchemaVersion, spaceKey);
  const savedSchema = await AsyncStorage.getItem(schemaKey).catch(() => null);
  const needsSchemaRebuild = savedSchema !== WEBDAV_CACHE_SCHEMA_VERSION;
  if (needsSchemaRebuild) {
    await Promise.all([
      saveWebDavOpCursorMap({}, settings).catch(() => {}),
      saveWebDavSnapshotCursorMap({}, settings).catch(() => {}),
    ]);
  }
  const cachedItems = needsSchemaRebuild ? [] : await loadMergedCachedCloudItems(settings);

  let syncHead = await resolveWebDavSyncHead(settings, paths, spaceKey);
  const { headStale, items: hydratedOps } = await pullRemoteWebDavOpsFromHead(
    settings,
    paths,
    syncHead,
    spaceKey,
    cachedItems,
  );

  if (headStale) {
    syncHead = await rebuildWebDavSyncHead(settings, paths, spaceKey);
    syncHead.updated_at = nowMs();
    await uploadWebDavSyncHead(settings, paths.headPath, syncHead).catch(() => {});
  }

  const pulledItems = pruneKeyboardShadowItems(
    await pullRemoteWebDavSnapshotsFromHead(
      settings,
      paths,
      syncHead,
      spaceKey,
      hydratedOps,
    ),
    true,
  );
  await saveWebDavPulledItems(pulledItems, settings).catch(() => {});
  if (needsSchemaRebuild) {
    await AsyncStorage.setItem(schemaKey, WEBDAV_CACHE_SCHEMA_VERSION).catch(() => {});
  }

  reportE2eMismatch();

  const keyboardEnabled = await isKeyboardClipboardEnabled().catch(() => false);
  if (keyboardEnabled) {
    const keyboardItems = await buildKeyboardClipboardItems(pulledItems);
    await publishKeyboardClipboard(
      keyboardRefresh,
      () => keyboardItems,
      async () => sameKeyboardClipboardSource(settings, await loadMobileSyncSettings()),
    ).catch(() => {});
  }

  return visibleEntries(pulledItems);
}

/** sender_name for LAN sends: this phone's name, or the generic one the computer maps to "手机". */
export async function loadLanSenderName() {
  const stored = await AsyncStorage.getItem(STORAGE_KEYS.deviceName).catch(() => null);
  return sanitizeDeviceName(stored) || '手机端';
}

export async function syncClipboardTextToPc(content: string, timeoutMs = LAN_PUSH_TIMEOUT_MS) {
  const rawConnection = await loadStoredTransferConnection();
  if (!rawConnection?.trim()) {
    throw new Error(t("请先在「互传」页扫码连接电脑"));
  }

  const connection = parseTransferConnection(rawConnection);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await sendTransferText(
      connection,
      {
        content,
        sender_id: 'mobile-home-sync',
        sender_name: await loadLanSenderName(),
      },
      controller.signal,
    );

    if (!response.ok) {
      const message = await response.text().catch(() => '');
      throw new Error(message || t("同步失败：{0}", response.status));
    }
  } finally {
    clearTimeout(timer);
  }
}

async function tryLanPushBatch(entries: LocalClipboardEntry[]): Promise<boolean> {
  const rawConnection = await loadStoredTransferConnection().catch(() => null);
  if (!rawConnection?.trim()) return false;
  let delivered = false;
  for (const entry of entries) {
    try {
      await syncClipboardTextToPc(entry.content, LAN_PUSH_TIMEOUT_MS);
      delivered = true;
    } catch {
      // First failure means the PC isn't reachable on current network; stop waiting.
      break;
    }
  }
  return delivered;
}

export async function pushClipboardBatchToPc(
  entries: LocalClipboardEntry[],
  options: { strategy?: PushStrategy } = {},
) {
  const settings = await loadMobileSyncSettings();
  const isStrategyMqtt = (options.strategy ?? settings.pushStrategy) === 'mqtt';

  const mqttOk = isMqttConfigured(settings);
  const webdavOk = isWebDavConfigured(settings);

  // Fire best-effort LAN push concurrently so unreachable home Wi-Fi IPs never stall cloud push.
  const lanPromise = tryLanPushBatch(entries);

  if (!mqttOk && !webdavOk) {
    const lanDelivered = await lanPromise;
    if (lanDelivered) return;
    throw new Error(t("还没有同步配置，请先在「设置 → 云端同步」里填写。"));
  }

  if (isStrategyMqtt && !mqttOk) {
    throw new Error(t("上传方式选的是 MQTT，但还没填 MQTT 配置。请在「设置 → 云端同步」填写，或改用 WebDAV。"));
  }
  if (!isStrategyMqtt && !webdavOk) {
    throw new Error(t("上传方式选的是 WebDAV，但还没填 WebDAV 配置。请在「设置 → 云端同步」填写，或改用 MQTT。"));
  }

  const cloudPromise = isStrategyMqtt
    ? pushClipboardBatchToMqtt(entries, settings)
    : syncEntriesToWebDavIncrementally(entries, settings);

  // Don't block cloud success on LAN timeout, and don't leave unhandled rejections.
  void lanPromise.catch(() => {});
  await cloudPromise;
}

export async function pushClipboardBatchToMqtt(entries: LocalClipboardEntry[], settings: MobileSyncSettings) {
  const contents = entries.map((e) => e.content);
  if (nativeMqttAvailable) await publishNative(settings, contents);
  else await publishBatchToMqtt(contents, settings);
}

export { publishToMqtt };

export function formatRelativeTime(timestamp: number) {
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.max(0, Math.floor(diffMs / 60000));

  if (diffMin < 1) return t("刚刚");
  if (diffMin < 60) return t("{0}分钟前", diffMin);

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return t("{0}小时前", diffHour);

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return t("{0}天前", diffDay);

  return new Date(timestamp).toLocaleDateString(getLanguage());
}

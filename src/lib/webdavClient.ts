import { t } from '../i18n/core.ts';
// Low-level WebDAV HTTP protocol client with AbortController timeouts,
// UTF-8 Basic Auth, directory-creation caching, and E2E box sealing/opening.
import { encodeBase64Utf8 } from './base64';
import { type E2eKind, isSealed, openBox, parseE2eKey, seal } from './e2e';
import type { MobileSyncSettings } from './sync';

export const DEFAULT_WEBDAV_BASE_PATH = 'tiez-sync';
export const WEBDAV_HEAD_FILENAME = 'head.json';
const WEBDAV_REQUEST_TIMEOUT_MS = 15_000;
const WEBDAV_BLOB_TIMEOUT_MS = 25_000;
const WEBDAV_DEBUG_LOG = __DEV__;

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8" ?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getlastmodified />
  </d:prop>
</d:propfind>`;

export type WebDavPaths = {
  devicesPath: string;
  settingsPath: string;
  opsPath: string;
  headPath: string;
  blobsPath: string;
};

export type WebDavOpRef = {
  device_id: string;
  seq: number;
};

/** Set when a file was skipped because its encryption doesn't match ours. */
let e2eMismatchSeen = false;
let e2eMismatchListener: (() => void) | null = null;

/** Cache of WebDAV account spaces whose base directories are already confirmed. */
const ensuredSpaces = new Set<string>();

export function setE2eMismatchListener(listener: (() => void) | null) {
  e2eMismatchListener = listener;
}

export function resetE2eMismatchFlag() {
  e2eMismatchSeen = false;
}

export function reportE2eMismatch() {
  if (!e2eMismatchSeen) return;
  e2eMismatchSeen = false;
  e2eMismatchListener?.();
}

export function invalidateEnsuredWebDavSpaces() {
  ensuredSpaces.clear();
}

function truncateLogText(value: string, limit = 240) {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}...`;
}

export function logWebDavDebug(message: string, extra?: Record<string, unknown>) {
  if (!WEBDAV_DEBUG_LOG) return;
  if (extra) console.log(`[WebDAV] ${message}`, extra);
  else console.log(`[WebDAV] ${message}`);
}

/**
 * Empty means the default folder ("tiez-sync"), matching the desktop app so
 * the phone never writes to the server root where the PC never looks.
 */
export function normalizeWebDavBasePath(raw: string) {
  return raw.trim().replace(/^\/+|\/+$/g, '') || DEFAULT_WEBDAV_BASE_PATH;
}

export function encodeRelativePath(relativePath: string) {
  return relativePath
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export function joinWebDavUrl(baseUrl: string, relativePath: string) {
  const trimmedBase = baseUrl.trim().replace(/\/+$/g, '');
  const encodedPath = encodeRelativePath(relativePath);
  return encodedPath ? `${trimmedBase}/${encodedPath}` : trimmedBase;
}

export function buildWebDavPaths(settings: Pick<MobileSyncSettings, 'webdavBasePath'>): WebDavPaths {
  const base = normalizeWebDavBasePath(settings.webdavBasePath);
  return {
    devicesPath: `${base}/devices`,
    settingsPath: `${base}/settings`,
    opsPath: `${base}/ops`,
    headPath: `${base}/${WEBDAV_HEAD_FILENAME}`,
    blobsPath: `${base}/blobs`,
  };
}

export function buildWebDavAuthHeaders(
  settings: Pick<MobileSyncSettings, 'webdavUsername' | 'webdavPassword'>,
  extra?: Record<string, string>,
) {
  const headers: Record<string, string> = { ...extra };
  const username = settings.webdavUsername.trim();
  if (username) {
    // Preserve password whitespace verbatim and encode credentials as UTF-8.
    headers.Authorization = `Basic ${encodeBase64Utf8(`${username}:${settings.webdavPassword}`)}`;
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = WEBDAV_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(t("WebDAV 请求超时，请检查网络连接"));
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function openDownloaded(
  settings: Pick<MobileSyncSettings, 'e2eKey'>,
  kind: E2eKind,
  bytes: Uint8Array,
): Uint8Array | null {
  const keys = parseE2eKey(settings.e2eKey);
  const sealed = isSealed(bytes);
  if (!keys && !sealed) return bytes;
  const opened = keys && sealed ? openBox(keys, kind, bytes) : null;
  if (!opened) e2eMismatchSeen = true;
  return opened;
}

function sealedBody(
  settings: Pick<MobileSyncSettings, 'e2eKey'>,
  e2eKind: E2eKind | undefined,
  json: string,
) {
  const keys = e2eKind ? parseE2eKey(settings.e2eKey) : null;
  return keys && e2eKind ? seal(keys, e2eKind, new TextEncoder().encode(json)) : json;
}

async function mkcolIfNeeded(settings: MobileSyncSettings, relativePath: string) {
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  logWebDavDebug('MKCOL request', { url, relativePath });
  const response = await fetchWithTimeout(url, {
    method: 'MKCOL',
    headers: buildWebDavAuthHeaders(settings),
  });
  logWebDavDebug('MKCOL response', { url, status: response.status });
  if (response.ok || response.status === 301 || response.status === 405 || response.status === 409) {
    return;
  }
  throw new Error(t("WebDAV 目录创建失败：{0}", response.status));
}

/**
 * Ensures WebDAV directories exist before write operations. Memoized per space
 * key so repeated uploads don't issue 5 serial MKCOL round trips every time.
 */
export async function ensureWebDavDirectories(settings: MobileSyncSettings, spaceKey: string): Promise<WebDavPaths> {
  const paths = buildWebDavPaths(settings);
  if (ensuredSpaces.has(spaceKey)) return paths;

  const base = normalizeWebDavBasePath(settings.webdavBasePath);
  let current = '';
  for (const segment of base.split('/').filter(Boolean)) {
    current = current ? `${current}/${segment}` : segment;
    await mkcolIfNeeded(settings, current);
  }
  await Promise.all([
    mkcolIfNeeded(settings, paths.devicesPath),
    mkcolIfNeeded(settings, paths.settingsPath),
    mkcolIfNeeded(settings, paths.opsPath),
    mkcolIfNeeded(settings, paths.blobsPath),
  ]);

  ensuredSpaces.add(spaceKey);
  return paths;
}

export async function listWebDavCollection(settings: MobileSyncSettings, relativePath: string) {
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  logWebDavDebug('PROPFIND request', { url, relativePath });
  const response = await fetchWithTimeout(url, {
    method: 'PROPFIND',
    headers: buildWebDavAuthHeaders(settings, {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    }),
    body: PROPFIND_BODY,
  });

  if (response.status === 404) {
    return '';
  }

  if (!response.ok && response.status !== 207) {
    const text = await response.text().catch(() => '');
    logWebDavDebug('PROPFIND failed', { url, status: response.status, body: truncateLogText(text) });
    throw new Error(t("WebDAV 列表读取失败：{0}{1}", response.status, text ? ` ${text}` : ''));
  }

  const text = await response.text();
  logWebDavDebug('PROPFIND success', { url, status: response.status, body: truncateLogText(text) });
  return text;
}

export async function fetchWebDavJson<T>(
  settings: MobileSyncSettings,
  relativePath: string,
  e2eKind?: E2eKind,
): Promise<T | null> {
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  logWebDavDebug('GET request', { url, relativePath });
  // These files change on the server. Without no-cache the phone's own HTTP
  // cache may answer with an old copy when the service sends no caching rules.
  const response = await fetchWithTimeout(url, {
    headers: buildWebDavAuthHeaders(settings, { 'Cache-Control': 'no-cache' }),
  });

  if (response.status === 404 || response.status === 409) {
    logWebDavDebug('GET missing', { url, status: response.status });
    return null;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    logWebDavDebug('GET failed', { url, status: response.status, body: truncateLogText(text) });
    throw new Error(t("WebDAV 读取失败：{0}{1}", response.status, text ? ` ${text}` : ''));
  }

  let text: string;
  if (e2eKind) {
    const opened = openDownloaded(settings, e2eKind, new Uint8Array(await response.arrayBuffer()));
    if (!opened) {
      logWebDavDebug('GET skipped (end-to-end mismatch)', { url });
      return null;
    }
    text = new TextDecoder().decode(opened);
  } else {
    text = await response.text();
  }
  logWebDavDebug('GET success', { url, status: response.status, body: truncateLogText(text) });
  return JSON.parse(text) as T;
}

export async function putWebDavJson(
  settings: MobileSyncSettings,
  relativePath: string,
  payload: unknown,
  e2eKind?: E2eKind,
) {
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  const serialized = JSON.stringify(payload);
  logWebDavDebug('PUT request', { url, relativePath, body: truncateLogText(serialized) });
  const response = await fetchWithTimeout(url, {
    method: 'PUT',
    headers: buildWebDavAuthHeaders(settings, { 'Content-Type': 'application/json' }),
    body: sealedBody(settings, e2eKind, serialized),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    logWebDavDebug('PUT failed', { url, status: response.status, body: truncateLogText(text) });
    throw new Error(t("WebDAV 写入失败：{0}{1}", response.status, text ? ` ${text}` : ''));
  }

  logWebDavDebug('PUT success', { url, status: response.status });
}

export async function deleteWebDavFile(settings: MobileSyncSettings, relativePath: string) {
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  const response = await fetchWithTimeout(url, {
    method: 'DELETE',
    headers: buildWebDavAuthHeaders(settings),
  });
  if (!response.ok && response.status !== 404) {
    logWebDavDebug('DELETE failed', { url, status: response.status });
  }
}

export function getBlobPath(baseBlobs: string, kind: string, hash: string) {
  const prefix = hash.length >= 2 ? hash.slice(0, 2) : 'xx';
  return `${baseBlobs}/${prefix}/${kind}_${hash}.blob`;
}

export async function fetchWebDavBlob(
  settings: MobileSyncSettings,
  blobsPath: string,
  kind: string,
  hash: string,
): Promise<Uint8Array> {
  const relativePath = getBlobPath(blobsPath, kind, hash);
  const url = joinWebDavUrl(settings.webdavUrl, relativePath);
  logWebDavDebug('BLOB request', { url, kind, hash });
  const response = await fetchWithTimeout(
    url,
    { headers: buildWebDavAuthHeaders(settings) },
    WEBDAV_BLOB_TIMEOUT_MS,
  );

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    logWebDavDebug('BLOB failed', { url, status: response.status, body: truncateLogText(text) });
    throw new Error(t("图片或文件读取失败：{0}{1}", response.status, text ? ` ${text}` : ''));
  }

  const buffer = openDownloaded(settings, 'blob', new Uint8Array(await response.arrayBuffer()));
  if (!buffer) {
    throw new Error(t("这条内容用的加密密钥和本机不同，读不出来"));
  }
  logWebDavDebug('BLOB success', { url, status: response.status, bytes: buffer.length });
  return buffer;
}

export function webDavOpsFilename(deviceId: string, seq: number) {
  return `${deviceId}__${String(Math.max(seq, 0)).padStart(20, '0')}.json`;
}

export function parseSnapshotIds(xml: string) {
  const ids = new Set<string>();
  const hrefMatches = xml.matchAll(/<[^>]*href[^>]*>(.*?)<\/[^>]*href>/gi);

  for (const match of hrefMatches) {
    let href = (match[1] ?? '').trim();
    try {
      href = decodeURIComponent(href);
    } catch {}
    const normalized = href.replace(/\/+$/g, '');
    const fileName = normalized.split('/').pop();
    if (!fileName?.endsWith('.json')) continue;
    const id = fileName.replace(/\.json$/i, '');
    if (!id || id === 'head') continue;
    ids.add(id);
  }

  return Array.from(ids);
}

export function parseWebDavOpRefs(xml: string) {
  const refs = new Map<string, WebDavOpRef>();
  const hrefMatches = xml.matchAll(/<[^>]*href[^>]*>(.*?)<\/[^>]*href>/gi);

  for (const match of hrefMatches) {
    let href = (match[1] ?? '').trim();
    try {
      href = decodeURIComponent(href);
    } catch {}
    const fileName = href.replace(/\/+$/g, '').split('/').pop();
    if (!fileName) continue;

    const parsed = fileName.match(/^(.+)__(\d+)\.json$/);
    if (!parsed) continue;

    const deviceId = parsed[1];
    const seq = Number(parsed[2]);
    if (!deviceId || Number.isNaN(seq)) continue;

    refs.set(`${deviceId}:${seq}`, { device_id: deviceId, seq });
  }

  return Array.from(refs.values()).sort(
    (left, right) => left.device_id.localeCompare(right.device_id) || left.seq - right.seq,
  );
}

/** Tests WebDAV URL reachability & authentication without modifying server state. */
export async function testWebDavConnection(
  settings: Pick<MobileSyncSettings, 'webdavUrl' | 'webdavUsername' | 'webdavPassword' | 'webdavBasePath'>,
): Promise<void> {
  const baseUrl = settings.webdavUrl.trim();
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new Error(t("服务器地址需以 http:// 或 https:// 开头"));
  }
  const response = await fetchWithTimeout(
    joinWebDavUrl(baseUrl, ''),
    {
      method: 'PROPFIND',
      headers: buildWebDavAuthHeaders(settings, {
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      }),
      body: PROPFIND_BODY,
    },
    10_000,
  );
  if (response.status === 401 || response.status === 403) {
    throw new Error(t("认证失败（{0}），请检查用户名或密码", response.status));
  }
  if (!response.ok && response.status !== 207) {
    throw new Error(t("服务器返回 {0}，请检查 WebDAV 地址", response.status));
  }
}

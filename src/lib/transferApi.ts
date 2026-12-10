// Requests to the desktop's LAN transfer server. With a key from the pairing
// QR code everything goes through the sealed routes
// (docs/LAN-TRANSFER-ENCRYPTION.md); desktops without encryption get the old
// plaintext requests.
import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { decodeBase64Bytes, encodeBase64Bytes } from './base64';
import { TRANSFER_MEDIA_DIR } from './blobCache';
import { buildUploadPayload, openDownloadStream, openLan, sealedDownloadPath, sealLan } from './lanSeal';
import { buildTransferHeaders, buildTransferUrl, type TransferConnection } from './transferConnection';
import { sanitizeTransferFileName, transferFileName } from './transferFileName';

export { sanitizeTransferFileName, transferFileName };

const encodeJson = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decodeJson = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
const OCTET = { 'Content-Type': 'application/octet-stream' };
const JSON_TYPE = { 'Content-Type': 'application/json' };
const UPLOAD_CHUNK_TIMEOUT_MS = 30_000;

/** A request the computer answered with an error status (401/403: pairing expired). */
export class TransferHttpError extends Error {
  readonly status: number;

  constructor(status: number, message?: string) {
    super(message || `Transfer request failed with status ${status}`);
    this.status = status;
  }
}

export function encodeSocketMessage(connection: TransferConnection, message: unknown): string | ArrayBuffer {
  if (!connection.lanKey) return JSON.stringify(message);
  const boxed = sealLan(connection.lanKey, 'ws', encodeJson(message));
  return boxed.buffer.slice(boxed.byteOffset, boxed.byteOffset + boxed.byteLength) as ArrayBuffer;
}

export function decodeSocketMessage(connection: TransferConnection, data: unknown) {
  if (!connection.lanKey) return JSON.parse(String(data));
  const plain = data instanceof ArrayBuffer ? openLan(connection.lanKey, 'ws', new Uint8Array(data)) : null;
  if (!plain) throw new Error('Unreadable sealed message');
  return decodeJson(plain);
}

export async function fetchTransferMessages(connection: TransferConnection, lastId = 0, signal?: AbortSignal) {
  const path = connection.lanKey ? '/s/poll' : '/poll';
  const res = await fetch(buildTransferUrl(connection, `${path}?last_id=${lastId}`), {
    headers: buildTransferHeaders(connection),
    signal,
  });
  if (!res.ok) throw new TransferHttpError(res.status, `History request failed with status ${res.status}`);
  if (!connection.lanKey) return res.json();
  const plain = openLan(connection.lanKey, 'poll', new Uint8Array(await res.arrayBuffer()));
  if (!plain) throw new Error('Unreadable history');
  return decodeJson(plain);
}

/**
 * Whether a saved computer still accepts this phone. Desktop sessions end
 * when TieZ restarts or the transfer service idles out, so this is checked
 * before opening the transfer view, and gives up after `timeoutMs`.
 */
export async function probeTransferConnection(connection: TransferConnection, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetchTransferMessages(connection, Number.MAX_SAFE_INTEGER, controller.signal);
    return { ok: true as const, expired: false };
  } catch (error) {
    const expired = error instanceof TransferHttpError && (error.status === 401 || error.status === 403);
    return { ok: false as const, expired };
  } finally {
    clearTimeout(timer);
  }
}

export function sendTransferText(
  connection: TransferConnection,
  payload: { content: string; sender_id: string; sender_name: string },
  signal?: AbortSignal,
) {
  if (!connection.lanKey) {
    return fetch(buildTransferUrl(connection, '/send_text'), {
      method: 'POST',
      headers: buildTransferHeaders(connection, JSON_TYPE),
      body: JSON.stringify(payload),
      signal,
    });
  }
  return fetch(buildTransferUrl(connection, '/s/send-text'), {
    method: 'POST',
    headers: buildTransferHeaders(connection, OCTET),
    body: sealLan(connection.lanKey, 'text', encodeJson(payload)),
    signal,
  });
}

/**
 * Uploads a raw byte chunk directly (no Base64 round-trip on sealed routes).
 * Uses AbortController timeout so a dropped Wi-Fi link fails cleanly.
 */
export async function uploadTransferChunkBytes(
  connection: TransferConnection,
  metadata: unknown,
  chunk: Uint8Array,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_CHUNK_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    if (!connection.lanKey) {
      return await fetch(buildTransferUrl(connection, '/upload-chunk-base64'), {
        method: 'POST',
        headers: buildTransferHeaders(connection, JSON_TYPE),
        body: JSON.stringify({ metadata, data_base64: encodeBase64Bytes(chunk) }),
        signal: controller.signal,
      });
    }
    return await fetch(buildTransferUrl(connection, '/s/upload-chunk'), {
      method: 'POST',
      headers: buildTransferHeaders(connection, OCTET),
      body: sealLan(connection.lanKey, 'upload', buildUploadPayload(metadata, chunk)),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Legacy base64 entry point preserved for compatibility. */
export function uploadTransferChunk(connection: TransferConnection, metadata: unknown, chunkBase64: string) {
  const chunk = chunkBase64 ? decodeBase64Bytes(chunkBase64) : new Uint8Array(0);
  if (!chunk) throw new Error('Unreadable chunk');
  return uploadTransferChunkBytes(connection, metadata, chunk);
}

/** Saves a message's file to `targetUri` and returns it. */
export async function downloadTransferFile(connection: TransferConnection, url: string, targetUri: string) {
  const parentDir = targetUri.slice(0, targetUri.lastIndexOf('/') + 1);
  if (parentDir) {
    await LegacyFileSystem.makeDirectoryAsync(parentDir, { intermediates: true }).catch(() => {});
  }

  if (!connection.lanKey) {
    const result = await LegacyFileSystem.downloadAsync(
      buildTransferUrl(connection, url),
      targetUri,
      { headers: buildTransferHeaders(connection) },
    );
    if (result.status !== 200) throw new TransferHttpError(result.status, `Download failed with status ${result.status}`);
    return result.uri;
  }

  // The sealed stream goes to disk natively, then opens a frame at a time,
  // so memory holds one frame whatever the file's size. Both scratch files
  // get plain ASCII names; only the final move sees the real file name.
  const scratch = `${LegacyFileSystem.cacheDirectory ?? ''}tiez-lan-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const sealedUri = `${scratch}.sealed`;
  const plainUri = `${scratch}.part`;
  try {
    const result = await LegacyFileSystem.downloadAsync(
      buildTransferUrl(connection, sealedDownloadPath(url)),
      sealedUri,
      { headers: buildTransferHeaders(connection) },
    );
    if (result.status !== 200) throw new TransferHttpError(result.status, `Download failed with status ${result.status}`);
    const sealed = new File(sealedUri);
    const plain = new File(plainUri);
    plain.create({ overwrite: true });
    const input = sealed.open();
    const output = plain.open();
    let opened = false;
    try {
      opened = await openDownloadStream(
        connection.lanKey,
        sealed.size,
        (length) => input.readBytes(length),
        (bytes) => output.writeBytes(bytes),
      );
    } finally {
      input.close();
      output.close();
    }
    if (!opened) throw new Error('Unreadable download');
    await LegacyFileSystem.deleteAsync(targetUri, { idempotent: true });
    await LegacyFileSystem.moveAsync({ from: plainUri, to: targetUri });
    return targetUri;
  } finally {
    await LegacyFileSystem.deleteAsync(sealedUri, { idempotent: true });
    await LegacyFileSystem.deleteAsync(plainUri, { idempotent: true });
  }
}

const MAX_MEDIA_CACHE_ENTRIES = 80;
const mediaCache = new Map<string, Promise<string>>();

export function clearTransferMediaCache() {
  mediaCache.clear();
}

/**
 * Where <Image>/<VideoView> can load a message's picture or video: the URL
 * itself without encryption (and without auth token), or a decrypted local
 * cache file when encrypted/authenticated. Checks disk first across restarts.
 */
export function resolveTransferMedia(connection: TransferConnection, url: string): Promise<string> {
  if (!connection.lanKey && !connection.accessToken) {
    return Promise.resolve(buildTransferUrl(connection, url));
  }
  const cacheKey = `${connection.baseUrl}|${connection.lanKey ? 's' : 'p'}|${url}`;
  const existing = mediaCache.get(cacheKey);
  if (existing) return existing;

  const token = url.split('?')[0].split('/').pop() || `${Date.now()}`;
  const safeName = sanitizeTransferFileName(transferFileName(url));
  const ext = /\.[a-z0-9]{1,8}$/i.exec(safeName)?.[0] ?? '';
  const target = `${TRANSFER_MEDIA_DIR}${token.replace(/[^\w-]/g, '')}${ext}`;

  const task = (async () => {
    const info = await LegacyFileSystem.getInfoAsync(target).catch(() => null);
    if (info?.exists && !info.isDirectory && (info.size ?? 0) > 0) {
      return target;
    }
    return downloadTransferFile(connection, url, target);
  })().catch((error) => {
    mediaCache.delete(cacheKey);
    throw error;
  });

  if (mediaCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
    const oldestKey = mediaCache.keys().next().value;
    if (oldestKey) mediaCache.delete(oldestKey);
  }
  mediaCache.set(cacheKey, task);
  return task;
}

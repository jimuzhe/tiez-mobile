// Content-addressed disk cache for WebDAV blobs (images & long texts) and
// unified disk cache sizing/cleanup across WebDAV + LAN transfer scratch dirs.
import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { decodeBase64Bytes, encodeBase64Bytes } from './base64';

const ROOT_CACHE_DIR = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory ?? '';
const WEBDAV_BLOB_ROOT = `${ROOT_CACHE_DIR}tiez-webdav-blobs/`;
export const TRANSFER_MEDIA_DIR = `${ROOT_CACHE_DIR}tiez-lan-media/`;
export const TRANSFER_DOWNLOAD_DIR = `${ROOT_CACHE_DIR}tiez-transfer-downloads/`;
export const VIDEO_THUMB_DIR = `${ROOT_CACHE_DIR}tiez-video-thumbs/`;

const IMAGE_EXTENSIONS = ['png', 'jpg', 'webp', 'gif', 'bmp'] as const;
const utf8Decoder = new TextDecoder();

function sanitizeSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'default';
}

function spaceDir(spaceKey: string): string {
  return `${WEBDAV_BLOB_ROOT}${sanitizeSegment(spaceKey)}/`;
}

export function guessImageMeta(bytes: Uint8Array): { mime: string; ext: (typeof IMAGE_EXTENSIONS)[number] } {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (bytes.length >= 6) {
    const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
    if (header === 'GIF87a' || header === 'GIF89a') return { mime: 'image/gif', ext: 'gif' };
  }
  if (bytes.length >= 12) {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (riff === 'RIFF' && webp === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { mime: 'image/bmp', ext: 'bmp' };
  }
  return { mime: 'image/png', ext: 'png' };
}

function extFromMime(mime: string): (typeof IMAGE_EXTENSIONS)[number] {
  const lower = mime.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('bmp')) return 'bmp';
  return 'png';
}

function mimeFromUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function decodeImageBlobPayload(bytes: Uint8Array): { raw: Uint8Array; ext: (typeof IMAGE_EXTENSIONS)[number] } {
  // Desktop image blobs may contain raw image bytes or a UTF-8 "data:image/...;base64,..." string.
  if (bytes.length > 11 && bytes[0] === 0x64 && bytes[1] === 0x61 && bytes[2] === 0x74 && bytes[3] === 0x61 && bytes[4] === 0x3a) {
    const text = utf8Decoder.decode(bytes).trim();
    const matched = text.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (matched) {
      const decoded = decodeBase64Bytes(matched[2]);
      if (decoded && decoded.length > 0) {
        return { raw: decoded, ext: extFromMime(matched[1]) };
      }
    }
  }
  const { ext } = guessImageMeta(bytes);
  return { raw: bytes, ext };
}

async function ensureDir(dirUri: string) {
  await LegacyFileSystem.makeDirectoryAsync(dirUri, { intermediates: true }).catch(() => {});
}

export async function getCachedImageBlobUri(spaceKey: string, hash: string): Promise<string | null> {
  if (!ROOT_CACHE_DIR || !hash) return null;
  const safeHash = sanitizeSegment(hash);
  const dir = spaceDir(spaceKey);
  for (const ext of IMAGE_EXTENSIONS) {
    const uri = `${dir}image_${safeHash}.${ext}`;
    const info = await LegacyFileSystem.getInfoAsync(uri).catch(() => null);
    if (info?.exists && !info.isDirectory) return uri;
  }
  return null;
}

export async function writeCachedImageBlob(
  spaceKey: string,
  hash: string,
  bytes: Uint8Array,
): Promise<{ uri: string; rawBytes: Uint8Array }> {
  const { raw, ext } = decodeImageBlobPayload(bytes);
  if (!ROOT_CACHE_DIR) {
    const mime = guessImageMeta(raw).mime;
    return { uri: `data:${mime};base64,${encodeBase64Bytes(raw)}`, rawBytes: raw };
  }
  const dir = spaceDir(spaceKey);
  await ensureDir(dir);
  const target = `${dir}image_${sanitizeSegment(hash)}.${ext}`;
  const file = new File(target);
  file.create({ overwrite: true });
  file.write(raw);
  return { uri: target, rawBytes: raw };
}

export async function readCachedTextBlob(spaceKey: string, hash: string): Promise<string | null> {
  if (!ROOT_CACHE_DIR || !hash) return null;
  const target = `${spaceDir(spaceKey)}content_${sanitizeSegment(hash)}.txt`;
  const info = await LegacyFileSystem.getInfoAsync(target).catch(() => null);
  if (!info?.exists || info.isDirectory) return null;
  return LegacyFileSystem.readAsStringAsync(target).catch(() => null);
}

export async function writeCachedTextBlob(spaceKey: string, hash: string, text: string): Promise<void> {
  if (!ROOT_CACHE_DIR || !hash) return;
  const dir = spaceDir(spaceKey);
  await ensureDir(dir);
  const target = `${dir}content_${sanitizeSegment(hash)}.txt`;
  await LegacyFileSystem.writeAsStringAsync(target, text);
}

export async function readImageFileAsDataUrl(fileUri: string, maxBytes?: number): Promise<string | null> {
  if (!fileUri.startsWith('file://')) return null;
  try {
    const info = await LegacyFileSystem.getInfoAsync(fileUri);
    if (!info.exists || info.isDirectory) return null;
    if (maxBytes && typeof info.size === 'number' && info.size > maxBytes) return null;
    const base64 = await LegacyFileSystem.readAsStringAsync(fileUri, {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });
    return `data:${mimeFromUri(fileUri)};base64,${base64}`;
  } catch {
    return null;
  }
}

async function computeDirectoryBytes(dirUri: string): Promise<number> {
  try {
    const info = await LegacyFileSystem.getInfoAsync(dirUri);
    if (!info.exists) return 0;
    if (!info.isDirectory) return typeof info.size === 'number' ? info.size : 0;
    const entries = await LegacyFileSystem.readDirectoryAsync(dirUri);
    let total = 0;
    for (const name of entries) {
      const child = dirUri.endsWith('/') ? `${dirUri}${name}` : `${dirUri}/${name}`;
      const childInfo = await LegacyFileSystem.getInfoAsync(child).catch(() => null);
      if (!childInfo?.exists) continue;
      if (childInfo.isDirectory) {
        total += await computeDirectoryBytes(child);
      } else if (typeof childInfo.size === 'number') {
        total += childInfo.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

const MANAGED_CACHE_DIRS = [
  WEBDAV_BLOB_ROOT,
  TRANSFER_MEDIA_DIR,
  TRANSFER_DOWNLOAD_DIR,
  VIDEO_THUMB_DIR,
] as const;

export async function getManagedDiskCacheBytes(): Promise<number> {
  if (!ROOT_CACHE_DIR) return 0;
  const sizes = await Promise.all(MANAGED_CACHE_DIRS.map((dir) => computeDirectoryBytes(dir)));
  let total = sizes.reduce((sum, n) => sum + n, 0);

  // Also count legacy top-level scratch files (tiez-lan-*, tiez-sync-image-*)
  try {
    const topFiles = await LegacyFileSystem.readDirectoryAsync(ROOT_CACHE_DIR);
    for (const name of topFiles) {
      if (!name.startsWith('tiez-lan-') && !name.startsWith('tiez-sync-image-')) continue;
      const info = await LegacyFileSystem.getInfoAsync(`${ROOT_CACHE_DIR}${name}`).catch(() => null);
      if (info?.exists && !info.isDirectory && typeof info.size === 'number') {
        total += info.size;
      }
    }
  } catch {}
  return total;
}

export async function clearManagedDiskCaches(): Promise<void> {
  if (!ROOT_CACHE_DIR) return;
  await Promise.all(
    MANAGED_CACHE_DIRS.map((dir) => LegacyFileSystem.deleteAsync(dir, { idempotent: true }).catch(() => {}))
  );
  try {
    const topFiles = await LegacyFileSystem.readDirectoryAsync(ROOT_CACHE_DIR);
    await Promise.all(
      topFiles
        .filter((name) => name.startsWith('tiez-lan-') || name.startsWith('tiez-sync-image-'))
        .map((name) => LegacyFileSystem.deleteAsync(`${ROOT_CACHE_DIR}${name}`, { idempotent: true }).catch(() => {}))
    );
  } catch {}
}

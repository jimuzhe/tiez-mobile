import { t } from '../i18n/core.ts';
// View-model helpers for the records list on the home screen.
import type { LocalClipboardEntry, SyncedEntry } from './sync';
import { isPhoneSourceApp, phoneNameOf, sanitizeDeviceName } from './deviceNameCore.ts';

export type RecordKind = 'text' | 'image' | 'link' | 'code' | 'rich';
export type RecordFilter = 'all' | RecordKind;

export const RECORD_FILTERS: Array<{ key: RecordFilter; label: string }> = [
  { key: 'all', get label() { return t("全部"); } },
  { key: 'text', get label() { return t("文字"); } },
  { key: 'image', get label() { return t("图片"); } },
  { key: 'link', get label() { return t("链接"); } },
  { key: 'code', get label() { return t("代码"); } },
  { key: 'rich', get label() { return t("带格式"); } },
];

export type HomeRecord = SyncedEntry & {
  kind: RecordKind;
  /** Kept only on this phone (not read back from WebDAV). */
  isLocal: boolean;
  /** For records uploaded from this phone: whether the last upload went through. */
  upload?: 'sent' | 'failed';
};

const LINK_PATTERN = /^(https?:\/\/|www\.)\S+$/i;

export function isImagePreviewText(preview: string) {
  const normalized = preview.trim().toLowerCase();
  return normalized === '[image content]' || normalized === 'image content' || normalized === '图片';
}

export function isImageUri(content: string) {
  const normalized = content.trim().toLowerCase();
  return normalized.startsWith('data:image/')
    || normalized.startsWith('file://')
    || normalized.startsWith('content://')
    || normalized.startsWith('http://')
    || normalized.startsWith('https://');
}

export function imageFileExtensionFromUri(content: string) {
  const normalized = content.trim().toLowerCase();
  if (normalized.startsWith('data:image/png')) return 'png';
  if (normalized.startsWith('data:image/webp')) return 'webp';
  if (normalized.startsWith('data:image/gif')) return 'gif';
  if (normalized.startsWith('data:image/bmp')) return 'bmp';
  if (normalized.startsWith('data:image/jpeg') || normalized.startsWith('data:image/jpg')) return 'jpg';

  const clean = normalized.split('?')[0]?.split('#')[0] ?? normalized;
  const matched = clean.match(/\.([a-z0-9]{2,5})$/);
  return matched?.[1] || 'jpg';
}

export function recordKindOf(entry: SyncedEntry): RecordKind {
  if (entry.content_type === 'image' || isImagePreviewText(entry.preview)) return 'image';
  if (entry.is_rich_text) return 'rich';
  if (entry.content_type === 'code') return 'code';
  if (entry.content_type === 'url' || LINK_PATTERN.test(entry.content.trim())) return 'link';
  return 'text';
}

/** Content that can go straight back onto the clipboard as text. */
export function isCopyableAsText(record: HomeRecord) {
  if (record.kind === 'image') return false;
  if (record.kind === 'rich') return record.content.trim().length > 0;
  return true;
}

export function displayText(record: HomeRecord) {
  if (record.kind === 'image') return record.preview && !isImagePreviewText(record.preview) ? record.preview : t("图片");
  const text = record.preview?.trim() ? record.preview : record.content;
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (!collapsed && record.kind === 'rich') return t("带格式内容");
  return collapsed;
}

let thisPhoneName = '';

/** Kept current by lib/sync.ts whenever the settings load or save. */
export function setThisPhoneName(name: string) {
  thisPhoneName = sanitizeDeviceName(name);
}

/**
 * Names the desktop and the phones report as the record's origin. A named
 * phone (`mobile:<name>`) shows its name; this phone, named or not, is "本机".
 */
export function sourceLabel(sourceApp: string | undefined) {
  const value = (sourceApp ?? '').trim();
  if (!value) return t("本机");
  if (isPhoneSourceApp(value)) {
    const name = phoneNameOf(value);
    return !name || name === thisPhoneName ? t("本机") : name;
  }
  return value;
}

export function toHomeRecord(entry: SyncedEntry): HomeRecord {
  return { ...entry, kind: recordKindOf(entry), isLocal: false };
}

export function localEntryToHomeRecord(entry: LocalClipboardEntry): HomeRecord {
  const content = entry.content;
  const synced: SyncedEntry = {
    id: `local:${entry.id}`,
    content_type: 'text',
    content,
    source_app: 'mobile',
    timestamp: entry.createdAt,
    preview: content.slice(0, 160),
    tags: [],
  };
  return { ...synced, kind: recordKindOf(synced), isLocal: true, upload: entry.status ?? 'sent' };
}

/**
 * One list from WebDAV records plus what this phone uploaded itself. A local
 * upload that already came back from WebDAV is shown once, as the WebDAV copy.
 */
export function mergeRecords(remote: SyncedEntry[], local: LocalClipboardEntry[]): HomeRecord[] {
  const remoteRecords = remote.map(toHomeRecord);
  const known = new Set(remoteRecords.filter((r) => r.kind !== 'image').map((r) => r.content.trim()));
  const localRecords = local
    .filter((entry) => entry.content.trim() && !known.has(entry.content.trim()))
    .map(localEntryToHomeRecord);
  return [...remoteRecords, ...localRecords].sort((a, b) => b.timestamp - a.timestamp);
}

/** " · 已上传" / " · 上传失败" for records uploaded from this phone. */
export function uploadLabel(record: HomeRecord) {
  if (!record.isLocal) return '';
  return record.upload === 'failed' ? t(" · 上传失败") : t(" · 已上传");
}

export function matchesQuery(record: HomeRecord, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (record.kind !== 'image' && record.content.toLowerCase().includes(q)) return true;
  if (record.preview?.toLowerCase().includes(q)) return true;
  if (sourceLabel(record.source_app).toLowerCase().includes(q)) return true;
  return record.tags.some((tag) => tag.toLowerCase().includes(q));
}

export function filterRecords(
  records: HomeRecord[],
  { filter, query, tag }: { filter: RecordFilter; query: string; tag: string | null }
) {
  return records.filter((record) => {
    if (filter !== 'all' && record.kind !== filter) return false;
    if (tag && !record.tags.some((t) => t.trim() === tag)) return false;
    return matchesQuery(record, query);
  });
}

/** Pinned first, ordered like the desktop list (pin order, then newest). */
export function splitPinned(records: HomeRecord[]) {
  const pinned = records
    .filter((r) => r.is_pinned)
    .sort((a, b) => (b.pinned_order ?? 0) - (a.pinned_order ?? 0) || b.timestamp - a.timestamp);
  const recent = records.filter((r) => !r.is_pinned);
  return { pinned, recent };
}

export function uniqueTags(tags: string[]) {
  return Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
}

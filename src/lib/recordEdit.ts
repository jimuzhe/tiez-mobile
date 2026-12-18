// What a delete or (un)pin of a WebDAV record sends, and what this phone keeps.

export type RecordEdit = 'delete' | 'pin' | 'unpin';

/** The fields of a synced item an edit reads or writes (see CloudSyncItem in sync.ts). */
export type EditableItem = {
  content_type: string;
  content: string;
  /** Must already be the cross-device hash the desktop matches on. */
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
  tags_updated_at?: number;
};

/**
 * `wire` goes to WebDAV, `local` into this phone's cache.
 *
 * A delete is the tombstone the desktop itself writes. For a record the desktop
 * already has, it keeps its own content but takes the preview, source and (by
 * edit time) tags from what arrives, so a pin sends the desktop's own values
 * and leaves out what only this phone filled in. Pinning moves the record to
 * the top, as it does on the desktop.
 */
export function buildRecordEdit<T extends EditableItem>(
  target: T,
  pinnedOrders: number[],
  edit: RecordEdit,
  now: number,
): { wire: T; local: T } {
  if (edit === 'delete') {
    const tombstone: T = {
      ...target,
      content: '',
      deleted_at: now,
      timestamp: now,
      html_content: null,
      content_blob_hash: null,
      html_blob_hash: null,
      preview: '',
      is_pinned: false,
      tags: [],
      use_count: 0,
      pinned_order: 0,
    };
    delete tombstone.tags_updated_at;
    return { wire: tombstone, local: tombstone };
  }

  const pinned = edit === 'pin';
  const local: T = {
    ...target,
    timestamp: now,
    is_pinned: pinned,
    pinned_order: pinned ? Math.max(0, ...pinnedOrders) + 1 : 0,
  };
  const wire: T = {
    ...local,
    // Blob-backed content travels as the blob hash, like the desktop sends it.
    content: target.content_blob_hash ? '' : target.content,
    html_content: null,
    // An image preview here may be a placeholder this phone filled in.
    preview: target.content_type === 'image' ? '' : target.preview,
    // Never newer than a tag edit made on the desktop after this copy was pulled.
    tags_updated_at: Math.max(target.tags_updated_at ?? 0, 1),
  };
  return { wire, local };
}

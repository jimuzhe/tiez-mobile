import assert from 'node:assert/strict';
import { decodeBase64Bytes, encodeBase64Bytes, encodeBase64Utf8 } from '../src/lib/base64.ts';
import { sanitizeTransferFileName, transferFileName } from '../src/lib/transferFileName.ts';
import {
  consumeInitialDeepLinkUrl,
  emitDeepLinkAction,
  onDeepLinkAction,
  parseDeepLinkAction,
} from '../src/lib/deepLinkActions.ts';
import { displayText, filterRecords, isCopyableAsText, isImageUri, mergeRecords, splitPinned, toHomeRecord, uploadLabel } from '../src/lib/records.ts';
import { shouldShowKeyboardOnboarding } from '../src/lib/onboardingCore.ts';
import { buildRecordEdit } from '../src/lib/recordEdit.ts';

// 1. Base64 UTF-8 (Chinese / accented credentials & URL-safe decoding)
const utf8Cred = '用户:密码@é🚀';
const encodedCred = encodeBase64Utf8(utf8Cred);
assert.equal(encodedCred, Buffer.from(utf8Cred, 'utf8').toString('base64'));
const decodedCred = decodeBase64Bytes(encodedCred);
assert.ok(decodedCred);
assert.equal(new TextDecoder().decode(decodedCred), utf8Cred);
assert.equal(decodeBase64Bytes('not*valid!base64'), null);
assert.equal(decodeBase64Bytes('a'), null);
const sampleBytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
assert.deepEqual(decodeBase64Bytes(encodeBase64Bytes(sampleBytes)), sampleBytes);

// 2. Transfer filename parsing & path-traversal protection
assert.equal(transferFileName('/download/tok123?name=report%202026.pdf&extra=1'), 'report 2026.pdf');
assert.equal(transferFileName('/download/tok123?name=%E4%B8%AD%E6%96%87.png'), '中文.png');
assert.equal(sanitizeTransferFileName('../../etc/passwd'), 'passwd');
assert.equal(sanitizeTransferFileName('..\\..\\windows\\system32\\cmd.exe'), 'cmd.exe');
assert.equal(sanitizeTransferFileName('...hidden'), 'hidden');
assert.equal(sanitizeTransferFileName('///'), 'downloaded_file');
assert.equal(sanitizeTransferFileName('a:b<c>d|e?f*g.txt'), 'a_b_c_d_e_f_g.txt');

// 3. Deep link action parsing & single-consume initialURL
assert.equal(parseDeepLinkAction('tiez://sync-now'), 'sync');
assert.equal(parseDeepLinkAction('tiez://scanner'), null);
assert.equal(consumeInitialDeepLinkUrl('tiez://sync-now'), 'sync');
assert.equal(consumeInitialDeepLinkUrl('tiez://sync-now'), null);

const received: string[] = [];
emitDeepLinkAction('sync');
const unsub = onDeepLinkAction((action) => received.push(action));
assert.deepEqual(received, ['sync']);
emitDeepLinkAction('sync');
assert.deepEqual(received, ['sync', 'sync']);
unsub();

// 4. Records helpers (file:// image URIs, deduplication, filtering, pinning)
assert.equal(isImageUri('file:///var/mobile/cache/image_abc.png'), true);
assert.equal(isImageUri('data:image/png;base64,AAAA'), true);
assert.equal(isImageUri('[image content]'), false);

const merged = mergeRecords(
  [
    {
      id: 'r1',
      content_type: 'text',
      content: 'hello world',
      source_app: 'Mac',
      timestamp: 200,
      preview: 'hello world',
      is_pinned: true,
      pinned_order: 2,
      tags: ['work'],
    },
    {
      id: 'r2',
      content_type: 'image',
      content: 'file:///cache/img.png',
      source_app: 'Mac',
      timestamp: 300,
      preview: '图片',
      is_pinned: false,
      tags: [],
    },
  ],
  [
    { id: 'l1', content: 'hello world', createdAt: 100 }, // deduped against remote
    { id: 'l2', content: 'https://tiezapp.com', createdAt: 250 },
  ],
);
assert.equal(merged.length, 3);
const { pinned, recent } = splitPinned(merged);
assert.equal(pinned.length, 1);
assert.equal(pinned[0].id, 'r1');
assert.equal(recent.length, 2);
assert.equal(filterRecords(merged, { filter: 'link', query: '', tag: null }).length, 1);
assert.equal(filterRecords(merged, { filter: 'all', query: '', tag: 'work' }).length, 1);

// Upload state: old entries without status count as sent; WebDAV copies win over failed ones.
const withStatus = mergeRecords(
  [{ id: 'r3', content_type: 'text', content: 'already synced', source_app: 'mobile', timestamp: 10, preview: 'already synced', tags: [] }],
  [
    { id: 'l3', content: 'legacy', createdAt: 30 },
    { id: 'l4', content: 'offline', createdAt: 20, status: 'failed' },
    { id: 'l5', content: 'already synced', createdAt: 15, status: 'failed' },
  ],
);
assert.deepEqual(withStatus.map((r) => [r.content, r.upload ?? null]), [
  ['legacy', 'sent'],
  ['offline', 'failed'],
  ['already synced', null],
]);
assert.equal(uploadLabel(withStatus[2]), '');

// Editing WebDAV records: what goes to the desktop vs. what this phone keeps.
const desktopImage = {
  content_type: 'image', content: 'file:///cache/blob.png', content_hash: 42, deleted_at: 0,
  content_blob_hash: 'abc', html_content: null, html_blob_hash: null, source_app: 'Chrome',
  timestamp: 100, preview: '图片', is_pinned: false, tags: ['work'], use_count: 3, pinned_order: 0,
};
const pin = buildRecordEdit(desktopImage, [2, 7], 'pin', 5000);
assert.equal(pin.wire.content, '', 'blob content travels as its hash');
assert.equal(pin.wire.content_blob_hash, 'abc');
assert.equal(pin.wire.preview, '', 'placeholder image preview is not sent');
assert.equal(pin.wire.tags_updated_at, 1, 'tags never beat a newer desktop tag edit');
assert.deepEqual(pin.wire.tags, ['work']);
assert.equal(pin.wire.source_app, 'Chrome');
assert.equal(pin.wire.content_hash, 42);
assert.equal(pin.wire.is_pinned, true);
assert.equal(pin.wire.pinned_order, 8);
assert.equal(pin.wire.timestamp, 5000);
assert.equal(pin.local.content, 'file:///cache/blob.png', 'cache keeps the thumbnail');
assert.equal(pin.local.preview, '图片');

const desktopText = { ...desktopImage, content_type: 'text', content: 'hello', content_blob_hash: null, preview: 'hello', is_pinned: true, pinned_order: 3, tags_updated_at: 900 };
const unpin = buildRecordEdit(desktopText, [3], 'unpin', 6000);
assert.equal(unpin.wire.content, 'hello');
assert.equal(unpin.wire.preview, 'hello');
assert.equal(unpin.wire.is_pinned, false);
assert.equal(unpin.wire.pinned_order, 0);
assert.equal(unpin.wire.tags_updated_at, 900);

const del = buildRecordEdit(desktopText, [], 'delete', 7000);
assert.equal(del.wire, del.local);
assert.equal(del.wire.deleted_at, 7000);
assert.equal(del.wire.content, '');
assert.equal(del.wire.content_hash, 42, 'tombstone matches by hash');
assert.deepEqual(del.wire.tags, []);
assert.equal(del.wire.is_pinned, false);
assert.equal('tags_updated_at' in del.wire, false);
assert.notEqual(uploadLabel(withStatus[0]), uploadLabel(withStatus[1]));

const emptyRich = toHomeRecord({
  id: 'r-rich-empty',
  content_type: 'text',
  is_rich_text: true,
  content: '   ',
  source_app: 'Mac',
  timestamp: 400,
  preview: '',
  tags: [],
});
assert.equal(emptyRich.kind, 'rich');
assert.equal(displayText(emptyRich), '带格式内容');
assert.equal(isCopyableAsText(emptyRich), false);

const filledRich = toHomeRecord({
  id: 'r-rich-text',
  content_type: 'text',
  is_rich_text: true,
  content: '标题\n正文',
  source_app: 'Mac',
  timestamp: 401,
  preview: '',
  tags: [],
});
assert.equal(displayText(filledRich), '标题 正文');
assert.equal(isCopyableAsText(filledRich), true);

// 5. First-launch keyboard onboarding gating
assert.equal(shouldShowKeyboardOnboarding({ available: true, seen: false, hasInitialDeepLink: false }), true);
assert.equal(shouldShowKeyboardOnboarding({ available: true, seen: true, hasInitialDeepLink: false }), false);
assert.equal(shouldShowKeyboardOnboarding({ available: false, seen: false, hasInitialDeepLink: false }), false);
assert.equal(shouldShowKeyboardOnboarding({ available: true, seen: false, hasInitialDeepLink: true }), false);

console.log('core utils ok');

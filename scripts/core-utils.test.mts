import assert from 'node:assert/strict';
import { decodeBase64Bytes, encodeBase64Bytes, encodeBase64Utf8 } from '../src/lib/base64.ts';
import { sanitizeTransferFileName, transferFileName } from '../src/lib/transferFileName.ts';
import {
  consumeInitialDeepLinkUrl,
  emitDeepLinkAction,
  onDeepLinkAction,
  parseDeepLinkAction,
} from '../src/lib/deepLinkActions.ts';
import { displayText, filterRecords, isCopyableAsText, isImageUri, mergeRecords, splitPinned, toHomeRecord } from '../src/lib/records.ts';
import { shouldShowKeyboardOnboarding } from '../src/lib/onboardingCore.ts';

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

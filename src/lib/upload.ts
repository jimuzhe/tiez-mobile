// Sending text from the phone, used by the "刚复制" bar and the upload sheet.
import { addClipboardSnapshotToHistory, pushClipboardBatchToPc, type PushStrategy } from './sync';

type Listener = () => void;
const listeners = new Set<Listener>();

/** Called after anything was uploaded, so lists can re-read local history. */
export function onUploaded(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Sends texts with the existing push (LAN when connected, then MQTT or
 * WebDAV) and remembers them as uploaded from this phone. Failed texts are
 * remembered too, so the list can show them and offer a retry.
 */
export async function uploadTexts(contents: string[], options: { strategy?: PushStrategy } = {}) {
  const now = Date.now();
  const entries = contents.map((content, i) => ({ id: `upload-${now}-${i}`, content, createdAt: now }));
  try {
    await pushClipboardBatchToPc(entries, options);
  } catch (error) {
    await remember(contents, 'failed').catch(() => {});
    throw error;
  }
  await remember(contents, 'sent');
}

async function remember(contents: string[], status: 'sent' | 'failed') {
  for (const content of contents) {
    await addClipboardSnapshotToHistory(content, status);
  }
  listeners.forEach((listener) => listener());
}

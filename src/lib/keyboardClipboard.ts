import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type KeyboardModule = {
  appGroupStatus?(): Promise<'ok' | 'missingConfig' | 'unavailable'>;
  getPasteboardState?(): Promise<{ changeCount: number; hasStrings: boolean }>;
  isHistoryEnabled(): Promise<boolean>;
  readClipboardHistory?(): Promise<string>;
  writeHistory(items: string[]): Promise<void>;
  writeClipboardHistory?(items: string): Promise<void>;
  disableHistory(): Promise<void>;
  isAutoRefreshEnabled(): Promise<boolean>;
  setAutoRefresh(settings: string | null): Promise<void>;
  isKeyboardAdded?(): Promise<boolean>;
  iosKeyboardAdded?(): Promise<boolean | null>;
  keyboardFullAccessSeenAt?(): Promise<number | null>;
  isKeyboardSelected?(): Promise<boolean>;
  openKeyboardSettings?(): Promise<void>;
  showInputMethodPicker?(): Promise<void>;
  isAutoSwitchBackEnabled?(): Promise<boolean>;
  setAutoSwitchBack?(enabled: boolean): Promise<void>;
};

type KeyboardWebDAVConnection = {
  url: string;
  basePath: string;
  username: string;
  password: string;
  e2eKey: string;
  deviceID: string;
};

const keyboard = Platform.OS === 'ios' || Platform.OS === 'android'
  ? requireOptionalNativeModule<KeyboardModule>('TieZKeyboard')
  : null;

export const keyboardClipboardAvailable = keyboard !== null;
export const MAX_KEYBOARD_TEXT_LENGTH = 16_384;
export const MAX_KEYBOARD_HISTORY_ITEMS = 30;
export const KEYBOARD_INLINE_MEDIA_BUDGET = 2 * 1024 * 1024;

export type KeyboardClipboardItem = {
  kind: 'text' | 'richText' | 'image';
  text: string;
  preview?: string;
  html?: string;
  image?: string;
  blobHash?: string;
  contentBlobHash?: string;
  timestamp?: number;
  isPinned?: boolean;
};

let lastRefresh = 0;
let lastPublished = 0;
let writes = Promise.resolve();

function enqueue(write: () => Promise<void>) {
  const pending = writes.then(write);
  writes = pending.catch(() => {});
  return pending;
}

export const KEYBOARD_APP_GROUP = 'group.com.jimuzhe.tiez.keyboard';

/** Whether the app and keyboard can share files (their App Group). */
export async function keyboardAppGroupStatus() {
  return await keyboard?.appGroupStatus?.().catch(() => 'ok' as const) ?? 'ok';
}

/**
 * Reads iOS UIPasteboard changeCount + hasStrings without triggering the
 * iOS 16+ system paste permission banner. Returns null on Android or older builds.
 */
export async function getIosPasteboardState(): Promise<{ changeCount: number; hasStrings: boolean } | null> {
  if (Platform.OS !== 'ios' || !keyboard?.getPasteboardState) return null;
  try {
    return await keyboard.getPasteboardState();
  } catch {
    return null;
  }
}

export async function isAndroidKeyboardAdded(): Promise<boolean> {
  if (Platform.OS !== 'android' || !keyboard?.isKeyboardAdded) return false;
  try {
    return await keyboard.isKeyboardAdded();
  } catch {
    return false;
  }
}

/**
 * iOS: whether TieZ's keyboard is in Settings → Keyboards. null when iOS doesn't
 * say (undocumented source, older app build); callers must not block on null.
 */
export async function isIosKeyboardAdded(): Promise<boolean | null> {
  if (Platform.OS !== 'ios' || !keyboard?.iosKeyboardAdded) return null;
  try {
    return await keyboard.iosKeyboardAdded();
  } catch {
    return null;
  }
}

/**
 * iOS: when the keyboard last opened with Full Access, in ms since 1970, or null.
 * Only "on" can be reported: without Full Access the keyboard can't write it.
 */
export async function getIosKeyboardFullAccessSeenAt(): Promise<number | null> {
  if (Platform.OS !== 'ios' || !keyboard?.keyboardFullAccessSeenAt) return null;
  try {
    const seconds = await keyboard.keyboardFullAccessSeenAt();
    return typeof seconds === 'number' && seconds > 0 ? Math.round(seconds * 1000) : null;
  } catch {
    return null;
  }
}

export async function isAndroidKeyboardSelected(): Promise<boolean> {
  if (Platform.OS !== 'android' || !keyboard?.isKeyboardSelected) return false;
  try {
    return await keyboard.isKeyboardSelected();
  } catch {
    return false;
  }
}

export async function openAndroidKeyboardSettings(): Promise<void> {
  if (Platform.OS !== 'android' || !keyboard?.openKeyboardSettings) return;
  await keyboard.openKeyboardSettings();
}

export async function showAndroidInputMethodPicker(): Promise<void> {
  if (Platform.OS !== 'android' || !keyboard?.showInputMethodPicker) return;
  await keyboard.showInputMethodPicker();
}

export async function isAndroidKeyboardAutoSwitchBackEnabled(): Promise<boolean> {
  if (Platform.OS !== 'android' || !keyboard?.isAutoSwitchBackEnabled) return true;
  try {
    return await keyboard.isAutoSwitchBackEnabled();
  } catch {
    return true;
  }
}

export async function setAndroidKeyboardAutoSwitchBack(enabled: boolean): Promise<void> {
  if (Platform.OS !== 'android' || !keyboard?.setAutoSwitchBack) return;
  await keyboard.setAutoSwitchBack(enabled);
}

export async function isKeyboardClipboardEnabled() {
  await writes;
  return await keyboard?.isHistoryEnabled() ?? false;
}

/** Items currently shown by the keyboard (remote pull cache or published history). */
export async function readKeyboardClipboardHistory(): Promise<KeyboardClipboardItem[]> {
  await writes;
  if (!keyboard?.readClipboardHistory) return [];
  try {
    if (!(await keyboard.isHistoryEnabled())) return [];
    const raw = await keyboard.readClipboardHistory();
    const parsed = JSON.parse(raw) as KeyboardClipboardItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function isKeyboardAutoRefreshEnabled() {
  await writes;
  return await keyboard?.isAutoRefreshEnabled() ?? false;
}

export function setKeyboardAutoRefreshConnection(connection: () => Promise<KeyboardWebDAVConnection | null>) {
  return enqueue(async () => {
    if (keyboard && await keyboard.isHistoryEnabled()) {
      const settings = await connection();
      await keyboard.setAutoRefresh(settings ? JSON.stringify(settings) : null);
    }
  });
}

export function setKeyboardClipboardEnabled(enabled: boolean) {
  return enqueue(async () => {
    if (!keyboard || enabled === await keyboard.isHistoryEnabled()) return;
    lastPublished = ++lastRefresh;
    if (enabled) {
      await keyboard.writeHistory([]);
    } else {
      await keyboard.disableHistory();
    }
  });
}

export function clearKeyboardClipboardDuring(update: () => Promise<void>, disconnect = false) {
  if (!keyboard) return update();
  return enqueue(async () => {
    try {
      if (await keyboard.isHistoryEnabled()) {
        if (disconnect) await keyboard.setAutoRefresh(null);
        await keyboard.writeHistory([]);
      }
      await update();
    } finally {
      lastPublished = ++lastRefresh;
    }
  });
}

export function startKeyboardClipboardRefresh() {
  return ++lastRefresh;
}

export function publishKeyboardClipboard(
  refresh: number,
  buildItems: () => KeyboardClipboardItem[],
  isCurrentSource: () => Promise<boolean>
) {
  return enqueue(async () => {
    if (!keyboard || refresh <= lastPublished || !await keyboard.isHistoryEnabled() || !await isCurrentSource()) return;
    const items = buildItems();
    if (keyboard.writeClipboardHistory) {
      await keyboard.writeClipboardHistory(JSON.stringify(items));
    } else {
      await keyboard.writeHistory([...new Set(items.map(item => item.text).filter(Boolean))]);
    }
    lastPublished = refresh;
  });
}

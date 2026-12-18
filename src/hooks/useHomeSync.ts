import { t } from '../i18n/core.ts';
// Data for the records home screen: settings, the phone's clipboard, records
// pulled from WebDAV, what this phone uploaded, and the sync status.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  editWebDavRecord,
  fetchWebDavEntries,
  getWebDavAccountFingerprint,
  importShortcutUploads,
  isWebDavConfigured,
  loadCachedWebDavEntries,
  loadMobileSyncSettings,
  loadPushClipboardHistory,
  removeFromPushHistory,
  setE2eMismatchListener,
  syncKeyboardAutoRefreshIfEligible,
  type LocalClipboardEntry,
  type MobileSyncSettings,
  type RecordEdit,
  type SyncedEntry,
} from '../lib/sync';
import { getIosPasteboardState } from '../lib/keyboardClipboard';
import { mergeRecords, type HomeRecord } from '../lib/records';
import type { SyncStatus } from '../components/home/SyncStatusLine';
import { onUploaded, uploadTexts } from '../lib/upload';
import { SAMPLE_RECORDS_ENABLED, sampleRecords } from '../dev/sampleRecords';

/** Coming back to the tab re-pulls only when the last pull is older than this. */
const FOCUS_REFRESH_AFTER_MS = 60_000;

/**
 * An edit shown before WebDAV reflects it. Kept until a pull that started after
 * the edit was saved, so a pull already in flight can't bring the old state back.
 */
type PendingEdit = { edit: RecordEdit; at: number; savedAt?: number };

function applyEdits(entries: SyncedEntry[], edits: Record<string, PendingEdit>): SyncedEntry[] {
  if (Object.keys(edits).length === 0) return entries;
  return entries.flatMap((entry) => {
    const pending = entry.sync_key ? edits[entry.sync_key] : undefined;
    if (!pending) return [entry];
    if (pending.edit === 'delete') return [];
    const pinned = pending.edit === 'pin';
    // Pinning goes to the top of the pinned group; both move the record to the top, as on the desktop.
    return [{ ...entry, is_pinned: pinned, pinned_order: pinned ? pending.at : 0, timestamp: pending.at }];
  });
}

function withoutKey<T>(map: Record<string, T>, key: string) {
  const { [key]: _removed, ...rest } = map;
  return rest;
}

export function useHomeSync() {
  const [settings, setSettings] = useState<MobileSyncSettings | null>(null);
  const [remote, setRemote] = useState<SyncedEntry[]>([]);
  const [local, setLocal] = useState<LocalClipboardEntry[]>([]);
  const [clipboardText, setClipboardText] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: 'unconfigured' });
  const [e2eWarning, setE2eWarning] = useState(false);
  const [edits, setEdits] = useState<Record<string, PendingEdit>>({});
  const pendingDeletesRef = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; onError: (error: unknown) => void }>());

  const lastPullRef = useRef<{ at: number; fingerprint: string } | null>(null);
  const lastSyncedAtRef = useRef<number | null>(null);
  const hasAutoPushedRef = useRef(false);
  const pullGenerationRef = useRef(0);
  const inFlightPullRef = useRef<Promise<SyncedEntry[]> | null>(null);
  const lastChangeCountRef = useRef<number | null>(null);
  const clipboardTextRef = useRef<string | null>(null);
  const remoteCountRef = useRef(0);

  useEffect(() => {
    clipboardTextRef.current = clipboardText;
  }, [clipboardText]);

  useEffect(() => {
    remoteCountRef.current = remote.length;
  }, [remote.length]);

  useEffect(() => {
    setE2eMismatchListener(() => setE2eWarning(true));
    return () => setE2eMismatchListener(null);
  }, []);

  /**
   * Reads clipboard text while avoiding redundant iOS 16+ system paste prompts:
   * checks native UIPasteboard.changeCount + hasStrings first (neither triggers
   * the permission banner) and skips getStringAsync when nothing changed.
   */
  const readClipboard = useCallback(async (options: { force?: boolean } = {}) => {
    try {
      if (Platform.OS === 'ios') {
        const pb = await getIosPasteboardState();
        if (pb) {
          if (!pb.hasStrings) {
            lastChangeCountRef.current = pb.changeCount;
            setClipboardText(null);
            return null;
          }
          if (!options.force && lastChangeCountRef.current === pb.changeCount) {
            return clipboardTextRef.current;
          }
          lastChangeCountRef.current = pb.changeCount;
        } else if (!(await Clipboard.hasStringAsync().catch(() => true))) {
          setClipboardText(null);
          return null;
        }
      }
      const text = (await Clipboard.getStringAsync()).trim();
      setClipboardText(text || null);
      return text || null;
    } catch {
      setClipboardText(null);
      return null;
    }
  }, []);

  /** Records text written by this app itself so the next focus check won't re-prompt on iOS. */
  const markSelfClipboardText = useCallback(async (text: string) => {
    setClipboardText(text || null);
    if (Platform.OS === 'ios') {
      const pb = await getIosPasteboardState();
      if (pb) lastChangeCountRef.current = pb.changeCount;
    }
  }, []);

  const reloadLocal = useCallback(async () => {
    await importShortcutUploads().catch((error) => console.warn('[Shortcut] import failed', error));
    const history = await loadPushClipboardHistory().catch(() => []);
    setLocal(history);
    return history;
  }, []);

  /** Show the last pull from disk so cold start is not an empty spinner. */
  const hydrateFromCache = useCallback(async (nextSettings: MobileSyncSettings) => {
    if (!isWebDavConfigured(nextSettings)) return [];
    void syncKeyboardAutoRefreshIfEligible(nextSettings).catch(() => {});
    const cached = await loadCachedWebDavEntries(nextSettings).catch(() => []);
    if (cached.length === 0) return [];
    setRemote(cached);
    if (lastSyncedAtRef.current == null) {
      lastSyncedAtRef.current = cached[0]?.timestamp ?? null;
    }
    return cached;
  }, []);

  /** Pulls from WebDAV with in-flight deduplication and generation guard. */
  const pull = useCallback(async (
    nextSettings: MobileSyncSettings,
    options: { throwOnError?: boolean; force?: boolean } = {},
  ): Promise<SyncedEntry[]> => {
    const { throwOnError = false, force = false } = options;

    if (!isWebDavConfigured(nextSettings)) {
      lastPullRef.current = null;
      if (SAMPLE_RECORDS_ENABLED) {
        const samples = sampleRecords();
        setRemote(samples);
        lastSyncedAtRef.current = Date.now();
        setStatus({ state: 'ok', lastSyncedAt: Date.now() });
        return samples;
      }
      setRemote([]);
      setStatus({ state: 'unconfigured' });
      return [];
    }

    if (inFlightPullRef.current && !force) {
      try {
        return await inFlightPullRef.current;
      } catch (error) {
        if (throwOnError) throw error;
        return [];
      }
    }

    const generation = ++pullGenerationRef.current;
    const fingerprint = getWebDavAccountFingerprint(nextSettings);
    setStatus({ state: 'syncing', lastSyncedAt: lastSyncedAtRef.current });

    const task = (async () => {
      const startedAt = Date.now();
      const entries = await fetchWebDavEntries(nextSettings);
      if (generation !== pullGenerationRef.current) return entries;
      setRemote(entries);
      setEdits((prev) => {
        const kept = Object.entries(prev).filter(([, pending]) => !pending.savedAt || pending.savedAt > startedAt);
        return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
      });
      const now = Date.now();
      lastSyncedAtRef.current = now;
      lastPullRef.current = { at: now, fingerprint };
      setStatus({ state: 'ok', lastSyncedAt: now });
      return entries;
    })();

    inFlightPullRef.current = task;
    try {
      return await task;
    } catch (error) {
      if (generation === pullGenerationRef.current) {
        const message = error instanceof Error ? error.message : t("拉取失败");
        setStatus({ state: 'error', message, lastSyncedAt: lastSyncedAtRef.current });
      }
      if (throwOnError) throw error;
      return [];
    } finally {
      if (inFlightPullRef.current === task) {
        inFlightPullRef.current = null;
      }
    }
  }, []);

  const loadSettings = useCallback(async () => {
    const next = await loadMobileSyncSettings();
    setSettings(next);
    return next;
  }, []);

  /** Sends text to the computer and remembers it as uploaded from this phone. */
  const upload = useCallback((contents: string[]) => uploadTexts(contents), []);

  /** Writes a delete or (un)pin of a WebDAV record; the list already shows it. */
  const saveEdit = useCallback(async (syncKey: string, edit: RecordEdit) => {
    try {
      const entries = await editWebDavRecord(await loadMobileSyncSettings(), syncKey, edit);
      setRemote(entries);
      setEdits((prev) => prev[syncKey] ? { ...prev, [syncKey]: { ...prev[syncKey], savedAt: Date.now() } } : prev);
    } catch (error) {
      setEdits((prev) => withoutKey(prev, syncKey));
      throw error;
    }
  }, []);

  /** Deletes, pins or unpins a WebDAV record on every device, right away. */
  const editRecord = useCallback(async (record: HomeRecord, edit: RecordEdit) => {
    const key = record.sync_key;
    if (!key) return;
    setEdits((prev) => ({ ...prev, [key]: { edit, at: Date.now() } }));
    await saveEdit(key, edit);
  }, [saveEdit]);

  /**
   * Hides a WebDAV record now and deletes it everywhere after `delayMs` unless
   * undone. Leaving the app saves pending deletes at once.
   */
  const scheduleDelete = useCallback((record: HomeRecord, delayMs: number, onError: (error: unknown) => void) => {
    const key = record.sync_key;
    if (!key) return () => {};
    const pending = pendingDeletesRef.current;
    clearTimeout(pending.get(key)?.timer);
    setEdits((prev) => ({ ...prev, [key]: { edit: 'delete', at: Date.now() } }));
    const timer = setTimeout(() => {
      pending.delete(key);
      saveEdit(key, 'delete').catch(onError);
    }, delayMs);
    pending.set(key, { timer, onError });
    return () => {
      if (pending.get(key)?.timer !== timer) return;
      clearTimeout(timer);
      pending.delete(key);
      setEdits((prev) => withoutKey(prev, key));
    };
  }, [saveEdit]);

  const flushPendingDeletes = useCallback(() => {
    const pending = pendingDeletesRef.current;
    for (const [key, { timer, onError }] of pending) {
      clearTimeout(timer);
      saveEdit(key, 'delete').catch(onError);
    }
    pending.clear();
  }, [saveEdit]);

  /** Removes a record uploaded from this phone from this phone only. */
  const deleteLocal = useCallback(async (record: HomeRecord) => {
    setLocal(await removeFromPushHistory(record.content));
  }, []);

  // Uploads from the sheet or elsewhere refresh the local part of the list.
  useEffect(() => onUploaded(() => void reloadLocal()), [reloadLocal]);

  /** Runs when the tab gains focus or the app returns to the foreground. */
  const onFocus = useCallback(async () => {
    const [nextSettings, clip] = await Promise.all([loadSettings(), readClipboard(), reloadLocal()]);

    if (clip && nextSettings.autoPushOnLaunch && !hasAutoPushedRef.current) {
      hasAutoPushedRef.current = true;
      upload([clip]).catch(() => {});
    }

    if (!isWebDavConfigured(nextSettings)) {
      await pull(nextSettings);
      return;
    }

    const fingerprint = getWebDavAccountFingerprint(nextSettings);
    const last = lastPullRef.current;
    const configChanged = !last || last.fingerprint !== fingerprint;

    // Hydrate from disk cache on cold start or account change so rows appear immediately.
    if (configChanged || remoteCountRef.current === 0) {
      await hydrateFromCache(nextSettings);
    }

    const stale = configChanged || Date.now() - last.at > FOCUS_REFRESH_AFTER_MS;
    if (stale) {
      await pull(nextSettings);
    } else if (!inFlightPullRef.current) {
      setStatus({ state: 'ok', lastSyncedAt: lastSyncedAtRef.current ?? Date.now() });
    }
  }, [hydrateFromCache, loadSettings, pull, readClipboard, reloadLocal, upload]);

  /** Pull-to-refresh: re-read everything and always force a network pull. */
  const refresh = useCallback(async () => {
    const [nextSettings] = await Promise.all([loadSettings(), readClipboard(), reloadLocal()]);
    if (isWebDavConfigured(nextSettings) && remoteCountRef.current === 0) {
      await hydrateFromCache(nextSettings);
    }
    await pull(nextSettings, { throwOnError: true, force: true });
    return nextSettings;
  }, [hydrateFromCache, loadSettings, pull, readClipboard, reloadLocal]);

  // Keep clipboard detection & stale sync fresh when returning from another app while already on Home.
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;
  const flushRef = useRef(flushPendingDeletes);
  flushRef.current = flushPendingDeletes;
  useEffect(() => {
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', (nextState) => {
      const becameActive = previous !== 'active' && nextState === 'active';
      previous = nextState;
      if (becameActive) {
        void onFocusRef.current();
      } else if (nextState === 'background') {
        flushRef.current();
      }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => () => flushRef.current(), []);

  const records: HomeRecord[] = useMemo(() => mergeRecords(applyEdits(remote, edits), local), [remote, edits, local]);

  /** Clipboard text the user has not uploaded and did not copy from the list. */
  const pendingClipboard = useMemo(() => {
    if (!clipboardText) return null;
    const known = records.some((r) => r.kind !== 'image' && r.content.trim() === clipboardText);
    return known ? null : clipboardText;
  }, [clipboardText, records]);

  const dismissE2eWarning = useCallback(() => setE2eWarning(false), []);

  return {
    settings,
    records,
    status,
    e2eWarning,
    dismissE2eWarning,
    pendingClipboard,
    setClipboardText,
    markSelfClipboardText,
    readClipboard,
    loadSettings,
    pull,
    upload,
    onFocus,
    refresh,
    editRecord,
    scheduleDelete,
    deleteLocal,
  };
}

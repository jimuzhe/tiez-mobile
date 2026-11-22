// Data for the records home screen: settings, the phone's clipboard, records
// pulled from WebDAV, what this phone uploaded, and the sync status.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import {
  addClipboardSnapshotToHistory,
  fetchWebDavEntries,
  isWebDavConfigured,
  loadMobileSyncSettings,
  loadPushClipboardHistory,
  pushClipboardBatchToPc,
  setE2eMismatchListener,
  type LocalClipboardEntry,
  type MobileSyncSettings,
  type SyncedEntry,
} from '../lib/sync';
import { mergeRecords, type HomeRecord } from '../lib/records';
import type { SyncStatus } from '../components/home/HomeHeader';
import { SAMPLE_RECORDS_ENABLED, sampleRecords } from '../dev/sampleRecords';

/** Coming back to the tab re-pulls only when the last pull is older than this. */
const FOCUS_REFRESH_AFTER_MS = 60_000;

export function useHomeSync() {
  const [settings, setSettings] = useState<MobileSyncSettings | null>(null);
  const [remote, setRemote] = useState<SyncedEntry[]>([]);
  const [local, setLocal] = useState<LocalClipboardEntry[]>([]);
  const [clipboardText, setClipboardText] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: 'unconfigured' });
  const [e2eWarning, setE2eWarning] = useState(false);
  const lastPullRef = useRef<{ at: number; url: string } | null>(null);
  const lastSyncedAtRef = useRef<number | null>(null);
  const hasAutoPushedRef = useRef(false);

  useEffect(() => {
    setE2eMismatchListener(() => setE2eWarning(true));
    return () => setE2eMismatchListener(null);
  }, []);

  const readClipboard = useCallback(async () => {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      setClipboardText(text || null);
      return text || null;
    } catch {
      setClipboardText(null);
      return null;
    }
  }, []);

  const reloadLocal = useCallback(async () => {
    const history = await loadPushClipboardHistory().catch(() => []);
    setLocal(history);
    return history;
  }, []);

  /** Pulls from WebDAV. Throws only when `throwOnError` is set. */
  const pull = useCallback(async (nextSettings: MobileSyncSettings, throwOnError = false): Promise<SyncedEntry[]> => {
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

    setStatus({ state: 'syncing', lastSyncedAt: lastSyncedAtRef.current });
    try {
      const entries = await fetchWebDavEntries(nextSettings);
      setRemote(entries);
      const now = Date.now();
      lastSyncedAtRef.current = now;
      lastPullRef.current = { at: now, url: nextSettings.webdavUrl };
      setStatus({ state: 'ok', lastSyncedAt: now });
      return entries;
    } catch (error) {
      const message = error instanceof Error ? error.message : '拉取失败';
      setStatus({ state: 'error', message, lastSyncedAt: lastSyncedAtRef.current });
      if (throwOnError) throw error;
      return [];
    }
  }, []);

  const loadSettings = useCallback(async () => {
    const next = await loadMobileSyncSettings();
    setSettings(next);
    return next;
  }, []);

  /** Sends text to the computer and remembers it as uploaded from this phone. */
  const upload = useCallback(async (contents: string[]) => {
    const entries = contents.map((content, i) => ({ id: `upload-${Date.now()}-${i}`, content, createdAt: Date.now() }));
    await pushClipboardBatchToPc(entries);
    for (const content of contents) {
      await addClipboardSnapshotToHistory(content);
    }
    await reloadLocal();
  }, [reloadLocal]);

  /** Runs when the tab gains focus. */
  const onFocus = useCallback(async () => {
    const [nextSettings, clip] = await Promise.all([loadSettings(), readClipboard(), reloadLocal()]);

    if (clip && nextSettings.autoPushOnLaunch && !hasAutoPushedRef.current) {
      hasAutoPushedRef.current = true;
      upload([clip]).catch(() => {});
    }

    const last = lastPullRef.current;
    const stale = !last || last.url !== nextSettings.webdavUrl || Date.now() - last.at > FOCUS_REFRESH_AFTER_MS;
    if (stale) await pull(nextSettings);
  }, [loadSettings, pull, readClipboard, reloadLocal, upload]);

  /** Pull-to-refresh: re-read everything and always pull. */
  const refresh = useCallback(async () => {
    const [nextSettings] = await Promise.all([loadSettings(), readClipboard(), reloadLocal()]);
    await pull(nextSettings, true);
    return nextSettings;
  }, [loadSettings, pull, readClipboard, reloadLocal]);

  const records: HomeRecord[] = useMemo(() => mergeRecords(remote, local), [remote, local]);

  /** Clipboard text the user has not uploaded and did not copy from the list. */
  const pendingClipboard = useMemo(() => {
    if (!clipboardText) return null;
    const known = records.some((r) => r.kind !== 'image' && r.content.trim() === clipboardText);
    return known ? null : clipboardText;
  }, [clipboardText, records]);

  return {
    settings,
    records,
    status,
    e2eWarning,
    dismissE2eWarning: () => setE2eWarning(false),
    pendingClipboard,
    setClipboardText,
    readClipboard,
    loadSettings,
    pull,
    upload,
    onFocus,
    refresh,
  };
}

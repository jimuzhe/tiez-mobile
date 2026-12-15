// Authoritative persisted state and actions shared by the settings pages.
// Form sub-pages keep their own local drafts and commit patches via `savePatch`,
// so leaving a sub-page without saving never leaves dirty state behind.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import { useHaptics } from '../../context/HapticContext';
import {
  clearLocalSyncCache,
  formatCacheSize,
  getLocalSyncCacheSize,
  isMqttConfigured,
  isWebDavConfigured,
  loadMobileSyncSettings,
  saveMobileSyncSettings,
  setKeyboardAutoRefresh,
  syncKeyboardAutoRefreshIfEligible,
  type MobileSyncSettings,
} from '../../lib/sync';
import { applyConfigQrToSettings, parseTiezConfigQr } from '../../lib/configQr';
import { parseE2eKey } from '../../lib/e2e';
import {
  isAndroidKeyboardAdded,
  isAndroidKeyboardAutoSwitchBackEnabled,
  isKeyboardAutoRefreshEnabled,
  isKeyboardClipboardEnabled,
  keyboardAppGroupStatus,
  keyboardClipboardAvailable,
  openAndroidKeyboardSettings,
  setAndroidKeyboardAutoSwitchBack,
  setKeyboardClipboardEnabled,
} from '../../lib/keyboardClipboard';
import { checkUpdate } from '../../lib/updateChecker';
import { showAlert } from '../../components/AppDialog';

export type ConfigScanKind = 'mqtt' | 'webdav';

function useSettingsState() {
  const { triggerHaptic } = useHaptics();
  const [syncSettings, setSyncSettings] = useState<MobileSyncSettings | null>(null);
  const syncSettingsRef = useRef<MobileSyncSettings | null>(null);
  syncSettingsRef.current = syncSettings;

  const [isSaving, setIsSaving] = useState(false);
  // Encryption is not offered to new setups; a phone that already has a key
  // (or imports one via desktop QR) sees it so it can be inspected or turned off.
  const [hasSavedE2eKey, setHasSavedE2eKey] = useState(false);
  const [cacheSizeLabel, setCacheSizeLabel] = useState('0 B');
  const [keyboardHistoryEnabled, setKeyboardHistoryEnabled] = useState<boolean | null>(null);
  const [keyboardAutoRefresh, setKeyboardAutoRefreshState] = useState(false);
  const [androidKeyboardAdded, setAndroidKeyboardAdded] = useState<boolean | null>(null);
  const [keyboardAutoSwitchBack, setKeyboardAutoSwitchBackState] = useState(true);
  const [isTogglingKeyboard, setIsTogglingKeyboard] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);

  const e2eFingerprint = useMemo(() => parseE2eKey(syncSettings?.e2eKey)?.fingerprint ?? null, [syncSettings?.e2eKey]);

  const refreshCacheSize = useCallback(async () => {
    setCacheSizeLabel(formatCacheSize(await getLocalSyncCacheSize()));
  }, []);

  const refreshAndroidKeyboardStatus = useCallback(async () => {
    if (Platform.OS !== 'android' || !keyboardClipboardAvailable) return;
    setAndroidKeyboardAdded(await isAndroidKeyboardAdded());
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadMobileSyncSettings().then((settings) => {
      if (cancelled) return;
      setSyncSettings(settings);
      setHasSavedE2eKey(!!settings.e2eKey);
    }).catch(() => {});
    refreshCacheSize().catch(() => {});
    if (keyboardClipboardAvailable) {
      isKeyboardClipboardEnabled()
        .then(async (v) => {
          if (cancelled) return;
          setKeyboardHistoryEnabled(v);
          if (v) {
            await syncKeyboardAutoRefreshIfEligible().catch(() => {});
          }
          const auto = await isKeyboardAutoRefreshEnabled().catch(() => false);
          if (!cancelled) setKeyboardAutoRefreshState(auto);
        })
        .catch(() => { if (!cancelled) setKeyboardHistoryEnabled(false); });
      if (Platform.OS === 'android') {
        isAndroidKeyboardAdded()
          .then((v) => { if (!cancelled) setAndroidKeyboardAdded(v); })
          .catch(() => {});
        isAndroidKeyboardAutoSwitchBackEnabled()
          .then((v) => { if (!cancelled) setKeyboardAutoSwitchBackState(v); })
          .catch(() => {});
      }
    }
    return () => {
      cancelled = true;
    };
  }, [refreshCacheSize]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !keyboardClipboardAvailable) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshAndroidKeyboardStatus().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [refreshAndroidKeyboardStatus]);

  const persist = useCallback(async (next: MobileSyncSettings) => {
    setSyncSettings(next);
    syncSettingsRef.current = next;
    if (next.e2eKey.trim()) setHasSavedE2eKey(true);
    setIsSaving(true);
    try {
      await saveMobileSyncSettings(next);
    } finally {
      if (keyboardClipboardAvailable) {
        await isKeyboardAutoRefreshEnabled().then(setKeyboardAutoRefreshState).catch(() => {});
      }
      setIsSaving(false);
    }
  }, []);

  /** Persists a partial settings patch atomically against the latest saved settings. */
  const savePatch = useCallback(async (
    patch: Partial<MobileSyncSettings>,
    options: { alertTitle?: string; alertMessage?: string } = {},
  ) => {
    const current = syncSettingsRef.current ?? await loadMobileSyncSettings();
    const next: MobileSyncSettings = { ...current, ...patch };
    if (patch.e2eKey !== undefined && next.e2eKey.trim() && !parseE2eKey(next.e2eKey)) {
      showAlert('密钥无效', '端到端加密密钥不正确，请重新扫码或从电脑端复制。');
      return false;
    }
    await persist(next);
    if (options.alertTitle) {
      showAlert(options.alertTitle, options.alertMessage);
    }
    return true;
  }, [persist]);

  const updateField = useCallback(async <K extends keyof MobileSyncSettings>(
    field: K,
    value: MobileSyncSettings[K],
    options?: { persist?: boolean },
  ) => {
    const current = syncSettingsRef.current;
    if (!current) return;
    const next: MobileSyncSettings = { ...current, [field]: value };
    if (options?.persist) {
      await persist(next);
    } else {
      setSyncSettings(next);
    }
  }, [persist]);

  /** Applies a scanned desktop config QR (WebDAV or MQTT); returns the imported kind. */
  const applyConfigQr = useCallback(async (data: string): Promise<ConfigScanKind> => {
    const current = syncSettingsRef.current ?? await loadMobileSyncSettings();
    const parsed = parseTiezConfigQr(data);
    const { next, warnings } = applyConfigQrToSettings(current, parsed);
    await persist(next);
    const warningText = warnings.length > 0 ? `\n\n注意：${warnings.join(' ')}` : '';
    showAlert('导入成功', `${parsed.kind === 'mqtt' ? 'MQTT' : 'WebDAV'} 配置已填入并保存。${warningText}`);
    return parsed.kind;
  }, [persist]);

  const clearCache = useCallback(() => {
    showAlert(
      '清理本地缓存',
      keyboardClipboardAvailable
        ? '会清空手机端的 WebDAV 缓存、本地媒体缓存和键盘历史，并保留同步配置。'
        : '会清空手机端已缓存的 WebDAV 拉取记录、增量游标和本地媒体缓存，并保留你的同步配置。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '清理',
          style: 'destructive',
          onPress: async () => {
            triggerHaptic(5);
            try {
              await clearLocalSyncCache();
              await refreshCacheSize();
              showAlert('清理成功', '本地同步缓存已清空');
            } catch (error) {
              showAlert('清理失败', error instanceof Error ? error.message : '清理缓存失败');
            }
          },
        },
      ],
    );
  }, [refreshCacheSize, triggerHaptic]);

  const toggleKeyboardHistory = useCallback(async (enabled: boolean): Promise<boolean> => {
    setIsTogglingKeyboard(true);
    try {
      await setKeyboardClipboardEnabled(enabled);
      setKeyboardHistoryEnabled(enabled);
      if (!enabled) {
        setKeyboardAutoRefreshState(false);
      } else {
        await syncKeyboardAutoRefreshIfEligible(syncSettingsRef.current ?? undefined).catch(() => {});
        setKeyboardAutoRefreshState(await isKeyboardAutoRefreshEnabled().catch(() => false));
      }
      return true;
    } catch (error) {
      const groupStatus = Platform.OS === 'ios' ? await keyboardAppGroupStatus() : 'ok';
      if (Platform.OS === 'ios' && groupStatus !== 'ok') {
        showAlert(
          '无法开启键盘历史',
          '当前安装包签名未包含 App Group 权限，TieZ 和键盘无法共享记录。\n\n免费 Apple ID 自签不支持 App Group，请使用带 App Group 权限的证书重新签名（主应用和「剪贴板」键盘需使用同一 App Group），或通过巨魔安装。',
        );
      } else {
        showAlert('键盘历史设置失败', error instanceof Error && error.message ? error.message : '请重新打开 TieZ 后再试一次。');
      }
      return false;
    } finally {
      setIsTogglingKeyboard(false);
    }
  }, []);

  const toggleKeyboardAutoSwitchBack = useCallback(async (enabled: boolean) => {
    triggerHaptic();
    setKeyboardAutoSwitchBackState(enabled);
    try {
      await setAndroidKeyboardAutoSwitchBack(enabled);
    } catch {
      setKeyboardAutoSwitchBackState(!enabled);
    }
  }, [triggerHaptic]);

  const openSystemKeyboardSettings = useCallback(() => {
    triggerHaptic();
    openAndroidKeyboardSettings().catch(() => {
      showAlert('无法打开系统设置', '请手动前往系统「语言与输入法」开启「TieZ 剪贴板」。');
    });
  }, [triggerHaptic]);

  const toggleKeyboardAutoRefresh = useCallback(async (enabled: boolean) => {
    setIsTogglingKeyboard(true);
    try {
      await setKeyboardAutoRefresh(enabled);
      setKeyboardAutoRefreshState(await isKeyboardAutoRefreshEnabled());
    } catch (error) {
      showAlert('键盘自动拉取设置失败', error instanceof Error ? error.message : '请确认已保存 WebDAV 配置。');
    } finally {
      setIsTogglingKeyboard(false);
    }
  }, []);

  const runCheckUpdate = useCallback(async () => {
    if (isCheckingUpdate) return;
    setIsCheckingUpdate(true);
    triggerHaptic();
    try {
      await checkUpdate(true);
    } finally {
      setIsCheckingUpdate(false);
    }
  }, [isCheckingUpdate, triggerHaptic]);

  const openFeedback = useCallback(() => {
    triggerHaptic(5);
    const qqGroup = '1038547261';
    showAlert('意见反馈与交流', `欢迎加入我们的 QQ 交流群：\n${qqGroup}\n\n你可以在群内反馈问题、提出建议或是获取最新动态。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '复制群号',
        onPress: async () => {
          await Clipboard.setStringAsync(qqGroup);
          triggerHaptic(2);
          showAlert('已复制', '群号已复制到剪贴板，快去 QQ 搜索加入吧！');
        },
      },
      {
        text: '立即加入',
        onPress: () => {
          const url = `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${qqGroup}&card_type=group&source=qrcode`;
          Linking.canOpenURL(url).then((supported) => {
            if (supported) Linking.openURL(url);
            else showAlert('未安装 QQ', '请先安装手机 QQ 或手动搜索群号加入。');
          });
        },
      },
    ]);
  }, [triggerHaptic]);

  const cloudSyncSummary = useMemo(() => {
    if (!syncSettings) return '';
    const parts = [isWebDavConfigured(syncSettings) && 'WebDAV', isMqttConfigured(syncSettings) && 'MQTT'].filter(Boolean);
    return parts.length ? parts.join(' + ') : '未设置';
  }, [syncSettings]);

  return useMemo(() => ({
    syncSettings,
    isSaving,
    hasSavedE2eKey,
    e2eFingerprint,
    cacheSizeLabel,
    refreshCacheSize,
    keyboardHistoryEnabled,
    keyboardAutoRefresh,
    androidKeyboardAdded,
    keyboardAutoSwitchBack,
    refreshAndroidKeyboardStatus,
    openSystemKeyboardSettings,
    isTogglingKeyboard,
    isCheckingUpdate,
    cloudSyncSummary,
    persist,
    savePatch,
    updateField,
    applyConfigQr,
    clearCache,
    toggleKeyboardHistory,
    toggleKeyboardAutoRefresh,
    toggleKeyboardAutoSwitchBack,
    runCheckUpdate,
    openFeedback,
  }), [
    syncSettings,
    isSaving,
    hasSavedE2eKey,
    e2eFingerprint,
    cacheSizeLabel,
    refreshCacheSize,
    keyboardHistoryEnabled,
    keyboardAutoRefresh,
    androidKeyboardAdded,
    keyboardAutoSwitchBack,
    refreshAndroidKeyboardStatus,
    openSystemKeyboardSettings,
    isTogglingKeyboard,
    isCheckingUpdate,
    cloudSyncSummary,
    persist,
    savePatch,
    updateField,
    applyConfigQr,
    clearCache,
    toggleKeyboardHistory,
    toggleKeyboardAutoRefresh,
    toggleKeyboardAutoSwitchBack,
    runCheckUpdate,
    openFeedback,
  ]);
}

type SettingsModel = ReturnType<typeof useSettingsState>;
const SettingsContext = createContext<SettingsModel | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const model = useSettingsState();
  return <SettingsContext.Provider value={model}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const model = useContext(SettingsContext);
  if (!model) throw new Error('useSettings must be used inside SettingsProvider');
  return model;
}

/** Re-reads the cache size whenever a settings page comes into view. */
export function useRefreshCacheSizeOnFocus() {
  const { refreshCacheSize, refreshAndroidKeyboardStatus } = useSettings();
  useFocusEffect(useCallback(() => {
    refreshCacheSize().catch(() => {});
    refreshAndroidKeyboardStatus().catch(() => {});
  }, [refreshCacheSize, refreshAndroidKeyboardStatus]));
}

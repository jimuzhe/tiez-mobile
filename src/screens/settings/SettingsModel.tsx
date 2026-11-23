// State and actions shared by the settings pages. Moved here unchanged from
// the old single settings screen so the main list and its sub-pages edit the
// same values.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Linking } from 'react-native';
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
  type MobileSyncSettings,
} from '../../lib/sync';
import { applyConfigQrToSettings, parseTiezConfigQr } from '../../lib/configQr';
import { parseE2eKey } from '../../lib/e2e';
import {
  isKeyboardAutoRefreshEnabled,
  isKeyboardClipboardEnabled,
  KEYBOARD_APP_GROUP,
  keyboardAppGroupStatus,
  keyboardClipboardAvailable,
  setKeyboardClipboardEnabled,
} from '../../lib/keyboardClipboard';
import { checkUpdate } from '../../lib/updateChecker';

export type ConfigScanKind = 'mqtt' | 'webdav';

function useSettingsState() {
  const { triggerHaptic } = useHaptics();
  const [syncSettings, setSyncSettings] = useState<MobileSyncSettings | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // Encryption is not offered to new setups; a phone that already has a key
  // still sees it, so it can be turned off.
  const [hasSavedE2eKey, setHasSavedE2eKey] = useState(false);
  const [cacheSizeLabel, setCacheSizeLabel] = useState('0 B');
  const [keyboardHistoryEnabled, setKeyboardHistoryEnabled] = useState<boolean | null>(null);
  const [keyboardAutoRefresh, setKeyboardAutoRefreshState] = useState(false);
  const [isTogglingKeyboard, setIsTogglingKeyboard] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);

  const e2eFingerprint = useMemo(() => parseE2eKey(syncSettings?.e2eKey)?.fingerprint ?? null, [syncSettings?.e2eKey]);

  const refreshCacheSize = useCallback(async () => {
    setCacheSizeLabel(formatCacheSize(await getLocalSyncCacheSize()));
  }, []);

  useEffect(() => {
    loadMobileSyncSettings().then((settings) => {
      setSyncSettings(settings);
      setHasSavedE2eKey(!!settings.e2eKey);
    });
    refreshCacheSize().catch(() => {});
    if (keyboardClipboardAvailable) {
      isKeyboardClipboardEnabled().then(setKeyboardHistoryEnabled).catch(() => setKeyboardHistoryEnabled(false));
      isKeyboardAutoRefreshEnabled().then(setKeyboardAutoRefreshState).catch(() => {});
    }
  }, [refreshCacheSize]);

  const persist = useCallback(async (next: MobileSyncSettings) => {
    setSyncSettings(next);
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

  const updateField = useCallback(async (
    field: keyof MobileSyncSettings,
    value: any,
    options?: { persist?: boolean },
  ) => {
    if (!syncSettings) return;
    const next = { ...syncSettings, [field]: value };
    // Switching protocol fills in that protocol's usual port.
    if (field === 'mqttProtocol') {
      const portFor: Record<string, string> = { 'ws://': '8083', 'wss://': '8084', 'mqtt://': '1883', 'mqtts://': '8883' };
      const common = [...Object.values(portFor), '80', '443'];
      if (!syncSettings.mqttPort || common.includes(syncSettings.mqttPort)) next.mqttPort = portFor[value as string];
    }
    setSyncSettings(next);
    if (options?.persist) await persist(next);
  }, [persist, syncSettings]);

  const saveAll = useCallback(async () => {
    if (!syncSettings) return;
    triggerHaptic();
    if (syncSettings.e2eKey.trim() && !parseE2eKey(syncSettings.e2eKey)) {
      Alert.alert('密钥无效', '端到端加密密钥不正确，请重新扫码或从电脑端复制。');
      return;
    }
    await persist(syncSettings);
    Alert.alert('已保存', '同步配置已经更新');
  }, [persist, syncSettings, triggerHaptic]);

  /** Applies a scanned desktop config QR; throws with a message to show. */
  const applyConfigQr = useCallback(async (kind: ConfigScanKind, data: string) => {
    if (!syncSettings) return;
    const parsed = parseTiezConfigQr(data);
    if (parsed.kind !== kind) {
      throw new Error(kind === 'mqtt' ? '这是 WebDAV 配置二维码，请到 WebDAV 配置里扫码' : '这是 MQTT 配置二维码，请到 MQTT 配置里扫码');
    }
    const { next, warnings } = applyConfigQrToSettings(syncSettings, parsed);
    await persist(next);
    const warningText = warnings.length > 0 ? `\n\n注意：${warnings.join(' ')}` : '';
    Alert.alert('导入成功', `${kind === 'mqtt' ? 'MQTT' : 'WebDAV'} 配置已填入并保存。${warningText}`);
  }, [persist, syncSettings, triggerHaptic]);

  const clearCache = useCallback(() => {
    Alert.alert(
      '清理本地缓存',
      keyboardClipboardAvailable
        ? '会清空手机端的 WebDAV 缓存和键盘历史，并保留同步配置。'
        : '会清空手机端已缓存的 WebDAV 拉取记录、增量游标和本地索引，并保留你的同步配置。',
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
              Alert.alert('清理成功', '本地同步缓存已清空');
            } catch (error) {
              Alert.alert('清理失败', error instanceof Error ? error.message : '清理缓存失败');
            }
          },
        },
      ],
    );
  }, [refreshCacheSize, triggerHaptic]);

  const toggleKeyboardHistory = useCallback(async (enabled: boolean) => {
    setIsTogglingKeyboard(true);
    try {
      await setKeyboardClipboardEnabled(enabled);
      setKeyboardHistoryEnabled(enabled);
      if (!enabled) setKeyboardAutoRefreshState(false);
    } catch (error) {
      const groupStatus = await keyboardAppGroupStatus();
      if (groupStatus !== 'ok') {
        // The usual cause on sideloaded builds: signing dropped or renamed
        // the App Group, so the app and keyboard have no shared folder.
        Alert.alert(
          '无法开启键盘历史',
          `这个安装包的签名里没有 App Group「${KEYBOARD_APP_GROUP}」，TieZ 和键盘无法共享记录。` +
            '请用包含这个 App Group 的签名重新安装（TieZ 和 TieZ 剪贴板键盘都需要）。',
        );
      } else {
        Alert.alert('键盘历史设置失败', error instanceof Error && error.message ? error.message : '请重新打开 TieZ 后再试一次。');
      }
    } finally {
      setIsTogglingKeyboard(false);
    }
  }, []);

  const toggleKeyboardAutoRefresh = useCallback(async (enabled: boolean) => {
    setIsTogglingKeyboard(true);
    try {
      await setKeyboardAutoRefresh(enabled);
      setKeyboardAutoRefreshState(await isKeyboardAutoRefreshEnabled());
    } catch (error) {
      Alert.alert('键盘自动拉取设置失败', error instanceof Error ? error.message : '请确认已保存 WebDAV 配置。');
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
    Alert.alert('意见反馈与交流', `欢迎加入我们的 QQ 交流群：\n${qqGroup}\n\n你可以在群内反馈问题、提出建议或是获取最新动态。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '复制群号',
        onPress: async () => {
          await Clipboard.setStringAsync(qqGroup);
          triggerHaptic(2);
          Alert.alert('已复制', '群号已复制到剪贴板，快去 QQ 搜索加入吧！');
        },
      },
      {
        text: '立即加入',
        onPress: () => {
          const url = `mqqapi://card/show_pslcard?src_type=internal&version=1&uin=${qqGroup}&card_type=group&source=qrcode`;
          Linking.canOpenURL(url).then((supported) => {
            if (supported) Linking.openURL(url);
            else Alert.alert('未安装 QQ', '请先安装手机 QQ 或手动搜索群号加入。');
          });
        },
      },
    ]);
  }, [triggerHaptic]);

  const cloudSyncSummary = useMemo(() => {
    if (!syncSettings) return '';
    const parts = [isWebDavConfigured(syncSettings) && 'WebDAV', isMqttConfigured(syncSettings) && 'MQTT'].filter(Boolean);
    return parts.length ? `${parts.join(' + ')} · 已设置` : '未设置';
  }, [syncSettings]);

  return {
    syncSettings,
    isSaving,
    hasSavedE2eKey,
    e2eFingerprint,
    cacheSizeLabel,
    refreshCacheSize,
    keyboardHistoryEnabled,
    keyboardAutoRefresh,
    isTogglingKeyboard,
    isCheckingUpdate,
    cloudSyncSummary,
    persist,
    updateField,
    saveAll,
    applyConfigQr,
    clearCache,
    toggleKeyboardHistory,
    toggleKeyboardAutoRefresh,
    runCheckUpdate,
    openFeedback,
  };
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
  const { refreshCacheSize } = useSettings();
  useFocusEffect(useCallback(() => {
    refreshCacheSize().catch(() => {});
  }, [refreshCacheSize]));
}

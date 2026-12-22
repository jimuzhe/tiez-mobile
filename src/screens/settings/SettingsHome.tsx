import { selectLanguage, useLanguage, usePreference } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useRef, useEffect, useState } from 'react';
import { Platform, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import AppSwitch from '../../components/AppSwitch';
import AppMenu from '../../components/AppMenu';
import { showAlert } from '../../components/AppDialog';
import { FontSize, Space } from '../../theme/tokens';
import { keyboardClipboardAvailable } from '../../lib/keyboardClipboard';
import type { PushStrategy } from '../../lib/sync';
import { RELEASE_CHANNEL } from '../../lib/updateChecker';
import { isUsageStatsEnabled, setUsageStatsEnabled } from '../../lib/usageStats';
import packageJson from '../../../package.json';
import { useRefreshCacheSizeOnFocus, useSettings } from './SettingsModel';
import { Group, Row, SettingsPage } from './ui';
import type { SettingsStackParamList } from './SettingsStack';

type Props = NativeStackScreenProps<SettingsStackParamList, 'SettingsHome'>;

const THEME_OPTIONS = [
  { id: 'System', get title() { return t("跟随系统"); } },
  { id: 'Light', get title() { return t("浅色"); } },
  { id: 'Dark', get title() { return t("深色"); } },
] as const;

function UsageStatsRow() {
  const { triggerHaptic } = useHaptics();
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    isUsageStatsEnabled()
      .then(value => { if (!cancelled) setEnabled(value); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const toggle = async (next: boolean) => {
    triggerHaptic();
    setEnabled(next);
    try {
      await setUsageStatsEnabled(next);
    } catch {
      setEnabled(!next);
      showAlert(t("设置未保存"), t("请稍后重试。"));
    }
  };

  return (
    <Row
      icon="bar-chart-2"
      label={t("匿名使用统计")}
      right={
        <AppSwitch
          accessibilityLabel={t("匿名使用统计")}
          value={enabled === true}
          disabled={enabled === null}
          onValueChange={value => void toggle(value)}
        />
      }
    />
  );
}

function HapticSlider() {
  const { colors } = useTheme();
  const { hapticLevel, setHapticLevel, triggerHaptic } = useHaptics();
  const trackRef = useRef<View>(null);
  const trackBoundsRef = useRef({ x: 0, width: 0 });
  const levelRef = useRef(hapticLevel);

  useEffect(() => { levelRef.current = hapticLevel; }, [hapticLevel]);

  const applyLevel = (next: number) => {
    const clamped = Math.max(0, Math.min(5, next));
    if (clamped !== levelRef.current) {
      levelRef.current = clamped;
      void setHapticLevel(clamped);
      triggerHaptic(clamped);
    }
  };

  const handleDragAtPageX = (pageX: number, fallbackLocalX?: number) => {
    const { x, width } = trackBoundsRef.current;
    if (width <= 0) return;
    const localX = x > 0 || fallbackLocalX === undefined ? pageX - x : fallbackLocalX;
    const next = Math.floor((Math.max(0, Math.min(localX, width - 0.1)) / width) * 6);
    applyLevel(next);
  };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      trackRef.current?.measureInWindow((mx, _my, mw) => {
        if (mw > 0) trackBoundsRef.current = { x: mx, width: mw };
        handleDragAtPageX(e.nativeEvent.pageX, e.nativeEvent.locationX);
      });
    },
    onPanResponderMove: (e, gestureState) => {
      handleDragAtPageX(gestureState.moveX || e.nativeEvent.pageX, e.nativeEvent.locationX);
    },
  })).current;

  const valueText = hapticLevel === 0 ? t("关") : t("{0} 档", hapticLevel);

  return (
    <View style={styles.hapticWrap}>
      <View style={styles.hapticHeader}>
        <Feather name="smartphone" size={18} color={colors.secondaryText} style={styles.hapticIcon} />
        <Text style={[styles.hapticLabel, { color: colors.text }]}>{t("触感反馈")}</Text>
        <Text style={[styles.hapticValue, { color: colors.mutedText }]}>{valueText}</Text>
      </View>
      <View
        ref={trackRef}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("触感反馈强度")}
        accessibilityValue={{ min: 0, max: 5, now: hapticLevel, text: hapticLevel === 0 ? t("关闭") : t("{0} 档", hapticLevel) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') applyLevel(levelRef.current + 1);
          else if (event.nativeEvent.actionName === 'decrement') applyLevel(levelRef.current - 1);
        }}
        style={styles.hapticTrack}
        onLayout={(e) => {
          trackBoundsRef.current.width = e.nativeEvent.layout.width;
          trackRef.current?.measureInWindow((mx, _my, mw) => {
            if (mw > 0) trackBoundsRef.current = { x: mx, width: mw };
          });
        }}
        {...pan.panHandlers}
      >
        {[0, 1, 2, 3, 4, 5].map((level) => (
          <View key={level} style={styles.hapticCell} pointerEvents="none">
            {level === 0 ? (
              <Text style={{ color: hapticLevel === 0 ? colors.text : colors.mutedText, fontSize: 13, fontWeight: '600' }}>{t("关")}</Text>
            ) : (
              <View
                style={[
                  styles.hapticBar,
                  { backgroundColor: hapticLevel >= level ? colors.accent : colors.fill },
                  level === 1 && styles.hapticBarStart,
                  level === 5 && styles.hapticBarEnd,
                ]}
              />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

export default function SettingsHome({ navigation }: Props) {
  useLanguage();
  const preference = usePreference();
  const languages = [
    { id: 'system', title: t("跟随系统语言") },
    { id: 'zh-Hans', title: '简体中文' },
    { id: 'zh-Hant', title: '繁體中文' },
    { id: 'en', title: 'English' },
    { id: 'ja', title: '日本語' },
  ];
  const { themeMode, setThemeMode } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  useRefreshCacheSizeOnFocus();
  const sync = s.syncSettings;
  const keyboardBusy = s.isTogglingKeyboard || s.isSaving;

  const handleToggleKeyboardHistory = async (enabled: boolean) => {
    const ok = await s.toggleKeyboardHistory(enabled);
    if (ok && enabled && Platform.OS === 'android' && s.androidKeyboardAdded === false) {
      showAlert(
        t("还差一步启用系统键盘"),
        t("前往系统输入法设置勾选「TieZ 剪贴板」后即可切换使用。"),
        [
          { text: t("稍后"), style: 'cancel' },
          { text: t("前往引导"), onPress: () => navigation.navigate('KeyboardGuide') },
        ],
      );
    }
  };

  return (
    <SettingsPage largeTitle={t("设置")}>
      <Group title={t("同步")}>
        <Row icon="cloud" label={t("云端同步")} value={s.cloudSyncSummary} chevron onPress={() => navigation.navigate('CloudSync')} />
        <AppMenu
          title={t("上传方式")}
          alignRight
          onSelect={(id) => {
            triggerHaptic('selection');
            void s.updateField('pushStrategy', id as PushStrategy, { persist: true });
          }}
          actions={[
            { id: 'webdav', title: 'WebDAV', androidIcon: 'cloud', state: sync?.pushStrategy === 'webdav' ? 'on' : 'off' },
            { id: 'mqtt', title: 'MQTT', subtitle: t("更快"), androidIcon: 'zap', state: sync?.pushStrategy === 'mqtt' ? 'on' : 'off' },
          ]}
        >
          <Row icon="send" label={t("上传方式")} value={sync?.pushStrategy === 'mqtt' ? 'MQTT' : 'WebDAV'} chevron />
        </AppMenu>
        <Row
          icon="zap"
          label={t("启动时自动上传剪贴板")}
          right={
            <AppSwitch
              accessibilityLabel={t("启动时自动上传剪贴板")}
              value={!!sync?.autoPushOnLaunch}
              onValueChange={(value) => {
                triggerHaptic();
                void s.updateField('autoPushOnLaunch', value, { persist: true });
              }}
            />
          }
        />
        <Row
          icon="smartphone"
          label={t("电脑上显示的名称")}
          value={sync?.deviceName || t("未设置")}
          chevron
          onPress={() => navigation.navigate('DeviceName')}
        />
        {s.hasSavedE2eKey ? (
          <Row
            icon="lock"
            label={t("端到端加密")}
            value={s.e2eFingerprint ? t("已开启") : t("未开启")}
            chevron
            onPress={() => navigation.navigate('EncryptionSettings')}
          />
        ) : null}
      </Group>

      {keyboardClipboardAvailable ? (
        <Group title={t("键盘")} footer={Platform.OS === 'ios'
          ? t("开启「键盘自动拉取」后，键盘会用你的 WebDAV 配置联网获取记录，需要在系统设置里允许完全访问。")
          : undefined}>
          <Row
            icon="clipboard"
            label={t("键盘剪贴板历史")}
            right={
              <AppSwitch
                accessibilityLabel={t("键盘剪贴板历史")}
                value={s.keyboardHistoryEnabled === true}
                disabled={s.keyboardHistoryEnabled === null || keyboardBusy}
                onValueChange={(v) => void handleToggleKeyboardHistory(v)}
              />
            }
          />
          {s.keyboardHistoryEnabled ? (
            <Row
              icon="refresh-cw"
              label={t("键盘自动拉取")}
              right={
                <AppSwitch
                  accessibilityLabel={t("键盘自动拉取")}
                  value={s.keyboardAutoRefresh}
                  disabled={keyboardBusy}
                  onValueChange={(v) => void s.toggleKeyboardAutoRefresh(v)}
                />
              }
            />
          ) : null}
          {Platform.OS === 'android' && s.keyboardHistoryEnabled ? (
            <Row
              icon="corner-up-left"
              label={t("输入后自动切回原输入法")}
              right={
                <AppSwitch
                  accessibilityLabel={t("输入后自动切回原输入法")}
                  value={s.keyboardAutoSwitchBack}
                  disabled={keyboardBusy}
                  onValueChange={(v) => void s.toggleKeyboardAutoSwitchBack(v)}
                />
              }
            />
          ) : null}
          <Row
            icon="compass"
            label={t("添加键盘引导")}
            value={
              Platform.OS === 'android' && s.androidKeyboardAdded !== null
                ? s.androidKeyboardAdded
                  ? t("已启用")
                  : t("去开启")
                : undefined
            }
            chevron
            onPress={() => {
              triggerHaptic('light');
              navigation.navigate('KeyboardGuide');
            }}
          />
        </Group>
      ) : null}

      <Group title={t("通用")} footer={t("匿名使用统计每天最多发送一次随机编号、系统平台和版本号，不含剪贴板内容。关闭后不再发送。")}>
        <AppMenu
          title={t("语言")}
          alignRight
          actions={languages.map(item => ({ ...item, state: item.id === preference ? 'on' : 'off' }))}
          onSelect={id => {
            triggerHaptic('selection');
            selectLanguage(id);
          }}
        >
          <Row icon="globe" label={t("语言")} value={languages.find(item => item.id === preference)?.title} chevron />
        </AppMenu>
        <AppMenu
          title={t("外观")}
          alignRight
          onSelect={(id) => {
            triggerHaptic('selection');
            setThemeMode(id as (typeof THEME_OPTIONS)[number]['id']);
          }}
          actions={[
            { id: 'System', title: t("跟随系统"), androidIcon: 'smartphone', state: themeMode === 'System' ? 'on' : 'off' },
            { id: 'Light', title: t("浅色"), androidIcon: 'sun', state: themeMode === 'Light' ? 'on' : 'off' },
            { id: 'Dark', title: t("深色"), androidIcon: 'moon', state: themeMode === 'Dark' ? 'on' : 'off' },
          ]}
        >
          <Row icon="sun" label={t("外观")} value={THEME_OPTIONS.find((o) => o.id === themeMode)?.title} chevron />
        </AppMenu>
        <HapticSlider />
        <Row icon="trash-2" label={t("清理本地缓存")} value={s.cacheSizeLabel} onPress={s.clearCache} />
        <UsageStatsRow />
        {Platform.OS === 'ios' && (
          <Row icon="shield" label={t("隐私政策")} chevron onPress={() => navigation.navigate('Privacy')} />
        )}
        <Row
          icon="info"
          label={t("关于 TieZ")}
          value={`${packageJson.version}${RELEASE_CHANNEL === 'beta' ? ' Beta' : ''}`}
          chevron
          onPress={() => navigation.navigate('AboutSettings')}
        />
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hapticWrap: { paddingHorizontal: Space.rowX, paddingTop: 12, paddingBottom: 12, gap: 8 },
  hapticHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hapticIcon: { width: 22, textAlign: 'center' },
  hapticLabel: { flex: 1, fontSize: FontSize.body },
  hapticValue: { fontSize: 15 },
  hapticTrack: { flexDirection: 'row', height: 34, alignItems: 'center', marginLeft: 34 },
  hapticCell: { flex: 1, height: '100%', justifyContent: 'center', alignItems: 'center' },
  hapticBar: { height: 8, alignSelf: 'stretch', marginHorizontal: 2 },
  hapticBarStart: { borderTopLeftRadius: 4, borderBottomLeftRadius: 4 },
  hapticBarEnd: { borderTopRightRadius: 4, borderBottomRightRadius: 4 },
});

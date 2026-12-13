import { useRef, useEffect } from 'react';
import { Alert, Platform, Switch, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { MenuView } from '@react-native-menu/menu';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { FontSize, Space } from '../../theme/tokens';
import { keyboardClipboardAvailable } from '../../lib/keyboardClipboard';
import type { PushStrategy } from '../../lib/sync';
import { RELEASE_CHANNEL } from '../../lib/updateChecker';
import packageJson from '../../../package.json';
import { useRefreshCacheSizeOnFocus, useSettings } from './SettingsModel';
import { Group, Row, SettingsPage } from './ui';
import type { SettingsStackParamList } from './SettingsStack';

type Props = NativeStackScreenProps<SettingsStackParamList, 'SettingsHome'>;

const THEME_OPTIONS = [
  { id: 'System', title: '跟随系统' },
  { id: 'Light', title: '浅色' },
  { id: 'Dark', title: '深色' },
] as const;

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

  const valueText = hapticLevel === 0 ? '关' : `${hapticLevel} 档`;

  return (
    <View style={styles.hapticWrap}>
      <View style={styles.hapticHeader}>
        <Feather name="smartphone" size={18} color={colors.secondaryText} style={styles.hapticIcon} />
        <Text style={[styles.hapticLabel, { color: colors.text }]}>触感反馈</Text>
        <Text style={[styles.hapticValue, { color: colors.mutedText }]}>{valueText}</Text>
      </View>
      <View
        ref={trackRef}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="触感反馈强度"
        accessibilityValue={{ min: 0, max: 5, now: hapticLevel, text: hapticLevel === 0 ? '关闭' : `${hapticLevel} 档` }}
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
              <Text style={{ color: hapticLevel === 0 ? colors.text : colors.mutedText, fontSize: 13, fontWeight: '600' }}>关</Text>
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
  const { themeMode, setThemeMode, colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  useRefreshCacheSizeOnFocus();
  const sync = s.syncSettings;
  const menuTheme = isDark ? 'dark' : 'light';
  const keyboardBusy = s.isTogglingKeyboard || s.isSaving;

  const handleToggleKeyboardHistory = async (enabled: boolean) => {
    const ok = await s.toggleKeyboardHistory(enabled);
    if (ok && enabled && Platform.OS === 'android' && s.androidKeyboardAdded === false) {
      Alert.alert(
        '还差一步启用系统键盘',
        '前往系统输入法设置勾选「TieZ 剪贴板」后即可切换使用。',
        [
          { text: '稍后', style: 'cancel' },
          { text: '前往引导', onPress: () => navigation.navigate('KeyboardGuide') },
        ],
      );
    }
  };

  return (
    <SettingsPage>
      <Group title="同步">
        <Row icon="cloud" label="云端同步" value={s.cloudSyncSummary} chevron onPress={() => navigation.navigate('CloudSync')} />
        <MenuView
          shouldOpenOnLongPress={false}
          isAnchoredToRight
          themeVariant={menuTheme}
          title="推送方式"
          onPressAction={({ nativeEvent }) => {
            triggerHaptic('selection');
            void s.updateField('pushStrategy', nativeEvent.event as PushStrategy, { persist: true });
          }}
          actions={[
            { id: 'webdav', title: 'WebDAV', state: sync?.pushStrategy === 'webdav' ? 'on' : 'off' },
            { id: 'mqtt', title: 'MQTT', subtitle: '更快', state: sync?.pushStrategy === 'mqtt' ? 'on' : 'off' },
          ]}
        >
          <Row icon="send" label="推送方式" value={sync?.pushStrategy === 'mqtt' ? 'MQTT' : 'WebDAV'} chevron />
        </MenuView>
        <Row
          icon="zap"
          label="打开时自动上传"
          right={
            <Switch
              accessibilityLabel="打开时自动上传"
              value={!!sync?.autoPushOnLaunch}
              onValueChange={(value) => {
                triggerHaptic();
                void s.updateField('autoPushOnLaunch', value, { persist: true });
              }}
              trackColor={Platform.OS === 'android' ? { true: colors.accent, false: colors.fill } : undefined}
            />
          }
        />
        {s.hasSavedE2eKey ? (
          <Row
            icon="lock"
            label="端到端加密"
            value={s.e2eFingerprint ? '已开启' : '未开启'}
            chevron
            onPress={() => navigation.navigate('EncryptionSettings')}
          />
        ) : null}
      </Group>

      {keyboardClipboardAvailable ? (
        <Group title="键盘">
          <Row
            icon="clipboard"
            label="键盘剪贴板历史"
            right={
              <Switch
                accessibilityLabel="键盘剪贴板历史"
                value={s.keyboardHistoryEnabled === true}
                disabled={s.keyboardHistoryEnabled === null || keyboardBusy}
                onValueChange={(v) => void handleToggleKeyboardHistory(v)}
                trackColor={Platform.OS === 'android' ? { true: colors.accent, false: colors.fill } : undefined}
              />
            }
          />
          {s.keyboardHistoryEnabled ? (
            <Row
              icon="refresh-cw"
              label="键盘自动拉取"
              right={
                <Switch
                  accessibilityLabel="键盘自动拉取"
                  value={s.keyboardAutoRefresh}
                  disabled={keyboardBusy}
                  onValueChange={(v) => void s.toggleKeyboardAutoRefresh(v)}
                  trackColor={Platform.OS === 'android' ? { true: colors.accent, false: colors.fill } : undefined}
                />
              }
            />
          ) : null}
          {Platform.OS === 'android' && s.keyboardHistoryEnabled ? (
            <Row
              icon="corner-up-left"
              label="输入后自动切回原输入法"
              right={
                <Switch
                  accessibilityLabel="输入后自动切回原输入法"
                  value={s.keyboardAutoSwitchBack}
                  disabled={keyboardBusy}
                  onValueChange={(v) => void s.toggleKeyboardAutoSwitchBack(v)}
                  trackColor={{ true: colors.accent, false: colors.fill }}
                />
              }
            />
          ) : null}
          <Row
            icon="compass"
            label="添加键盘引导"
            value={
              Platform.OS === 'android' && s.androidKeyboardAdded !== null
                ? s.androidKeyboardAdded
                  ? '已启用'
                  : '去开启'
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

      <Group title="通用">
        <MenuView
          shouldOpenOnLongPress={false}
          isAnchoredToRight
          themeVariant={menuTheme}
          onPressAction={({ nativeEvent }) => {
            triggerHaptic('selection');
            setThemeMode(nativeEvent.event as (typeof THEME_OPTIONS)[number]['id']);
          }}
          actions={THEME_OPTIONS.map((o) => ({ id: o.id, title: o.title, state: themeMode === o.id ? 'on' : 'off' }))}
        >
          <Row icon="sun" label="外观" value={THEME_OPTIONS.find((o) => o.id === themeMode)?.title} chevron />
        </MenuView>
        <HapticSlider />
        <Row icon="trash-2" label="清理本地缓存" value={s.cacheSizeLabel} onPress={s.clearCache} />
        <Row
          icon="info"
          label="关于 TieZ"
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

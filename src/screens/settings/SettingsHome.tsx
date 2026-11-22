import { Platform, Switch } from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { keyboardClipboardAvailable } from '../../lib/keyboardClipboard';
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

const LIMIT_PRESETS = [5, 10, 20, 30, 50, 100];

export default function SettingsHome({ navigation }: Props) {
  const { themeMode, setThemeMode, colors, isDark } = useTheme();
  const { hapticLevel, triggerHaptic } = useHaptics();
  const s = useSettings();
  useRefreshCacheSizeOnFocus();
  const sync = s.syncSettings;
  const limit = sync?.recentLimit ?? 10;
  const limits = LIMIT_PRESETS.includes(limit) ? LIMIT_PRESETS : [...LIMIT_PRESETS, limit].sort((a, b) => a - b);
  const menuTheme = isDark ? 'dark' : 'light';

  return (
    <SettingsPage>
      <Group title="同步">
        <Row icon="cloud" label="云端同步" value={s.cloudSyncSummary} chevron onPress={() => navigation.navigate('CloudSync')} />
        <MenuView
          shouldOpenOnLongPress={false}
          isAnchoredToRight
          themeVariant={menuTheme}
          title="推送到电脑时使用"
          onPressAction={({ nativeEvent }) => {
            triggerHaptic('selection');
            void s.updateField('pushStrategy', nativeEvent.event, { persist: true });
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
      </Group>

      {keyboardClipboardAvailable ? (
        <Group title="键盘">
          <Row
            icon="clipboard"
            label="剪贴板键盘"
            value={s.keyboardHistoryEnabled ? '已开启' : '未开启'}
            chevron
            onPress={() => navigation.navigate('KeyboardSettings')}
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
        <Row
          icon="smartphone"
          label="触感反馈"
          value={hapticLevel === 0 ? '关' : `${hapticLevel} 档`}
          chevron
          onPress={() => navigation.navigate('HapticSettings')}
        />
        <MenuView
          shouldOpenOnLongPress={false}
          isAnchoredToRight
          themeVariant={menuTheme}
          title="记录页「最近」显示的条数"
          onPressAction={({ nativeEvent }) => {
            triggerHaptic('selection');
            if (sync) void s.persist({ ...sync, recentLimit: Number(nativeEvent.event) });
          }}
          actions={limits.map((n) => ({ id: String(n), title: `${n} 条`, state: n === limit ? 'on' : 'off' }))}
        >
          <Row icon="list" label="首页显示条数" value={String(limit)} chevron />
        </MenuView>
      </Group>

      <Group title="数据与安全">
        {s.hasSavedE2eKey ? (
          <Row
            icon="lock"
            label="端到端加密"
            value={s.e2eFingerprint ? '已开启' : '未开启'}
            chevron
            onPress={() => navigation.navigate('EncryptionSettings')}
          />
        ) : null}
        <Row icon="trash-2" label="清理本地缓存" value={s.cacheSizeLabel} onPress={s.clearCache} />
      </Group>

      <Group>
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

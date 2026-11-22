import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { DISABLED_OPACITY, FontSize, Radius } from '../theme/tokens';
import { isMqttConfigured, isWebDavConfigured, loadMobileSyncSettings, type MobileSyncSettings, type PushStrategy } from '../lib/sync';
import { loadStoredTransferConnection } from '../lib/transferConnection';
import { uploadTexts } from '../lib/upload';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Upload'>;

const STRATEGY_LABEL: Record<PushStrategy, string> = { webdav: 'WebDAV', mqtt: 'MQTT' };

/**
 * Upload sheet: a system sheet on iOS (formSheet) and a Material bottom
 * sheet on Android, both from the native stack.
 */
export default function UploadSheet({ navigation, route }: Props) {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(route.params?.text ?? '');
  const [settings, setSettings] = useState<MobileSyncSettings | null>(null);
  const [strategy, setStrategy] = useState<PushStrategy | null>(null);
  const [lanConnected, setLanConnected] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void loadMobileSyncSettings().then((s) => {
      setSettings(s);
      setStrategy(s.pushStrategy);
    });
    void loadStoredTransferConnection()
      .then((raw) => setLanConnected(Boolean(raw?.trim())))
      .catch(() => setLanConnected(false));
  }, []);

  const canSend = text.trim().length > 0 && !sending;
  const routeLabel = strategy ? `${STRATEGY_LABEL[strategy]}${lanConnected ? ' + 电脑' : ''}` : '—';

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await uploadTexts([text.trim()], { strategy: strategy ?? undefined });
      triggerHaptic('success');
      navigation.goBack();
    } catch (error) {
      Alert.alert('上传失败', error instanceof Error ? error.message : '上传失败');
    } finally {
      setSending(false);
    }
  };

  const optionRow = (label: string, value: string, opts: { disabled?: boolean; chevron?: boolean; first?: boolean } = {}) => (
    <View
      style={[
        styles.option,
        !opts.first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
        opts.disabled && { opacity: DISABLED_OPACITY },
      ]}
    >
      <Text style={[styles.optionLabel, { color: colors.text }]}>{label}</Text>
      <View style={styles.optionValue}>
        <Text style={[styles.optionValueText, { color: colors.mutedText }]}>{value}</Text>
        {opts.chevron ? <Feather name="chevron-right" size={16} color={colors.mutedText} /> : null}
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.panel, paddingBottom: Platform.OS === 'ios' ? 16 : Math.max(insets.bottom, 16) }]}>
      <View style={styles.titleRow}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} accessibilityRole="button">
          <Text style={[styles.cancel, { color: colors.text }]}>取消</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>上传</Text>
        <Text style={[styles.cancel, styles.hidden]}>取消</Text>
      </View>

      {/* A plain View: inside a formSheet, react-native-screens takes over the
          first ScrollView for sheet scrolling, which misplaces it here. */}
      <View style={styles.scroll}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="输入或粘贴要上传的文字"
          placeholderTextColor={colors.mutedText}
          multiline
          autoFocus={!route.params?.text}
          style={[styles.input, { color: colors.text, backgroundColor: colors.fill }]}
          accessibilityLabel="要上传的文字"
        />

        {/* TODO: images and files need a sync format for blobs from the phone;
            the current push only sends text. Use 互传 for them for now. */}
        <View style={styles.attachRow}>
          {['图片', '文件'].map((label) => (
            <View
              key={label}
              accessibilityState={{ disabled: true }}
              style={[styles.attach, { backgroundColor: colors.fill, opacity: DISABLED_OPACITY }]}
            >
              <Feather name="plus" size={16} color={colors.text} />
              <Text style={[styles.attachText, { color: colors.text }]}>{label}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.hint, { color: colors.mutedText }]}>图片和文件暂时请用「互传」发送。</Text>

        <View style={[styles.options, { backgroundColor: colors.background }]}>
          {/* TODO: tags and notes are not part of what the phone sends yet. */}
          {optionRow('标签', '暂不支持', { disabled: true, first: true })}
          {optionRow('备注', '暂不支持', { disabled: true })}
          <MenuView
            shouldOpenOnLongPress={false}
            isAnchoredToRight
            onPressAction={({ nativeEvent }) => setStrategy(nativeEvent.event as PushStrategy)}
            actions={(['webdav', 'mqtt'] as PushStrategy[]).map((key) => {
              const configured = settings ? (key === 'webdav' ? isWebDavConfigured(settings) : isMqttConfigured(settings)) : false;
              return {
                id: key,
                title: STRATEGY_LABEL[key],
                subtitle: configured ? undefined : '未配置',
                state: strategy === key ? 'on' : 'off',
                attributes: { disabled: !configured },
              };
            })}
          >
            {optionRow('发送方式', routeLabel, { chevron: true })}
          </MenuView>
        </View>
        {lanConnected ? (
          <Text style={[styles.hint, { color: colors.mutedText }]}>已连接电脑时，会同时直接发到电脑。</Text>
        ) : null}
      </View>

      <Pressable
        onPress={send}
        disabled={!canSend}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: colors.accent, opacity: canSend ? 1 : DISABLED_OPACITY },
          pressed && Platform.OS === 'ios' && { transform: [{ scale: 0.98 }] },
        ]}
      >
        {sending ? (
          <ActivityIndicator color={colors.onAccent} />
        ) : (
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>上传</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingTop: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  cancel: { fontSize: 17 },
  hidden: { opacity: 0 },
  title: { fontSize: 17, fontWeight: '600' },
  scroll: { gap: 12, paddingBottom: 12 },
  input: {
    minHeight: 150,
    maxHeight: 260,
    borderRadius: Radius.list,
    padding: 12,
    fontSize: FontSize.body,
    lineHeight: 22,
    textAlignVertical: 'top',
  },
  attachRow: { flexDirection: 'row', gap: 8 },
  attach: {
    flex: 1,
    height: 40,
    borderRadius: Radius.list,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  attachText: { fontSize: 15 },
  hint: { fontSize: FontSize.secondary, marginTop: -4, marginLeft: 4 },
  options: { borderRadius: Radius.list, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12 },
  optionLabel: { fontSize: 15 },
  optionValue: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  optionValueText: { fontSize: 15 },
  primary: { height: 50, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { fontSize: 17, fontWeight: '600' },
});

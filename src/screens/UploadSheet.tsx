import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import AppMenu from '../components/AppMenu';
import { showAlert } from '../components/AppDialog';
import { DISABLED_OPACITY, FontSize, Radius } from '../theme/tokens';
import { isMqttConfigured, isWebDavConfigured, loadMobileSyncSettings, type MobileSyncSettings, type PushStrategy } from '../lib/sync';
import { loadStoredTransferConnection } from '../lib/transferConnection';
import { uploadTexts } from '../lib/upload';
import { emitToast } from '../components/Toast';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Upload'>;

const STRATEGY_LABEL: Record<PushStrategy, string> = { webdav: 'WebDAV', mqtt: 'MQTT' };

/**
 * Upload sheet: a system sheet on iOS (formSheet) and a Material bottom
 * sheet on Android, both from the native stack.
 */
export default function UploadSheet({ navigation, route }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(route.params?.text ?? '');
  const [settings, setSettings] = useState<MobileSyncSettings | null>(null);
  const [strategy, setStrategy] = useState<PushStrategy | null>(null);
  const [lanConnected, setLanConnected] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadMobileSyncSettings().then((s) => {
      if (cancelled) return;
      setSettings(s);
      setStrategy(s.pushStrategy);
    });
    void loadStoredTransferConnection()
      .then((raw) => {
        if (!cancelled) setLanConnected(Boolean(raw?.trim()));
      })
      .catch(() => {
        if (!cancelled) setLanConnected(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasCloudRoute = settings ? (isWebDavConfigured(settings) || isMqttConfigured(settings)) : true;
  const canSend = text.trim().length > 0 && !sending && (hasCloudRoute || lanConnected);
  const routeLabel = strategy ? `${STRATEGY_LABEL[strategy]}${lanConnected ? t(" + 电脑") : ''}` : '—';

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await uploadTexts([text.trim()], { strategy: strategy ?? undefined });
      triggerHaptic('success');
      navigation.goBack();
      emitToast(t("已上传"));
    } catch (error) {
      showAlert(t("上传失败"), error instanceof Error ? error.message : t("上传失败"));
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
          <Text style={[styles.cancel, { color: colors.text }]}>{t("取消")}</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>{t("上传")}</Text>
        <Text style={[styles.cancel, styles.hidden]}>{t("取消")}</Text>
      </View>

      {/* A plain View: inside a formSheet, react-native-screens takes over the
          first ScrollView for sheet scrolling, which misplaces it here. */}
      <View style={styles.scroll}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t("输入或粘贴要上传的文字")}
          placeholderTextColor={colors.mutedText}
          multiline
          autoFocus={!route.params?.text}
          style={[styles.input, { color: colors.text, backgroundColor: colors.fill }]}
          accessibilityLabel={t("要上传的文字")}
        />

        {/* TODO: add 图片 / 文件 / 标签 / 备注 here once the phone's push can
            carry them (it sends text only); hidden until then rather than
            shown disabled. */}
        <View style={[styles.options, { backgroundColor: colors.background }]}>
          <AppMenu
            title={t("发送方式")}
            alignRight
            onSelect={(id) => setStrategy(id as PushStrategy)}
            actions={(['webdav', 'mqtt'] as PushStrategy[]).map((key) => {
              const configured = settings ? (key === 'webdav' ? isWebDavConfigured(settings) : isMqttConfigured(settings)) : false;
              return {
                id: key,
                title: STRATEGY_LABEL[key],
                subtitle: configured ? undefined : t("未配置"),
                androidIcon: key === 'mqtt' ? 'zap' : 'cloud',
                state: strategy === key ? 'on' : 'off',
                disabled: !configured,
              };
            })}
          >
            {optionRow(t("发送方式"), routeLabel, { chevron: true, first: true })}
          </AppMenu>
        </View>
        {lanConnected ? (
          <Text style={[styles.hint, { color: colors.mutedText }]}>{t("已连接电脑时，会同时直接发到电脑。")}</Text>
        ) : null}
      </View>

      <Pressable
        onPress={send}
        disabled={!canSend}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: colors.accent, opacity: canSend ? 1 : DISABLED_OPACITY },
          pressed && { transform: [{ scale: 0.98 }] },
        ]}
      >
        {sending ? (
          <ActivityIndicator color={colors.onAccent} />
        ) : (
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>{t("上传")}</Text>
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
  hint: { fontSize: FontSize.secondary, marginTop: -4, marginLeft: 4 },
  options: { borderRadius: Radius.list, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12 },
  optionLabel: { fontSize: 15 },
  optionValue: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  optionValueText: { fontSize: 15 },
  primary: { height: 50, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { fontSize: 17, fontWeight: '600' },
});

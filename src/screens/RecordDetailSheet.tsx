import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { DISABLED_OPACITY, FontSize, monospace, Radius } from '../theme/tokens';
import { formatRelativeTime } from '../lib/sync';
import { isImageUri, RECORD_FILTERS, sourceLabel, uniqueTags, uploadLabel } from '../lib/records';
import { copyRecordContent, RecordActionError, saveRecordImage } from '../lib/recordActions';
import { emitToast } from '../components/Toast';
import { showAlert } from '../components/AppDialog';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'RecordDetail'>;

/**
 * Full content of one record (long-press in 记录). Uses `fitToContents` so
 * short items wrap tightly without giant empty space below, while long text or
 * code scrolls smoothly inside a bounded area with pinned bottom actions.
 */
export default function RecordDetailSheet({ navigation, route }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [busyAction, setBusyAction] = useState<'copy' | 'save' | null>(null);
  const record = route.params?.record;

  if (!record) {
    return (
      <View style={[styles.emptyFallback, { backgroundColor: colors.panel }]}>
        <Text style={[styles.body, { color: colors.secondaryText }]}>{t("记录不存在或已关闭")}</Text>
      </View>
    );
  }

  const kindLabel = RECORD_FILTERS.find((f) => f.key === record.kind)?.label ?? '';
  const hasImage = record.kind === 'image' && isImageUri(record.content);
  const isEmptyRichText = record.kind === 'rich' && !record.content.trim();
  const tags = uniqueTags(record.tags);
  const maxContentHeight = Math.max(180, Math.round(windowHeight * 0.56));
  const bottomPad = Platform.OS === 'ios' ? 20 : Math.max(insets.bottom, 16) + 8;

  const copy = async () => {
    if (busyAction) return;
    setBusyAction('copy');
    try {
      if (!(await copyRecordContent(record))) {
        showAlert(
          t("暂不可复制"),
          isEmptyRichText
            ? t("这条带格式内容不含纯文本，请在电脑端查看或通过键盘粘贴。")
            : t("这张图片还没有同步完整。"),
        );
        return;
      }
      triggerHaptic('success');
      navigation.goBack();
      emitToast(t("已复制"));
    } catch (error) {
      showAlert(t("复制失败"), error instanceof Error ? error.message : t("复制失败"));
    } finally {
      setBusyAction(null);
    }
  };

  const save = async () => {
    if (busyAction) return;
    setBusyAction('save');
    try {
      await saveRecordImage(record);
      triggerHaptic('success');
      navigation.goBack();
      emitToast(t("已保存到相册"));
    } catch (error) {
      if (error instanceof RecordActionError) showAlert(error.title, error.message);
      else showAlert(t("保存失败"), error instanceof Error ? error.message : t("保存图片失败"));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    // collapsable={false}: if this View is flattened, the ScrollView becomes a
    // direct child of the formSheet, and react-native-screens then moves it to
    // the sheet's top-left corner, over the meta line and past the padding.
    <View
      collapsable={false}
      style={[styles.container, { backgroundColor: colors.panel, paddingBottom: bottomPad }]}
    >
      <Text style={[styles.meta, { color: colors.mutedText }]}>
        {kindLabel} · {sourceLabel(record.source_app)} · {formatRelativeTime(record.timestamp)}
        {record.is_pinned ? t(" · 已固定") : ''}
        {record.isLocal ? (
          <Text style={record.upload === 'failed' ? { color: colors.danger } : undefined}>{uploadLabel(record)}</Text>
        ) : null}
      </Text>

      <ScrollView
        style={[styles.content, { maxHeight: maxContentHeight }]}
        contentContainerStyle={styles.contentInner}
        bounces={false}
        showsVerticalScrollIndicator
      >
        {hasImage ? (
          <Image source={{ uri: record.content }} style={[styles.image, { backgroundColor: colors.fill }]} resizeMode="contain" />
        ) : record.kind === 'image' ? (
          <Text style={[styles.body, { color: colors.secondaryText }]}>{t("图片还没有同步完整，暂时无法预览。")}</Text>
        ) : isEmptyRichText ? (
          <Text style={[styles.body, { color: colors.secondaryText }]}>{t("这条带格式内容不含纯文本，请在电脑端查看或通过键盘粘贴。")}</Text>
        ) : (
          <Text selectable style={[styles.body, { color: colors.text }, record.kind === 'code' && styles.code]}>
            {record.content}
          </Text>
        )}
        {tags.length > 0 ? (
          <Text style={[styles.tags, { color: colors.secondaryText }]}>{tags.map((t) => `#${t}`).join('  ')}</Text>
        ) : null}
      </ScrollView>

      <View style={styles.actions}>
        {record.kind === 'image' ? (
          <Pressable
            onPress={() => void save()}
            disabled={busyAction !== null}
            accessibilityRole="button"
            android_ripple={{ color: colors.fill }}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.fill, opacity: busyAction !== null ? DISABLED_OPACITY : 1 },
              pressed && styles.pressed,
            ]}
          >
            {busyAction === 'save' ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.text }]}>{t("保存到相册")}</Text>
            )}
          </Pressable>
        ) : null}
        {isEmptyRichText ? (
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            android_ripple={{ color: colors.fill }}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.fill },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.buttonText, { color: colors.text }]}>{t("关闭")}</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void copy()}
            disabled={busyAction !== null}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.accent, opacity: busyAction !== null ? DISABLED_OPACITY : 1 },
              pressed && styles.pressed,
            ]}
          >
            {busyAction === 'copy' ? (
              <ActivityIndicator size="small" color={colors.onAccent} />
            ) : (
              <Text style={[styles.buttonText, styles.primaryText, { color: colors.onAccent }]}>{t("复制")}</Text>
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyFallback: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  container: { paddingHorizontal: 20, paddingTop: 22 },
  meta: { fontSize: FontSize.min, marginBottom: 10 },
  // Full sheet width, so the scroll indicator sits beside the text, not on it.
  content: { marginHorizontal: -20 },
  contentInner: { paddingHorizontal: 20, paddingBottom: 4 },
  body: { fontSize: FontSize.body, lineHeight: 23 },
  code: { fontFamily: monospace, fontSize: FontSize.code, lineHeight: 20 },
  image: { width: '100%', height: 240, borderRadius: Radius.list },
  tags: { fontSize: FontSize.secondary, marginTop: 10 },
  actions: { flexDirection: 'row', gap: 10, paddingTop: 16 },
  button: { flex: 1, height: 48, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: FontSize.body, fontWeight: '500' },
  primaryText: { fontWeight: '600' },
  pressed: { transform: [{ scale: 0.98 }] },
});

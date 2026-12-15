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
import { isImageUri, RECORD_FILTERS, sourceLabel, uniqueTags } from '../lib/records';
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
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [busyAction, setBusyAction] = useState<'copy' | 'save' | null>(null);
  const record = route.params?.record;

  if (!record) {
    return (
      <View style={[styles.emptyFallback, { backgroundColor: colors.panel }]}>
        <Text style={[styles.body, { color: colors.secondaryText }]}>记录不存在或已关闭</Text>
      </View>
    );
  }

  const kindLabel = RECORD_FILTERS.find((f) => f.key === record.kind)?.label ?? '';
  const hasImage = record.kind === 'image' && isImageUri(record.content);
  const tags = uniqueTags(record.tags);
  const maxContentHeight = Math.max(180, Math.round(windowHeight * 0.56));
  const bottomPad = Platform.OS === 'ios' ? 20 : Math.max(insets.bottom, 16) + 8;

  const copy = async () => {
    if (busyAction) return;
    setBusyAction('copy');
    try {
      if (!(await copyRecordContent(record))) {
        showAlert('暂不可复制', '这张图片还没有同步完整。');
        return;
      }
      triggerHaptic('success');
      navigation.goBack();
      emitToast('已复制');
    } catch (error) {
      showAlert('复制失败', error instanceof Error ? error.message : '复制失败');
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
      emitToast('已保存到相册');
    } catch (error) {
      if (error instanceof RecordActionError) showAlert(error.title, error.message);
      else showAlert('保存失败', error instanceof Error ? error.message : '保存图片失败');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.panel, paddingBottom: bottomPad }]}>
      <Text style={[styles.meta, { color: colors.mutedText }]}>
        {kindLabel} · {sourceLabel(record.source_app)} · {formatRelativeTime(record.timestamp)}
        {record.is_pinned ? ' · 已固定' : ''}
      </Text>

      <ScrollView
        style={{ maxHeight: maxContentHeight }}
        contentContainerStyle={styles.contentInner}
        bounces={false}
        showsVerticalScrollIndicator
      >
        {hasImage ? (
          <Image source={{ uri: record.content }} style={[styles.image, { backgroundColor: colors.fill }]} resizeMode="contain" />
        ) : record.kind === 'image' ? (
          <Text style={[styles.body, { color: colors.secondaryText }]}>图片还没有同步完整，暂时无法预览。</Text>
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
              <Text style={[styles.buttonText, { color: colors.text }]}>保存到相册</Text>
            )}
          </Pressable>
        ) : null}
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
            <Text style={[styles.buttonText, styles.primaryText, { color: colors.onAccent }]}>复制</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyFallback: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  container: { paddingHorizontal: 20, paddingTop: 22 },
  meta: { fontSize: FontSize.min, marginBottom: 10 },
  contentInner: { paddingBottom: 4 },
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

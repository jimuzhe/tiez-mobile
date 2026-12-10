import { useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { DISABLED_OPACITY, FontSize, monospace, Radius } from '../theme/tokens';
import { formatRelativeTime } from '../lib/sync';
import { isImageUri, RECORD_FILTERS, sourceLabel, uniqueTags } from '../lib/records';
import { copyRecordContent, RecordActionError, saveRecordImage } from '../lib/recordActions';
import { emitToast } from '../components/Toast';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'RecordDetail'>;

/**
 * Full content of one record (long-press in 记录). Presented by the native
 * stack as a system sheet on iOS and a Material bottom sheet on Android, so
 * dimming and motion come from the system.
 */
export default function RecordDetailSheet({ navigation, route }: Props) {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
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

  const copy = async () => {
    if (busyAction) return;
    setBusyAction('copy');
    try {
      if (!(await copyRecordContent(record))) {
        Alert.alert('暂不可复制', '这张图片还没有同步完整。');
        return;
      }
      triggerHaptic('success');
      navigation.goBack();
      emitToast('已复制');
    } catch (error) {
      Alert.alert('复制失败', error instanceof Error ? error.message : '复制失败');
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
      if (error instanceof RecordActionError) Alert.alert(error.title, error.message);
      else Alert.alert('保存失败', error instanceof Error ? error.message : '保存图片失败');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    // The scroll view is the sheet's root: the native sheet sizes it to the
    // current detent, so long text scrolls inside the sheet.
    <ScrollView style={{ backgroundColor: colors.panel }} contentContainerStyle={styles.container}>
      <Text style={[styles.meta, { color: colors.mutedText }]}>
        {kindLabel} · {sourceLabel(record.source_app)} · {formatRelativeTime(record.timestamp)}
        {record.is_pinned ? ' · 已固定' : ''}
      </Text>
      <View style={styles.contentInner}>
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
      </View>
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
              pressed && Platform.OS === 'ios' && styles.pressed,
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
            pressed && Platform.OS === 'ios' && styles.pressed,
          ]}
        >
          {busyAction === 'copy' ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Text style={[styles.buttonText, styles.primaryText, { color: colors.onAccent }]}>复制</Text>
          )}
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  emptyFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  container: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 32 },
  meta: { fontSize: FontSize.min, marginBottom: 10 },
  contentInner: { paddingBottom: 12 },
  body: { fontSize: FontSize.body, lineHeight: 23 },
  code: { fontFamily: monospace, fontSize: FontSize.code, lineHeight: 20 },
  image: { width: '100%', height: 280, borderRadius: Radius.list },
  tags: { fontSize: FontSize.secondary, marginTop: 12 },
  actions: { flexDirection: 'row', gap: 10, paddingTop: 12 },
  button: { flex: 1, height: 48, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: FontSize.body, fontWeight: '500' },
  primaryText: { fontWeight: '600' },
  pressed: { transform: [{ scale: 0.98 }] },
});

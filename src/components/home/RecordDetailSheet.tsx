import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import { formatRelativeTime } from '../../lib/sync';
import { isImageUri, RECORD_FILTERS, sourceLabel, uniqueTags, type HomeRecord } from '../../lib/records';

type Props = {
  record: HomeRecord | null;
  onClose: () => void;
  onCopy: (record: HomeRecord) => void;
  onSaveImage: (record: HomeRecord) => void;
};

/** Full content of one record, opened with a long press. */
export default function RecordDetailSheet({ record, onClose, onCopy, onSaveImage }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const visible = record !== null;
  const kindLabel = record ? RECORD_FILTERS.find((f) => f.key === record.kind)?.label ?? '' : '';
  const hasImage = record?.kind === 'image' && isImageUri(record.content);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} accessibilityLabel="关闭" />
      {record ? (
        <View style={[styles.sheet, { backgroundColor: colors.panel, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={[styles.grabber, { backgroundColor: colors.line }]} />
          <Text style={[styles.meta, { color: colors.mutedText }]}>
            {kindLabel} · {sourceLabel(record.source_app)} · {formatRelativeTime(record.timestamp)}
            {record.is_pinned ? ' · 已固定' : ''}
          </Text>
          <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 4 }}>
            {hasImage ? (
              <Image source={{ uri: record.content }} style={[styles.image, { backgroundColor: colors.fill }]} resizeMode="contain" />
            ) : record.kind === 'image' ? (
              <Text style={[styles.body, { color: colors.secondaryText }]}>图片还没有同步完整，暂时无法预览。</Text>
            ) : (
              <Text selectable style={[styles.body, { color: colors.text }, record.kind === 'code' && styles.code]}>
                {record.content}
              </Text>
            )}
          </ScrollView>
          {uniqueTags(record.tags).length > 0 ? (
            <View style={styles.tags}>
              {uniqueTags(record.tags).map((tag) => (
                <View key={tag} style={[styles.tag, { backgroundColor: colors.fill }]}>
                  <Text style={[styles.tagText, { color: colors.secondaryText }]}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.actions}>
            {record.kind === 'image' ? (
              <Pressable
                onPress={() => onSaveImage(record)}
                style={({ pressed }) => [styles.secondaryBtn, { backgroundColor: colors.fill, }, pressed && { transform: [{ scale: 0.98 }] }]}
              >
                <Text style={[styles.secondaryText, { color: colors.text }]}>保存到相册</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => onCopy(record)}
              style={({ pressed }) => [styles.primaryBtn, { backgroundColor: colors.accent, }, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <Text style={[styles.primaryText, { color: colors.onAccent }]}>复制</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '80%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginBottom: 12 },
  meta: { fontSize: FontSize.min, marginBottom: 10 },
  content: { flexGrow: 0 },
  body: { fontSize: FontSize.body, lineHeight: 23 },
  code: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 13, lineHeight: 19 },
  image: { width: '100%', height: 260, borderRadius: Radius.list },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill },
  tagText: { fontSize: FontSize.min, fontWeight: '500' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  primaryBtn: { flex: 1, height: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: FontSize.body, fontWeight: '600' },
  secondaryBtn: { flex: 1, height: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: FontSize.body, fontWeight: '500' },
});

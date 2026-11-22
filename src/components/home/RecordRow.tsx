import { memo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import { formatRelativeTime } from '../../lib/sync';
import { displayText, isImageUri, sourceLabel, uniqueTags, type HomeRecord, type RecordKind } from '../../lib/records';

const KIND_ICON: Record<RecordKind, keyof typeof Feather.glyphMap> = {
  text: 'file-text',
  image: 'image',
  link: 'link',
  code: 'code',
  rich: 'type',
};

type Props = {
  record: HomeRecord;
  isFirst: boolean;
  isLast: boolean;
  activeTag: string | null;
  onPress: (record: HomeRecord) => void;
  onLongPress: (record: HomeRecord) => void;
  onTagPress: (tag: string) => void;
};

function RecordRow({ record, isFirst, isLast, activeTag, onPress, onLongPress, onTagPress }: Props) {
  const { colors } = useTheme();
  const showThumb = record.kind === 'image' && isImageUri(record.content);
  const tags = uniqueTags(record.tags);
  const meta = `${sourceLabel(record.source_app)} · ${formatRelativeTime(record.timestamp)}`;

  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.panel, borderColor: colors.line },
        isFirst && styles.first,
        isLast && styles.last,
      ]}
    >
      <Pressable
        onPress={() => onPress(record)}
        onLongPress={() => onLongPress(record)}
        delayLongPress={350}
        accessibilityRole="button"
        accessibilityHint="轻点复制，长按查看详情"
        style={({ pressed }) => [
          styles.row,
          !isFirst && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
          pressed && { backgroundColor: colors.chip },
        ]}
      >
        {showThumb ? (
          <Image source={{ uri: record.content }} style={[styles.thumb, { backgroundColor: colors.chip }]} resizeMode="cover" />
        ) : (
          <View style={[styles.icon, { backgroundColor: colors.chip }]}>
            <Feather name={KIND_ICON[record.kind]} size={14} color={colors.secondaryText} />
          </View>
        )}
        <View style={styles.body}>
          <Text style={[styles.text, { color: colors.text }]} numberOfLines={2}>
            {displayText(record)}
          </Text>
          <View style={styles.meta}>
            {record.is_pinned ? (
              <View style={styles.pin}>
                <View style={[styles.pinDot, { backgroundColor: colors.accent }]} />
                <Text style={[styles.metaText, { color: colors.accent }]}>固定</Text>
              </View>
            ) : null}
            {record.kind === 'image' ? <Text style={[styles.metaText, { color: colors.mutedText }]}>图片</Text> : null}
            {tags.map((tag) => (
              <Pressable
                key={tag}
                onPress={() => onTagPress(tag)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={`只看标签 ${tag}`}
                style={[
                  styles.tag,
                  { backgroundColor: activeTag === tag ? colors.accent : colors.accentSoft },
                ]}
              >
                <Text style={[styles.tagText, { color: activeTag === tag ? colors.onAccent : colors.accent }]}>{tag}</Text>
              </Pressable>
            ))}
            <Text style={[styles.metaText, styles.metaFlex, { color: colors.mutedText }]} numberOfLines={1}>
              {meta}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

export default memo(RecordRow);

const styles = StyleSheet.create({
  group: {
    marginHorizontal: 16,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden',
  },
  first: {
    borderTopWidth: 1,
    borderTopLeftRadius: Radius.card,
    borderTopRightRadius: Radius.card,
  },
  last: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: Radius.card,
    borderBottomRightRadius: Radius.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  icon: {
    width: 28,
    height: 28,
    borderRadius: Radius.icon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: { width: 44, height: 44, borderRadius: Radius.icon },
  body: { flex: 1, minWidth: 0 },
  text: { fontSize: FontSize.body, lineHeight: 20 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  metaText: { fontSize: FontSize.caption },
  metaFlex: { flexShrink: 1 },
  pin: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  pinDot: { width: 5, height: 5, borderRadius: 3 },
  tag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.pill },
  tagText: { fontSize: FontSize.tag, fontWeight: '500' },
});

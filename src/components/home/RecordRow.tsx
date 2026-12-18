import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { memo } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, monospace, Radius, Space } from '../../theme/tokens';
import { useRelativeTime } from '../RelativeTime';
import { displayText, isImageUri, sourceLabel, uniqueTags, type HomeRecord } from '../../lib/records';

type Props = {
  record: HomeRecord;
  isFirst: boolean;
  isLast: boolean;
  activeTag: string | null;
  onPress: (record: HomeRecord) => void;
  onLongPress: (record: HomeRecord) => void;
  onTagPress: (tag: string) => void;
};

/** One row of an inset grouped list: content, then "来源 · 时间 · #标签". */
function RecordRow({ record, isFirst, isLast, activeTag, onPress, onLongPress, onTagPress }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const relativeTime = useRelativeTime(record.timestamp);
  const showThumb = record.kind === 'image' && isImageUri(record.content);
  const tags = uniqueTags(record.tags);

  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.panel },
        isFirst && styles.first,
        isLast && styles.last,
      ]}
    >
      <Pressable
        onPress={() => onPress(record)}
        onLongPress={() => onLongPress(record)}
        delayLongPress={350}
        android_ripple={{ color: colors.fill }}
        accessibilityRole="button"
        accessibilityHint={t("轻点复制，长按查看详情")}
        style={({ pressed }) => [styles.row, pressed && Platform.OS === 'ios' && { backgroundColor: colors.fill }]}
      >
        <View style={[styles.inner, !isFirst && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
          <View style={styles.body}>
            <Text
              style={[styles.text, { color: colors.text }, record.kind === 'code' && styles.code]}
              numberOfLines={2}
            >
              {displayText(record)}
            </Text>
            <Text style={[styles.meta, { color: colors.mutedText }]} numberOfLines={1}>
              {sourceLabel(record.source_app)} · {relativeTime}
              {tags.map((tag) => (
                <Text
                  key={tag}
                  onPress={() => onTagPress(tag)}
                  accessibilityRole="button"
                  accessibilityLabel={t("只看标签 {0}", tag)}
                  style={activeTag === tag ? { color: colors.text, fontWeight: '600' } : undefined}
                >
                  {` · #${tag}`}
                </Text>
              ))}
            </Text>
          </View>
          {showThumb ? (
            <Image source={{ uri: record.content }} style={[styles.thumb, { backgroundColor: colors.fill }]} resizeMode="cover" />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

export default memo(RecordRow);

const CARD_RADIUS = Platform.OS === 'android' ? 16 : Radius.list;

const styles = StyleSheet.create({
  group: { marginHorizontal: Space.page, overflow: 'hidden' },
  first: { borderTopLeftRadius: CARD_RADIUS, borderTopRightRadius: CARD_RADIUS },
  last: { borderBottomLeftRadius: CARD_RADIUS, borderBottomRightRadius: CARD_RADIUS },
  row: { paddingLeft: Space.rowX },
  // The separator starts at the text, like system inset grouped lists.
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: Space.rowY,
    paddingRight: Space.rowX,
  },
  body: { flex: 1, minWidth: 0 },
  text: { fontSize: FontSize.body, lineHeight: 21 },
  code: { fontFamily: monospace, fontSize: FontSize.code, lineHeight: 19 },
  meta: { fontSize: FontSize.secondary, marginTop: 3 },
  thumb: { width: 48, height: 48, borderRadius: Radius.thumb },
});

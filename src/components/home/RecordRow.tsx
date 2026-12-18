import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { memo, useRef } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, monospace, Radius, Space } from '../../theme/tokens';
import { useRelativeTime } from '../RelativeTime';
import { displayText, isImageUri, sourceLabel, uniqueTags, uploadLabel, type HomeRecord } from '../../lib/records';

export type RowAction = 'delete' | 'pin' | 'unpin' | 'retry';

type Props = {
  record: HomeRecord;
  isFirst: boolean;
  isLast: boolean;
  activeTag: string | null;
  onPress: (record: HomeRecord) => void;
  onLongPress: (record: HomeRecord) => void;
  onTagPress: (tag: string) => void;
  onAction: (record: HomeRecord, action: RowAction) => void;
};

/**
 * Swipe right for the leading action, left for the trailing one. Records
 * uploaded from this phone: retry (if it failed) and delete here only.
 * WebDAV records: pin or unpin, and delete, on every device.
 */
function rowActions(record: HomeRecord): { leading?: RowAction; trailing?: RowAction } {
  if (record.isLocal) return { leading: record.upload === 'failed' ? 'retry' : undefined, trailing: 'delete' };
  if (!record.sync_key) return {};
  return { leading: record.is_pinned ? 'unpin' : 'pin', trailing: 'delete' };
}

function actionLabel(action: RowAction) {
  switch (action) {
    case 'delete': return t("删除");
    case 'pin': return t("固定");
    case 'unpin': return t("取消固定");
    case 'retry': return t("重试");
  }
}

// Only one row stays open; opening another closes it.
let openRow: Swipeable | null = null;

/** One row of an inset grouped list: content, then "来源 · 时间 · 上传状态 · #标签". */
function RecordRow({ record, isFirst, isLast, activeTag, onPress, onLongPress, onTagPress, onAction }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const relativeTime = useRelativeTime(record.timestamp);
  const showThumb = record.kind === 'image' && isImageUri(record.content);
  const tags = uniqueTags(record.tags);
  const failed = record.upload === 'failed';
  const swipeRef = useRef<Swipeable>(null);
  const { leading, trailing } = rowActions(record);
  const available = [leading, trailing].filter((a): a is RowAction => Boolean(a));

  const actionColor = (action: RowAction) =>
    action === 'delete' ? colors.danger : action === 'retry' ? colors.accent : colors.warning;
  const renderAction = (action: RowAction) => () => (
    <Pressable
      onPress={() => {
        swipeRef.current?.close();
        onAction(record, action);
      }}
      accessibilityRole="button"
      style={[styles.action, { backgroundColor: actionColor(action) }]}
    >
      <Text style={[styles.actionText, { color: colors.onAccent }]} numberOfLines={1}>{actionLabel(action)}</Text>
    </Pressable>
  );

  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.panel },
        isFirst && styles.first,
        isLast && styles.last,
      ]}
    >
      <Swipeable
        ref={swipeRef}
        enabled={available.length > 0}
        renderLeftActions={leading ? renderAction(leading) : undefined}
        renderRightActions={trailing ? renderAction(trailing) : undefined}
        friction={2}
        leftThreshold={40}
        rightThreshold={40}
        overshootLeft={false}
        overshootRight={false}
        onSwipeableWillOpen={() => {
          if (openRow && openRow !== swipeRef.current) openRow.close();
          openRow = swipeRef.current;
        }}
      >
        {/* The gesture-handler Pressable yields to the swipe, so a swipe doesn't also count as a tap. */}
        <GesturePressable
          onPress={() => onPress(record)}
          onLongPress={() => onLongPress(record)}
          delayLongPress={350}
          android_ripple={{ color: colors.fill }}
          accessibilityRole="button"
          accessibilityHint={failed ? t("轻点重新上传，长按查看详情") : t("轻点复制，长按查看详情")}
          accessibilityActions={available.map((action) => ({ name: action, label: actionLabel(action) }))}
          onAccessibilityAction={(event) => onAction(record, event.nativeEvent.actionName as RowAction)}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: colors.panel },
            pressed && Platform.OS === 'ios' && { backgroundColor: colors.fill },
          ]}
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
                {record.isLocal ? (
                  <Text style={failed ? { color: colors.danger } : undefined}>{uploadLabel(record)}</Text>
                ) : null}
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
        </GesturePressable>
      </Swipeable>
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
  action: { width: 88, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  actionText: { fontSize: FontSize.secondary, fontWeight: '600' },
});

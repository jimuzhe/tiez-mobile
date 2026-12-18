import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize } from '../../theme/tokens';

export type SyncStatus =
  | { state: 'unconfigured' }
  | { state: 'syncing'; lastSyncedAt: number | null }
  | { state: 'ok'; lastSyncedAt: number }
  | { state: 'error'; message: string; lastSyncedAt: number | null };

/** One small muted line: "● 已同步". */
export default function SyncStatusLine({ status, onPress }: { status: SyncStatus; onPress: () => void }) {
  useLanguage();
  const { colors } = useTheme();

  let dot = colors.mutedText;
  let label = t("未开启同步");
  if (status.state === 'ok') {
    dot = colors.success;
    label = t("已同步");
  } else if (status.state === 'syncing') {
    label = status.lastSyncedAt ? t("正在刷新") : t("正在同步");
  } else if (status.state === 'error') {
    dot = colors.danger;
    label = t("同步失败");
  }

  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={label} style={styles.row}>
      {status.state === 'syncing' ? (
        <ActivityIndicator size="small" color={colors.mutedText} style={styles.spinner} />
      ) : (
        <View style={[styles.dot, { backgroundColor: dot }]} />
      )}
      <Text style={[styles.text, { color: colors.mutedText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  spinner: { width: 10, height: 10, transform: [{ scale: 0.6 }] },
  text: { fontSize: FontSize.secondary },
});

import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize } from '../../theme/tokens';
import { formatRelativeTime } from '../../lib/sync';

export type SyncStatus =
  | { state: 'unconfigured' }
  | { state: 'syncing'; lastSyncedAt: number | null }
  | { state: 'ok'; lastSyncedAt: number }
  | { state: 'error'; message: string; lastSyncedAt: number | null };

const WORDMARK = require('../../../assets/brand/wordmark.png');
// The wordmark's own aspect ratio (viewBox 1016.73 x 371.39).
const WORDMARK_HEIGHT = 22;
const WORDMARK_WIDTH = Math.round(WORDMARK_HEIGHT * (1016.73 / 371.39));

type Props = {
  status: SyncStatus;
  onPressStatus: () => void;
  onCompose: () => void;
};

export default function HomeHeader({ status, onPressStatus, onCompose }: Props) {
  const { colors } = useTheme();

  let dotColor = colors.mutedText;
  let label = '未配置同步';
  if (status.state === 'ok') {
    dotColor = colors.success;
    label = `已同步 · ${formatRelativeTime(status.lastSyncedAt)}`;
  } else if (status.state === 'syncing') {
    label = '同步中';
  } else if (status.state === 'error') {
    dotColor = colors.danger;
    label = '同步失败';
  }

  return (
    <View style={styles.header}>
      <Image
        source={WORDMARK}
        style={{ width: WORDMARK_WIDTH, height: WORDMARK_HEIGHT, tintColor: colors.accent }}
        resizeMode="contain"
        accessibilityRole="header"
        accessibilityLabel="TieZ"
      />
      <View style={styles.right}>
        <Pressable
          onPress={onPressStatus}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={styles.status}
        >
          {status.state === 'syncing' ? (
            <ActivityIndicator size="small" color={colors.mutedText} style={styles.spinner} />
          ) : (
            <View style={[styles.dot, { backgroundColor: dotColor }]} />
          )}
          <Text style={[styles.statusText, { color: status.state === 'error' ? colors.danger : colors.secondaryText }]}>
            {label}
          </Text>
        </Pressable>
        <Pressable
          onPress={onCompose}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="输入文字推送到电脑"
          style={({ pressed }) => [styles.compose, { backgroundColor: colors.chip, opacity: pressed ? 0.6 : 1 }]}
        >
          <Feather name="edit-3" size={15} color={colors.accent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 10,
  },
  right: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  spinner: { transform: [{ scale: 0.7 }], width: 12, height: 12 },
  statusText: { fontSize: FontSize.meta },
  compose: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});

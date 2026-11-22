import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';

type Props = {
  text: string;
  uploading: boolean;
  onUpload: () => void;
};

/** The phone's current clipboard, while it has not been sent to the computer yet. */
export default function ClipboardCard({ text, uploading, onUpload }: Props) {
  const { colors } = useTheme();

  return (
    <View style={[styles.card, { backgroundColor: colors.panel, borderColor: colors.line }]}>
      <View style={styles.body}>
        <Text style={[styles.kicker, { color: colors.mutedText }]}>刚复制，还没上传</Text>
        <Text style={[styles.value, { color: colors.text }]} numberOfLines={1}>
          {text.replace(/\s+/g, ' ')}
        </Text>
      </View>
      <Pressable
        onPress={onUpload}
        disabled={uploading}
        accessibilityRole="button"
        accessibilityLabel="上传到电脑"
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: colors.accent, opacity: pressed || uploading ? 0.7 : 1 },
        ]}
      >
        {uploading ? (
          <ActivityIndicator size="small" color={colors.onAccent} />
        ) : (
          <Text style={[styles.buttonText, { color: colors.onAccent }]}>上传</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: Radius.card,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  body: { flex: 1, minWidth: 0 },
  kicker: { fontSize: FontSize.caption },
  value: { fontSize: 14, marginTop: 2 },
  button: {
    minWidth: 58,
    height: 32,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: FontSize.control, fontWeight: '600' },
});

import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import FloatingSurface from '../FloatingSurface';
import { ADD_BUTTON_SIZE, FLOATING_RADIUS } from './AddButton';

type Props = {
  text: string;
  style?: StyleProp<ViewStyle>;
  uploading: boolean;
  onUpload: () => void;
  onOpen: () => void;
};

/** "刚复制" bar that floats above the tab bar while the clipboard has new text. */
export default function PasteBar({ text, style, uploading, onUpload, onOpen }: Props) {
  const { colors } = useTheme();

  const content = (
    <View style={styles.content}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel="编辑后上传"
        style={styles.body}
      >
        <Text style={[styles.kicker, { color: colors.mutedText }]}>刚复制</Text>
        <Text style={[styles.value, { color: colors.text }]} numberOfLines={1}>
          {text.replace(/\s+/g, ' ')}
        </Text>
      </Pressable>
      <Pressable
        onPress={onUpload}
        disabled={uploading}
        accessibilityRole="button"
        accessibilityLabel="上传"
        style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && styles.pressed]}
      >
        {uploading ? (
          <ActivityIndicator size="small" color={colors.onAccent} />
        ) : (
          <Text style={[styles.buttonText, { color: colors.onAccent }]}>上传</Text>
        )}
      </Pressable>
    </View>
  );

  return (
    <FloatingSurface radius={FLOATING_RADIUS} style={[{ height: ADD_BUTTON_SIZE }, style]}>
      {content}
    </FloatingSurface>
  );
}

const styles = StyleSheet.create({
  // Same height as the ＋. The 上传 pill sits 6pt in from the capsule's
  // edge so its curve follows the bar's; the text starts clear of the left
  // rounded end.
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 22,
    paddingRight: 6,
  },
  body: { flex: 1, minWidth: 0 },
  kicker: { fontSize: FontSize.min, lineHeight: 15 },
  value: { fontSize: 15, lineHeight: 20 },
  button: {
    minWidth: 72,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.97 }] },
  buttonText: { fontSize: 15, fontWeight: '600' },
});

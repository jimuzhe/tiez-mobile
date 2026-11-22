import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import FloatingSurface from '../FloatingSurface';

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
    <FloatingSurface radius={Radius.sheet} style={style}>
      {content}
    </FloatingSurface>
  );
}

const styles = StyleSheet.create({
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 12,
  },
  body: { flex: 1, minWidth: 0 },
  kicker: { fontSize: FontSize.min },
  value: { fontSize: 15, marginTop: 1 },
  button: {
    minWidth: 64,
    height: 34,
    paddingHorizontal: 16,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.97 }] },
  buttonText: { fontSize: 15, fontWeight: '600' },
});

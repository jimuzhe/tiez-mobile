import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';

// Material by platform (DESIGN-LANGUAGE §9):
//   iOS 26+   system Liquid Glass
//   iOS 15-25 system blur with a light tint
//   Android   opaque panel with light elevation (blur is slow there)
const HAS_LIQUID_GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable();

type Props = {
  text: string;
  bottom: number;
  uploading: boolean;
  onUpload: () => void;
  onOpen: () => void;
};

/** "刚复制" bar that floats above the tab bar while the clipboard has new text. */
export default function PasteBar({ text, bottom, uploading, onUpload, onOpen }: Props) {
  const { colors, isDark } = useTheme();
  const shape: ViewStyle = { borderRadius: Radius.sheet, overflow: 'hidden' };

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

  if (HAS_LIQUID_GLASS) {
    return (
      <View style={[styles.wrap, styles.shadow, { bottom }]} pointerEvents="box-none">
        {/* Tinted: plain glass let the list text behind it show through and
            clash with the bar's own text. The tint makes it close to the list
            colour, so a hairline edge and a soft shadow keep it floating. */}
        <GlassView
          glassEffectStyle="regular"
          tintColor={colors.floatingTint}
          colorScheme={isDark ? 'dark' : 'light'}
          style={[shape, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}
        >
          {content}
        </GlassView>
      </View>
    );
  }

  if (Platform.OS === 'ios') {
    return (
      <View style={[styles.wrap, styles.shadow, { bottom }]} pointerEvents="box-none">
        <View style={[shape, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}>
          <BlurView tint={isDark ? 'systemThickMaterialDark' : 'systemThickMaterialLight'} intensity={100} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.floatingTint }]} />
          {content}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <View style={[shape, { backgroundColor: colors.panel, elevation: 3 }]}>{content}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16 },
  shadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
  },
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

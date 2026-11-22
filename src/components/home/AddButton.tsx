import { Platform, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import FloatingSurface from '../FloatingSurface';

export const ADD_BUTTON_SIZE = 56;

/**
 * ＋ at the bottom-left of 记录: a glass circle on iOS 26+, a blurred circle
 * on older iOS, and a Material FAB (rounded square, elevated surface) on
 * Android. It opens an empty upload sheet.
 */
export default function AddButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const radius = Platform.OS === 'android' ? 16 : ADD_BUTTON_SIZE / 2;

  return (
    <FloatingSurface radius={radius} elevation={6} style={styles.size}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="上传"
        android_ripple={{ color: colors.fill }}
        style={({ pressed }) => [styles.hit, pressed && Platform.OS === 'ios' && { backgroundColor: colors.fill }]}
      >
        <Feather name="plus" size={26} color={colors.text} />
      </Pressable>
    </FloatingSurface>
  );
}

const styles = StyleSheet.create({
  size: { width: ADD_BUTTON_SIZE, height: ADD_BUTTON_SIZE },
  hit: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

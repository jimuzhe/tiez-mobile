import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import FloatingSurface from '../FloatingSurface';

export const ADD_BUTTON_SIZE = 56;
/** Corner radius shared by the ＋ and the 刚复制 bar: unified capsule on both platforms. */
export const FLOATING_RADIUS = ADD_BUTTON_SIZE / 2;
/** Space between the ＋ and the bar, matching the space above the tab bar. */
export const FLOATING_GAP = 12;

/**
 * ＋ at the bottom-right of 记录: a glass circle on iOS 26+, a blurred circle
 * on older iOS, and a Material FAB (rounded square, elevated surface) on
 * Android. It opens an empty upload sheet.
 */
export default function AddButton({ onPress }: { onPress: () => void }) {
  useLanguage();
  const { colors } = useTheme();

  return (
    <FloatingSurface radius={FLOATING_RADIUS} elevation={6} style={styles.size}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t("上传")}
        android_ripple={{ color: colors.fill, borderless: true }}
        style={({ pressed }) => [styles.hit, pressed && { backgroundColor: colors.fill, transform: [{ scale: 0.95 }] }]}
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

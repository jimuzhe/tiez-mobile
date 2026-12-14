import { Platform, StyleSheet, Text, View } from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import { RECORD_FILTERS, type RecordFilter } from '../../lib/records';

const SF_ICONS: Record<RecordFilter, string> = {
  all: 'square.stack',
  text: 'text.alignleft',
  image: 'photo',
  link: 'link',
  code: 'chevron.left.forwardslash.chevron.right',
  rich: 'textformat',
};

type Props = {
  value: RecordFilter;
  onChange: (f: RecordFilter) => void;
  /** In the navigation bar: plain label; iOS 26+ puts it in a glass button. */
  variant?: 'pill' | 'header';
};

/** 「全部 ▾」: the system menu (UIMenu on iOS, a Material popup on Android). */
export default function TypeFilterMenu({ value, onChange, variant = 'pill' }: Props) {
  const { colors, isDark } = useTheme();
  const label = RECORD_FILTERS.find((f) => f.key === value)?.label ?? '全部';

  return (
    <MenuView
      shouldOpenOnLongPress={false}
      isAnchoredToRight
      themeVariant={isDark ? 'dark' : 'light'}
      onPressAction={({ nativeEvent }) => onChange(nativeEvent.event as RecordFilter)}
      actions={RECORD_FILTERS.map((f) => ({
        id: f.key,
        title: f.label,
        state: f.key === value ? 'on' : 'off',
        image: Platform.OS === 'ios' ? SF_ICONS[f.key] : undefined,
      }))}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`类型：${label}`}
        style={
          variant === 'header'
            ? styles.header
            : [styles.button, { backgroundColor: colors.panel, borderColor: colors.line }]
        }
      >
        <Text style={[styles.text, { color: colors.text }]}>{label}</Text>
        <Feather name="chevron-down" size={14} color={colors.mutedText} />
      </View>
    </MenuView>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  header: {
    height: 36,
    paddingHorizontal: Platform.OS === 'ios' ? 10 : 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  text: { fontSize: 15 },
});

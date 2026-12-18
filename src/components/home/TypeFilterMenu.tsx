import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../theme/tokens';
import { RECORD_FILTERS, type RecordFilter } from '../../lib/records';
import AppMenu from '../AppMenu';

const SF_ICONS: Record<RecordFilter, string> = {
  all: 'square.stack',
  text: 'text.alignleft',
  image: 'photo',
  link: 'link',
  code: 'chevron.left.forwardslash.chevron.right',
  rich: 'textformat',
};

const FEATHER_ICONS: Record<RecordFilter, keyof typeof Feather.glyphMap> = {
  all: 'layers',
  text: 'align-left',
  image: 'image',
  link: 'link-2',
  code: 'code',
  rich: 'type',
};

type Props = {
  value: RecordFilter;
  onChange: (f: RecordFilter) => void;
  /** In the navigation bar: plain label; iOS 26+ puts it in a glass button. */
  variant?: 'pill' | 'header';
};

/** 「全部 ▾」: native UIMenu on iOS, bespoke rounded popover menu on Android. */
export default function TypeFilterMenu({ value, onChange, variant = 'pill' }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const label = RECORD_FILTERS.find((f) => f.key === value)?.label ?? t("全部");

  return (
    <AppMenu
      alignRight
      onSelect={(id) => onChange(id as RecordFilter)}
      actions={RECORD_FILTERS.map((f) => ({
        id: f.key,
        title: f.label,
        state: f.key === value ? 'on' : 'off',
        iosIcon: SF_ICONS[f.key],
        androidIcon: FEATHER_ICONS[f.key],
      }))}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={t("类型：{0}", label)}
        style={
          variant === 'header'
            ? styles.header
            : [styles.button, { backgroundColor: colors.panel, borderColor: colors.line }]
        }
      >
        <Text style={[styles.text, { color: colors.text }]}>{label}</Text>
        <Feather name="chevron-down" size={14} color={colors.mutedText} />
      </View>
    </AppMenu>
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

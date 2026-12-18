// Settings list building blocks. Both iOS and Android use clean inset grouped
// surface cards (panel, subtle hairline separators, monochrome line icons,
// muted right-hand values) for a calm, modern look on both platforms.
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { useTabBarInset } from '../../lib/tabBarInset';
import { DISABLED_OPACITY, FontSize, Radius, Space } from '../../theme/tokens';

const IOS = Platform.OS === 'ios';

/** Scrollable page body; must be the screen's first child on iOS for large titles. */
export function SettingsPage({ largeTitle, children }: { largeTitle?: string; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarInset();
  const showAndroidTitle = !IOS && !!largeTitle;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{
        paddingTop: showAndroidTitle ? insets.top + 10 : 8,
        paddingBottom: (IOS ? 0 : tabBarHeight) + 32,
      }}
    >
      {showAndroidTitle ? (
        <Text style={[styles.androidLargeTitle, { color: colors.text }]}>{largeTitle}</Text>
      ) : null}
      {children}
    </ScrollView>
  );
}

export function Group({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  const { colors, isDark } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {title ? (
        <Text style={[styles.groupTitle, { color: colors.mutedText }]}>{title}</Text>
      ) : null}
      <View
        style={[
          styles.groupBody,
          { backgroundColor: colors.panel },
          !IOS && isDark && { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
        ]}
      >
        {rows.map((row, index) => (
          <Fragment key={index}>
            {index > 0 ? <View style={[styles.separator, { backgroundColor: colors.line }]} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? <Text style={[styles.footer, { color: colors.mutedText }]}>{footer}</Text> : null}
    </View>
  );
}

type RowProps = {
  icon?: keyof typeof Feather.glyphMap;
  label: string;
  value?: string;
  /** Shows a chevron: the row opens a sub-page. */
  chevron?: boolean;
  onPress?: () => void;
  right?: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
};

export function Row({ icon, label, value, chevron, onPress, right, disabled, destructive }: RowProps) {
  const { colors } = useTheme();
  const body = (
    <View style={[styles.row, disabled && { opacity: DISABLED_OPACITY }]}>
      {icon ? <Feather name={icon} size={18} color={colors.secondaryText} style={styles.icon} /> : null}
      <Text style={[styles.label, { color: destructive ? colors.danger : colors.text }]} numberOfLines={2}>{label}</Text>
      {value ? <Text style={[styles.value, { color: colors.mutedText }]} numberOfLines={1}>{value}</Text> : null}
      {right}
      {chevron ? <Feather name="chevron-right" size={18} color={colors.mutedText} style={styles.chevron} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      android_ripple={{ color: colors.fill }}
      style={({ pressed }) => (pressed ? { backgroundColor: colors.fill } : undefined)}
    >
      {body}
    </Pressable>
  );
}

/** Form blocks inside a group (used by the sync and encryption pages). */
export function FormBlock({ children }: { children: ReactNode }) {
  return <View style={styles.form}>{children}</View>;
}

export function Field({ label, ...input }: { label?: string } & TextInputProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      {label ? <Text style={[styles.fieldLabel, { color: colors.secondaryText }]}>{label}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.mutedText}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={[styles.input, { color: colors.text, backgroundColor: colors.fill }, input.style]}
      />
    </View>
  );
}

export function PrimaryButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: busy ? DISABLED_OPACITY : 1 }, pressed && styles.pressed]}
    >
      <Text style={[styles.primaryText, { color: colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({ label, icon, onPress }: { label: string; icon?: keyof typeof Feather.glyphMap; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: colors.fill }}
      style={({ pressed }) => [styles.secondary, { backgroundColor: colors.fill }, pressed && styles.pressed]}
    >
      {icon ? <Feather name={icon} size={16} color={colors.text} /> : null}
      <Text style={[styles.secondaryText, { color: colors.text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Note({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warning' | 'danger' }) {
  const { colors } = useTheme();
  const color = tone === 'warning' ? colors.warning : tone === 'danger' ? colors.danger : colors.mutedText;
  return <Text style={[styles.note, { color }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  androidLargeTitle: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginHorizontal: Space.page + 2,
    marginBottom: 18,
  },
  group: { marginBottom: 22 },
  groupTitle: {
    fontSize: FontSize.secondary,
    marginBottom: 8,
    marginHorizontal: Space.page + 14,
    fontWeight: '500',
  },
  groupBody: {
    marginHorizontal: Space.page,
    borderRadius: IOS ? Radius.list : 16,
    overflow: 'hidden',
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 50 },
  footer: { fontSize: FontSize.secondary, lineHeight: 18, marginTop: 8, marginHorizontal: Space.page + 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: IOS ? 46 : 52,
    paddingHorizontal: Space.rowX,
    paddingVertical: Space.rowY,
    gap: 12,
  },
  icon: { width: 22, textAlign: 'center' },
  label: { flex: 1, fontSize: FontSize.body },
  value: { fontSize: 15, flexShrink: 1, maxWidth: '55%' },
  chevron: { marginLeft: -6 },
  form: { paddingHorizontal: Space.rowX, paddingVertical: 14, gap: 12 },
  field: { gap: 6 },
  fieldLabel: { fontSize: FontSize.secondary },
  input: { borderRadius: Radius.list, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15 },
  primary: { height: 46, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryText: { fontSize: FontSize.body, fontWeight: '600' },
  secondary: { height: 44, paddingHorizontal: 18, borderRadius: Radius.pill, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 15, fontWeight: '500' },
  pressed: { transform: [{ scale: 0.98 }] },
  note: { fontSize: 12, lineHeight: 18 },
});

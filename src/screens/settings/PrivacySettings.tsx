import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { SettingsPage } from './ui';
import zh from './iosPrivacy.json';
import tw from '../../i18n/privacy.zh-Hant.json';
import en from '../../i18n/privacy.en.json';
import ja from '../../i18n/privacy.ja.json';

const policies = { 'zh-Hans': zh, 'zh-Hant': tw, en, ja };

export default function PrivacySettings() {
  const language = useLanguage();
  const policy = policies[language];
  const { colors } = useTheme();
  return (
    <SettingsPage>
      <View style={styles.content}>
        <Text style={{ color: colors.mutedText }}>{policy.title} · {policy.date}</Text>
        {policy.sections.map(({ heading, body }) => (
          <View key={heading}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>{heading}</Text>
            <Text selectable style={[styles.body, { color: colors.secondaryText }]}>{body}</Text>
          </View>
        ))}
        <Text selectable style={[styles.body, { color: colors.text }]}>{t("隐私咨询和删除请求请联系 {0}", policy.contact)}</Text>
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 24 },
  heading: { fontSize: 18, fontWeight: '600', marginBottom: 8 },
  body: { fontSize: 16, lineHeight: 25 },
});

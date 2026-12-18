import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { ActivityIndicator, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { RELEASE_CHANNEL, USE_APP_STORE_UPDATES } from '../../lib/updateChecker';
import packageJson from '../../../package.json';
import { useSettings } from './SettingsModel';
import { Group, Row, SettingsPage } from './ui';

/** 关于 TieZ: version, update check, feedback and project links. */
export default function AboutSettings() {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const open = (url: string) => {
    triggerHaptic('light');
    void Linking.openURL(url);
  };

  return (
    <SettingsPage>
      <View style={styles.hero}>
        <Image source={require('../../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={[styles.version, { color: colors.mutedText }]}>{t("版本")}{packageJson.version}{RELEASE_CHANNEL === 'beta' ? ' · Beta' : ''}
        </Text>
      </View>
      <Group footer={t("GPL-3.0 开源 · Made by LongDz")}>
        {!USE_APP_STORE_UPDATES && (
          <Row
            icon="arrow-up-circle"
            label={t("检查更新")}
            onPress={() => void s.runCheckUpdate()}
            disabled={s.isCheckingUpdate}
            right={s.isCheckingUpdate ? <ActivityIndicator size="small" color={colors.mutedText} /> : undefined}
          />
        )}
        <Row icon="message-square" label={t("意见反馈")} chevron onPress={s.openFeedback} />
        <Row icon="globe" label={t("官方网站")} chevron onPress={() => open('https://tiezapp.com')} />
        <Row icon="github" label={t("开源地址")} chevron onPress={() => open('https://github.com/jimuzhe/tiez-clipboard')} />
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 16, marginBottom: 8 },
  logo: { width: 180, height: 60 },
  version: { fontSize: 13, marginTop: 4 },
});

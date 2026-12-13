import { ActivityIndicator, Image, Linking, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { RELEASE_CHANNEL } from '../../lib/updateChecker';
import packageJson from '../../../package.json';
import { useSettings } from './SettingsModel';
import { Group, Row, SettingsPage } from './ui';

/** 关于 TieZ: version, update check, feedback and project links. */
export default function AboutSettings() {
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
        <Text style={[styles.version, { color: colors.mutedText }]}>
          版本 {packageJson.version}{RELEASE_CHANNEL === 'beta' ? ' · Beta' : ''}
        </Text>
      </View>
      <Group footer="GPL-3.0 开源 · Made by LongDz">
        <Row
          icon="arrow-up-circle"
          label="检查更新"
          onPress={() => void s.runCheckUpdate()}
          disabled={s.isCheckingUpdate}
          right={s.isCheckingUpdate ? <ActivityIndicator size="small" color={colors.mutedText} /> : undefined}
        />
        <Row icon="message-square" label="意见反馈" chevron onPress={s.openFeedback} />
        <Row icon="globe" label="官方网站" chevron onPress={() => open('https://tiez.name666.top/zh/')} />
        <Row icon="github" label="开源地址" chevron onPress={() => open('https://github.com/jimuzhe/tiez-clipboard')} />
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 16, marginBottom: 8 },
  logo: { width: 180, height: 60 },
  version: { fontSize: 13, marginTop: 4 },
});

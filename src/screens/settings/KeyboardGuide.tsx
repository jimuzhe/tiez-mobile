import { useLanguage } from '../../i18n/language';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import KeyboardSetupSteps from '../../components/KeyboardSetupSteps';
import { useSettings } from './SettingsModel';
import { SettingsPage } from './ui';

/** 添加键盘引导：复用首次启动的精简两步引导，并与设置状态保持同步。 */
export default function KeyboardGuide() {
  useLanguage();
  const s = useSettings();

  const handlePrepareKeyboard = useCallback(async () => {
    if (s.keyboardHistoryEnabled === false) {
      await s.toggleKeyboardHistory(true);
    }
  }, [s.keyboardHistoryEnabled, s.toggleKeyboardHistory]);

  return (
    <SettingsPage>
      <View style={styles.wrap}>
        <KeyboardSetupSteps onPrepareKeyboard={handlePrepareKeyboard} />
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 4,
  },
});

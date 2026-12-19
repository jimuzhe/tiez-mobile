import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Platform } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HAS_LIQUID_GLASS } from '../../components/FloatingSurface';
import { SettingsProvider } from './SettingsModel';
import SettingsHome from './SettingsHome';
import CloudSyncSettings from './CloudSyncSettings';
import EncryptionSettings from './EncryptionSettings';
import DeviceNameSettings from './DeviceNameSettings';
import AboutSettings from './AboutSettings';
import PrivacySettings from './PrivacySettings';
import KeyboardGuide from './KeyboardGuide';
import SmsRulesSettings from './SmsRulesSettings';

export type SettingsStackParamList = {
  SettingsHome: undefined;
  CloudSync: undefined;
  EncryptionSettings: undefined;
  DeviceName: undefined;
  AboutSettings: undefined;
  KeyboardGuide: undefined;
  Privacy: undefined;
  SmsRules: undefined;
};

const Stack = createNativeStackNavigator<SettingsStackParamList>();
const CLASSIC_IOS = Platform.OS === 'ios' && !HAS_LIQUID_GLASS;

/** 设置 tab: large native title on the list, standard headers on sub-pages. */
export default function SettingsStack() {
  useLanguage();
  const { colors } = useTheme();
  return (
    <SettingsProvider>
      <Stack.Navigator
        screenOptions={{
          headerShadowVisible: false,
          headerLargeTitleShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { color: colors.text },
          headerLargeTitleStyle: { color: colors.text },
          headerBackButtonDisplayMode: 'minimal',
          // No header background on iOS 26+: an opaque bar hides the large title.
          // Before iOS 26, match the page background so scrolled rows don't bleed under it.
          headerStyle: Platform.OS === 'ios' && !CLASSIC_IOS ? undefined : { backgroundColor: colors.background },
          headerLargeStyle: CLASSIC_IOS ? { backgroundColor: colors.background } : undefined,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen
          name="SettingsHome"
          component={SettingsHome}
          options={
            Platform.OS === 'android'
              ? { title: t("设置"), headerShown: false }
              : { title: t("设置"), headerLargeTitle: true }
          }
        />
        <Stack.Screen name="CloudSync" component={CloudSyncSettings} options={{ title: t("云端同步") }} />
        <Stack.Screen name="EncryptionSettings" component={EncryptionSettings} options={{ title: t("端到端加密") }} />
        <Stack.Screen name="DeviceName" component={DeviceNameSettings} options={{ title: t("电脑上显示的名称") }} />
        <Stack.Screen name="AboutSettings" component={AboutSettings} options={{ title: t("关于 TieZ") }} />
        <Stack.Screen name="Privacy" component={PrivacySettings} options={{ title: t("隐私政策") }} />
        <Stack.Screen name="KeyboardGuide" component={KeyboardGuide} options={{ title: t("添加键盘引导") }} />
        <Stack.Screen name="SmsRules" component={SmsRulesSettings} options={{ title: t("识别规则") }} />
      </Stack.Navigator>
    </SettingsProvider>
  );
}

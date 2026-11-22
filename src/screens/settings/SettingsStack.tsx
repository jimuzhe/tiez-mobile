import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Platform } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { SettingsProvider } from './SettingsModel';
import SettingsHome from './SettingsHome';
import CloudSyncSettings from './CloudSyncSettings';
import KeyboardSettings from './KeyboardSettings';
import HapticSettings from './HapticSettings';
import EncryptionSettings from './EncryptionSettings';
import AboutSettings from './AboutSettings';

export type SettingsStackParamList = {
  SettingsHome: undefined;
  CloudSync: undefined;
  KeyboardSettings: undefined;
  HapticSettings: undefined;
  EncryptionSettings: undefined;
  AboutSettings: undefined;
};

const Stack = createNativeStackNavigator<SettingsStackParamList>();

/** 设置 tab: large native title on the list, standard headers on sub-pages. */
export default function SettingsStack() {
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
          // No header background on iOS: since iOS 26 an opaque bar hides
          // the large title (see the 记录 stack).
          headerStyle: Platform.OS === 'ios' ? undefined : { backgroundColor: colors.background },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="SettingsHome" component={SettingsHome} options={{ title: '设置', headerLargeTitle: true }} />
        <Stack.Screen name="CloudSync" component={CloudSyncSettings} options={{ title: '云端同步' }} />
        <Stack.Screen name="KeyboardSettings" component={KeyboardSettings} options={{ title: '剪贴板键盘' }} />
        <Stack.Screen name="HapticSettings" component={HapticSettings} options={{ title: '触感反馈' }} />
        <Stack.Screen name="EncryptionSettings" component={EncryptionSettings} options={{ title: '端到端加密' }} />
        <Stack.Screen name="AboutSettings" component={AboutSettings} options={{ title: '关于 TieZ' }} />
      </Stack.Navigator>
    </SettingsProvider>
  );
}

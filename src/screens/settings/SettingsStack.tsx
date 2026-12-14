import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Platform } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HAS_LIQUID_GLASS } from '../../components/FloatingSurface';
import { SettingsProvider } from './SettingsModel';
import SettingsHome from './SettingsHome';
import CloudSyncSettings from './CloudSyncSettings';
import EncryptionSettings from './EncryptionSettings';
import AboutSettings from './AboutSettings';
import KeyboardGuide from './KeyboardGuide';

export type SettingsStackParamList = {
  SettingsHome: undefined;
  CloudSync: undefined;
  EncryptionSettings: undefined;
  AboutSettings: undefined;
  KeyboardGuide: undefined;
};

const Stack = createNativeStackNavigator<SettingsStackParamList>();
const CLASSIC_IOS = Platform.OS === 'ios' && !HAS_LIQUID_GLASS;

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
              ? { title: '设置', headerShown: false }
              : { title: '设置', headerLargeTitle: true }
          }
        />
        <Stack.Screen name="CloudSync" component={CloudSyncSettings} options={{ title: '云端同步' }} />
        <Stack.Screen name="EncryptionSettings" component={EncryptionSettings} options={{ title: '端到端加密' }} />
        <Stack.Screen name="AboutSettings" component={AboutSettings} options={{ title: '关于 TieZ' }} />
        <Stack.Screen name="KeyboardGuide" component={KeyboardGuide} options={{ title: '添加键盘引导' }} />
      </Stack.Navigator>
    </SettingsProvider>
  );
}

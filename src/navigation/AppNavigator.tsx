import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';

import HomeScreen from '../screens/HomeScreen';
import ScannerScreen from '../screens/ScannerScreen';
import SettingsScreen from '../screens/SettingsScreen';
import FloatingTabBar from './FloatingTabBar';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';

const Tab = createBottomTabNavigator();

export default function AppNavigator() {
  const { colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();

  const navigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
      primary: colors.accent,
    },
  };

  return (
    <NavigationContainer theme={navigationTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} translucent />
      <Tab.Navigator
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.background },
        }}
        screenListeners={{
          tabPress: () => {
            triggerHaptic('light');
          },
        }}
      >
        <Tab.Screen name="Home" component={HomeScreen} options={{ title: '记录' }} />
        <Tab.Screen name="Scanner" component={ScannerScreen} options={{ title: '互传' }} />
        <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: '设置' }} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

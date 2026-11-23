import { Platform } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation';
import { StatusBar } from 'expo-status-bar';

import HomeScreen from '../screens/HomeScreen';
import UploadSheet from '../screens/UploadSheet';
import RecordDetailSheet from '../screens/RecordDetailSheet';
import type { HomeRecord } from '../lib/records';
import ScannerScreen from '../screens/ScannerScreen';
import SettingsStack from '../screens/settings/SettingsStack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { useDarkTabBar } from '../lib/tabBarChrome';
import { setRecordSearch } from '../lib/recordSearch';
import { HAS_LIQUID_GLASS } from '../components/FloatingSurface';

export type RootStackParamList = {
  Tabs: undefined;
  /** `text` prefills the box (from the "刚复制" bar); empty from ＋. */
  Upload: { text?: string } | undefined;
  RecordDetail: { record: HomeRecord };
};

const RootStack = createNativeStackNavigator<RootStackParamList>();
const HomeStack = createNativeStackNavigator();
const Tab = createNativeBottomTabNavigator();

// iOS uses SF Symbols so the system styles them (Liquid Glass on iOS 26+,
// the classic bar before). Android gets Material icons in a Material bar.
const TAB_ICONS = {
  Home: { sf: 'doc.on.clipboard.fill', android: require('../../assets/tabs/records.png') },
  Scanner: { sf: 'arrow.left.arrow.right.circle.fill', android: require('../../assets/tabs/transfer.png') },
  Settings: { sf: 'gearshape.fill', android: require('../../assets/tabs/settings.png') },
} as const;

function tabIcon(name: keyof typeof TAB_ICONS) {
  const icon = TAB_ICONS[name];
  return () => (Platform.OS === 'ios' ? { sfSymbol: icon.sf } : icon.android);
}

// Before iOS 26 the search field is drawn on the page colour, where the
// system fill is too faint; give it the stronger fill. iOS 26+ draws its own
// glass field.
const CLASSIC_IOS = Platform.OS === 'ios' && !HAS_LIQUID_GLASS;

function HomeStackScreen() {
  const { colors, isDark } = useTheme();
  return (
    <HomeStack.Navigator
      screenOptions={{
        headerLargeTitle: true,
        headerLargeTitleShadowVisible: false,
        headerShadowVisible: false,
        headerTintColor: colors.text,
        headerTitleStyle: { color: colors.text },
        headerLargeTitleStyle: { color: colors.text },
        // No header background on iOS: since iOS 26 the large title is drawn
        // in the scroll view, and an opaque bar hides it. The navigation
        // theme's card colour already matches the page.
        // Before iOS 26 the title sits in the bar itself, so a solid page-
        // coloured bar keeps records from showing through under it.
        headerStyle: Platform.OS === 'ios' && !CLASSIC_IOS ? undefined : { backgroundColor: colors.background },
        headerLargeStyle: CLASSIC_IOS ? { backgroundColor: colors.background } : undefined,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <HomeStack.Screen
        name="Records"
        component={HomeScreen}
        options={{
          title: '记录',
          // Set with the screen, not later from inside it: older iOS sizes the
          // list's top inset once, and a search bar added afterwards covered
          // the first rows.
          headerSearchBarOptions: {
            placeholder: '搜索',
            hideWhenScrolling: false,
            autoCapitalize: 'none',
            cancelButtonText: '取消',
            textColor: colors.text,
            tintColor: colors.text,
            headerIconColor: colors.mutedText,
            hintTextColor: colors.mutedText,
            barTintColor: CLASSIC_IOS ? (isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)') : undefined,
            onChangeText: (e) => setRecordSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setRecordSearch(''),
            onClose: () => setRecordSearch(''),
          },
        }}
      />
    </HomeStack.Navigator>
  );
}

function Tabs() {
  const { colors, isDark } = useTheme();
  const darkChrome = useDarkTabBar() && !HAS_LIQUID_GLASS;
  const { triggerHaptic } = useHaptics();
  return (
    <Tab.Navigator
      tabBarActiveTintColor={darkChrome ? '#0a84ff' : colors.accent}
      tabBarInactiveTintColor={darkChrome ? '#aeaeb2' : Platform.OS === 'android' ? colors.secondaryText : colors.text}
      // Over the camera the classic iOS bar (and Android's) would be a light
      // band; make it one solid dark surface with the camera instead.
      translucent={darkChrome ? false : undefined}
      tabBarStyle={darkChrome ? { backgroundColor: '#000000' } : Platform.OS === 'android' ? { backgroundColor: colors.panel } : undefined}
      activeIndicatorColor={Platform.OS === 'android' ? (isDark ? 'rgba(10,132,255,0.24)' : 'rgba(0,122,255,0.14)') : undefined}
      screenListeners={{ tabPress: () => triggerHaptic('light') }}
    >
      <Tab.Screen name="Home" component={HomeStackScreen} options={{ title: '记录', tabBarIcon: tabIcon('Home') }} />
      <Tab.Screen name="Scanner" component={ScannerScreen} options={{ title: '互传', tabBarIcon: tabIcon('Scanner') }} />
      <Tab.Screen name="Settings" component={SettingsStack} options={{ title: '设置', tabBarIcon: tabIcon('Settings') }} />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const { colors, isDark } = useTheme();

  const navigationTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.line,
      primary: colors.accent,
    },
  };

  return (
    <NavigationContainer theme={navigationTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} translucent />
      <RootStack.Navigator screenOptions={{ headerShown: false }}>
        <RootStack.Screen name="Tabs" component={Tabs} />
        <RootStack.Screen
          name="Upload"
          component={UploadSheet}
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: 18,
            contentStyle: { backgroundColor: colors.panel },
          }}
        />
        <RootStack.Screen
          name="RecordDetail"
          component={RecordDetailSheet}
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.55, 1],
            sheetGrabberVisible: true,
            sheetCornerRadius: 18,
            contentStyle: { backgroundColor: colors.panel },
          }}
        />
      </RootStack.Navigator>
    </NavigationContainer>
  );
}

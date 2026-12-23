import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import {
  createNavigationContainerRef,
  DarkTheme,
  DefaultTheme,
  LinkingOptions,
  NavigationContainer,
  type NavigatorScreenParams,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { createAndroidTabNavigator } from './AndroidTabNavigator';

import HomeScreen from '../screens/HomeScreen';
import KeyboardOnboardingScreen from '../screens/KeyboardOnboardingScreen';
import UploadSheet from '../screens/UploadSheet';
import RecordDetailSheet from '../screens/RecordDetailSheet';
import type { HomeRecord } from '../lib/records';
import ScannerScreen from '../screens/ScannerScreen';
import PrivacySettings from '../screens/settings/PrivacySettings';
import SettingsStack, { type SettingsStackParamList } from '../screens/settings/SettingsStack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { setRecordSearch } from '../lib/recordSearch';
import { HAS_LIQUID_GLASS } from '../components/FloatingSurface';
import {
  consumeInitialDeepLinkUrl,
  emitDeepLinkAction,
  parseDeepLinkAction,
} from '../lib/deepLinkActions';
import { markKeyboardOnboardingSeen, resolveInitialKeyboardOnboarding } from '../lib/onboarding';

export type HomeStackParamList = {
  Records: undefined;
};

export type TabParamList = {
  Home: NavigatorScreenParams<HomeStackParamList> | undefined;
  Scanner: undefined;
  Settings: NavigatorScreenParams<SettingsStackParamList> | undefined;
};

export type RootStackParamList = {
  KeyboardOnboarding: undefined;
  /** Opened from the first-launch guide; Settings has its own copy. */
  PrivacyPolicy: undefined;
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  /** `text` prefills the box (from the "刚复制" bar); empty from ＋. */
  Upload: { text?: string } | undefined;
  RecordDetail: { record: HomeRecord };
};

const RootStack = createNativeStackNavigator<RootStackParamList>();
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const Tab = createNativeBottomTabNavigator<TabParamList>();
const AndroidTab = createAndroidTabNavigator<TabParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

// Custom rounded icon set shared by iOS (template UITabBarItem images) and
// Android (tinted Image), switching between outline and filled states.
const TAB_ICONS = {
  Home: {
    inactive: require('../../assets/tabs/records.png'),
    active: require('../../assets/tabs/records-active.png'),
  },
  Scanner: {
    inactive: require('../../assets/tabs/transfer.png'),
    active: require('../../assets/tabs/transfer-active.png'),
  },
  Settings: {
    inactive: require('../../assets/tabs/settings.png'),
    active: require('../../assets/tabs/settings-active.png'),
  },
} as const;

function tabIcon(name: keyof typeof TAB_ICONS) {
  const icon = TAB_ICONS[name];
  return ({ focused }: { focused: boolean }) => (focused ? icon.active : icon.inactive);
}

// Before iOS 26 the search field is drawn on the page colour, where the
// system fill is too faint; give it the stronger fill. iOS 26+ draws its own
// glass field.
export const CLASSIC_IOS = Platform.OS === 'ios' && !HAS_LIQUID_GLASS;

function HomeStackScreen() {
  useLanguage();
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
        options={
          Platform.OS === 'android'
            ? { title: t("记录"), headerShown: false }
            : {
                title: t("记录"),
                // Set with the screen, not later from inside it: older iOS sizes the
                // list's top inset once, and a search bar added afterwards covered
                // the first rows.
                headerSearchBarOptions: {
                  placeholder: t("搜索"),
                  hideWhenScrolling: false,
                  autoCapitalize: 'none',
                  cancelButtonText: t("取消"),
                  textColor: colors.text,
                  tintColor: colors.text,
                  headerIconColor: colors.mutedText,
                  hintTextColor: colors.mutedText,
                  barTintColor: CLASSIC_IOS ? (isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)') : undefined,
                  onChangeText: (e) => setRecordSearch(e.nativeEvent.text),
                  onCancelButtonPress: () => setRecordSearch(''),
                  onClose: () => setRecordSearch(''),
                },
              }
        }
      />
    </HomeStack.Navigator>
  );
}

function Tabs() {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();

  if (Platform.OS === 'android') {
    return (
      <AndroidTab.Navigator>
        <AndroidTab.Screen
          name="Home"
          component={HomeStackScreen}
          options={{ title: t("记录"), icon: TAB_ICONS.Home.inactive, iconActive: TAB_ICONS.Home.active }}
        />
        <AndroidTab.Screen
          name="Scanner"
          component={ScannerScreen}
          options={{ title: t("互传"), icon: TAB_ICONS.Scanner.inactive, iconActive: TAB_ICONS.Scanner.active }}
        />
        <AndroidTab.Screen
          name="Settings"
          component={SettingsStack}
          options={{ title: t("设置"), icon: TAB_ICONS.Settings.inactive, iconActive: TAB_ICONS.Settings.active }}
        />
      </AndroidTab.Navigator>
    );
  }

  // Liquid Glass already samples what's behind it once Appearance matches the
  // app theme. Classic iOS keeps the theme's bar colour across every tab
  // (including the scanner) without inverting to black.
  const tabBarBackground = HAS_LIQUID_GLASS ? undefined : colors.tabBarBackground;
  return (
    <Tab.Navigator
      tabBarActiveTintColor={colors.accent}
      tabBarInactiveTintColor={colors.secondaryText}
      tabBarStyle={tabBarBackground ? { backgroundColor: tabBarBackground } : undefined}
      screenListeners={{ tabPress: () => triggerHaptic('light') }}
    >
      <Tab.Screen name="Home" component={HomeStackScreen} options={{ title: t("记录"), tabBarIcon: tabIcon('Home') }} />
      <Tab.Screen name="Scanner" component={ScannerScreen} options={{ title: t("互传"), tabBarIcon: tabIcon('Scanner') }} />
      <Tab.Screen name="Settings" component={SettingsStack} options={{ title: t("设置"), tabBarIcon: tabIcon('Settings') }} />
    </Tab.Navigator>
  );
}

// Keyboard globe / paperplane, home-screen shortcuts, Android tile.
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['tiez://', 'com.jimuzhe.tiez://'],
  config: {
    screens: {
      Tabs: {
        screens: {
          Home: {
            screens: {
              Records: '',
            },
          },
          Scanner: 'scanner',
          Settings: 'settings',
        },
      },
      Upload: 'upload',
    },
  },
};

export default function AppNavigator() {
  useLanguage();
  const { colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();
  const [showOnboarding, setShowOnboarding] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    const dispatchAction = (action: 'sync') => {
      triggerHaptic();
      void markKeyboardOnboardingSeen();
      if (navigationRef.isReady()) {
        const current = navigationRef.getCurrentRoute()?.name;
        if (current === 'KeyboardOnboarding' || current === 'PrivacyPolicy') {
          navigationRef.reset({
            index: 0,
            routes: [{ name: 'Tabs', params: { screen: 'Home', params: { screen: 'Records' } } }],
          });
        } else {
          navigationRef.navigate('Tabs', { screen: 'Home', params: { screen: 'Records' } });
        }
      }
      emitDeepLinkAction(action);
    };

    const sub = Linking.addEventListener('url', ({ url }) => {
      const action = parseDeepLinkAction(url);
      if (action) dispatchAction(action);
    });
    void Linking.getInitialURL()
      .catch(() => null)
      .then(async (url) => {
        const shouldShow = await resolveInitialKeyboardOnboarding(Boolean(url));
        if (!cancelled) setShowOnboarding(shouldShow);
        const action = consumeInitialDeepLinkUrl(url);
        if (action) dispatchAction(action);
      });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [triggerHaptic]);

  const navigationTheme = useMemo(() => ({
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.line,
      primary: colors.accent,
    },
  }), [colors, isDark]);

  if (showOnboarding === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <StatusBar style={isDark ? 'light' : 'dark'} translucent />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} linking={linking} theme={navigationTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} translucent />
      <RootStack.Navigator
        initialRouteName={showOnboarding ? 'KeyboardOnboarding' : 'Tabs'}
        screenOptions={{ headerShown: false }}
      >
        <RootStack.Screen
          name="KeyboardOnboarding"
          component={KeyboardOnboardingScreen}
          options={{ animation: 'fade' }}
        />
        <RootStack.Screen
          name="PrivacyPolicy"
          component={PrivacySettings}
          options={{
            title: t("隐私政策"),
            headerShown: true,
            headerShadowVisible: false,
            headerTintColor: colors.text,
            headerBackButtonDisplayMode: 'minimal',
            // Same as the settings pages: iOS 26+ keeps its translucent bar.
            headerStyle: HAS_LIQUID_GLASS ? undefined : { backgroundColor: colors.background },
          }}
        />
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
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: 20,
            contentStyle: { backgroundColor: colors.panel },
          }}
        />
      </RootStack.Navigator>
    </NavigationContainer>
  );
}

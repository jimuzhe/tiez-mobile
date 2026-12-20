import { useEffect, useRef, useState } from 'react';
import { Image, type ImageSourcePropType, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  createNavigatorFactory,
  type DefaultNavigatorOptions,
  type NavigationProp,
  type ParamListBase,
  TabActions,
  type TabActionHelpers,
  type TabNavigationState,
  TabRouter,
  type TabRouterOptions,
  type TypedNavigator,
  useNavigationBuilder,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { useDarkTabBar } from '../lib/tabBarChrome';
import { AndroidTabBarHeightContext } from '../lib/tabBarInset';

export type AndroidTabNavigationOptions = {
  title?: string;
  icon?: ImageSourcePropType;
  iconActive?: ImageSourcePropType;
};

type AndroidTabNavigationEventMap = {
  tabPress: { data: undefined; canPreventDefault: true };
};

type Props = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  TabNavigationState<ParamListBase>,
  AndroidTabNavigationOptions,
  AndroidTabNavigationEventMap,
  unknown
> &
  TabRouterOptions;

const TAB_ROW_HEIGHT = 56;

/**
 * Clean, docked full-width Android bottom tab bar (WeChat / HyperOS style):
 * solid surface with a hairline top divider, no floating shadows or bulky pill
 * blobs, and filled vs. outline icons to mark the active tab clearly.
 */
function AndroidTabNavigatorView({
  id,
  initialRouteName,
  backBehavior,
  children,
  screenOptions,
  screenListeners,
}: Props) {
  const { colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();
  const darkChrome = useDarkTabBar();
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    AndroidTabNavigationOptions,
    AndroidTabNavigationEventMap
  >(TabRouter, {
    id,
    initialRouteName,
    backBehavior,
    children,
    screenOptions,
    screenListeners,
  });

  // Lazily mount tabs on first visit, then keep them alive for instant switching.
  const visitedRef = useRef<Set<string>>(new Set());
  const activeKey = state.routes[state.index]?.key;
  if (activeKey) visitedRef.current.add(activeKey);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const barBg = darkChrome ? '#0e0f12' : isDark ? '#1c1c1e' : '#ffffff';
  const barBorder = darkChrome ? 'rgba(255, 255, 255, 0.10)' : colors.line;
  const activeTint = darkChrome ? '#0a84ff' : colors.accent;
  const inactiveTint = darkChrome ? '#98989d' : colors.secondaryText;

  // Docked bar sits below sceneContainer in flex layout, so scenes need 0 overlay inset.
  return (
    <AndroidTabBarHeightContext.Provider value={0}>
      <NavigationContent>
        <View style={[styles.root, { backgroundColor: colors.background }]}>
          <View style={styles.sceneContainer}>
            {state.routes.map((route, index) => {
              const isFocused = index === state.index;
              if (!visitedRef.current.has(route.key) && !isFocused) return null;
              return (
                <View
                  key={route.key}
                  style={[styles.scene, !isFocused && styles.sceneHidden]}
                  pointerEvents={isFocused ? 'auto' : 'none'}
                  importantForAccessibility={isFocused ? 'auto' : 'no-hide-descendants'}
                >
                  {descriptors[route.key].render()}
                </View>
              );
            })}
          </View>

          {!keyboardVisible ? (
            <View
              style={[
                styles.bar,
                {
                  backgroundColor: barBg,
                  borderTopColor: barBorder,
                  paddingBottom: insets.bottom,
                },
              ]}
            >
              <View style={styles.barRow}>
                {state.routes.map((route, index) => {
                  const isFocused = index === state.index;
                  const options = descriptors[route.key].options;
                  const label = options.title ?? route.name;
                  const iconSource = isFocused
                    ? (options.iconActive ?? options.icon)
                    : (options.icon ?? options.iconActive);

                  const onPress = () => {
                    triggerHaptic('light');
                    const event = navigation.emit({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    });
                    if (!isFocused && !event.defaultPrevented) {
                      navigation.dispatch({
                        ...TabActions.jumpTo(route.name, route.params),
                        target: state.key,
                      });
                    }
                  };

                  return (
                    <Pressable
                      key={route.key}
                      onPress={onPress}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: isFocused }}
                      accessibilityLabel={label}
                      style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
                    >
                      {iconSource ? (
                        <Image
                          source={iconSource}
                          fadeDuration={0}
                          resizeMode="contain"
                          style={[styles.tabIcon, { tintColor: isFocused ? activeTint : inactiveTint }]}
                        />
                      ) : null}
                      <Text
                        style={[
                          styles.tabLabel,
                          { color: isFocused ? activeTint : inactiveTint },
                          isFocused && styles.tabLabelActive,
                        ]}
                        numberOfLines={1}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      </NavigationContent>
    </AndroidTabBarHeightContext.Provider>
  );
}

const createNavigator = createNavigatorFactory(AndroidTabNavigatorView);

export function createAndroidTabNavigator<ParamList extends ParamListBase>() {
  return createNavigator() as TypedNavigator<{
    ParamList: ParamList;
    NavigatorID: string | undefined;
    State: TabNavigationState<ParamList>;
    ScreenOptions: AndroidTabNavigationOptions;
    EventMap: AndroidTabNavigationEventMap;
    NavigationList: {
      [RouteName in keyof ParamList]: NavigationProp<
        ParamList,
        RouteName,
        string | undefined,
        TabNavigationState<ParamList>,
        AndroidTabNavigationOptions,
        AndroidTabNavigationEventMap
      >;
    };
    Navigator: typeof AndroidTabNavigatorView;
  }>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  sceneContainer: {
    flex: 1,
  },
  scene: {
    ...StyleSheet.absoluteFillObject,
  },
  sceneHidden: {
    display: 'none',
  },
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  barRow: {
    height: TAB_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabPressed: {
    transform: [{ scale: 0.94 }],
  },
  tabIcon: {
    width: 25,
    height: 25,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 14,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
});

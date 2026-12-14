import { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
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
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { useDarkTabBar } from '../lib/tabBarChrome';
import { useReduceMotion } from '../lib/motion';
import { AndroidTabBarHeightContext } from '../lib/tabBarInset';
import { Radius } from '../theme/tokens';

export type AndroidTabNavigationOptions = {
  title?: string;
  featherIcon?: keyof typeof Feather.glyphMap;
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

export const ANDROID_TAB_BAR_HEIGHT = 58;
const PILL_PADDING = 4;
const FLOATING_MARGIN_BOTTOM = 10;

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
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [innerWidth, setInnerWidth] = useState(0);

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

  const tabCount = Math.max(1, state.routes.length);
  const slotWidth = innerWidth > 0 ? innerWidth / tabCount : 0;
  const slideX = useRef(new Animated.Value(0)).current;
  const hasLaidOutRef = useRef(false);

  useEffect(() => {
    if (slotWidth <= 0) return;
    const targetX = state.index * slotWidth;
    if (!hasLaidOutRef.current || reduceMotion) {
      hasLaidOutRef.current = true;
      slideX.setValue(targetX);
      return;
    }
    Animated.spring(slideX, {
      toValue: targetX,
      stiffness: 360,
      damping: 30,
      mass: 0.85,
      useNativeDriver: true,
    }).start();
  }, [reduceMotion, slideX, slotWidth, state.index]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const bottomOffset = Math.max(insets.bottom, 10) + FLOATING_MARGIN_BOTTOM;
  const totalTabClearance = ANDROID_TAB_BAR_HEIGHT + bottomOffset;

  // Light: frosted cool-mist outer capsule with a crisp luminous white sliding lens.
  // Dark / Camera: deep smoky outer capsule with a delicate lit glass sliding lens.
  const pillBg = darkChrome
    ? 'rgba(22, 22, 24, 0.94)'
    : isDark
      ? 'rgba(30, 30, 32, 0.96)'
      : 'rgba(242, 242, 246, 0.96)';
  const pillBorder = darkChrome
    ? 'rgba(255, 255, 255, 0.14)'
    : isDark
      ? 'rgba(255, 255, 255, 0.11)'
      : 'rgba(0, 0, 0, 0.07)';
  const lensBg = darkChrome
    ? 'rgba(255, 255, 255, 0.15)'
    : isDark
      ? 'rgba(255, 255, 255, 0.13)'
      : '#ffffff';
  const lensBorder = darkChrome
    ? 'rgba(255, 255, 255, 0.18)'
    : isDark
      ? 'rgba(255, 255, 255, 0.16)'
      : 'rgba(0, 0, 0, 0.05)';
  const activeTint = darkChrome ? '#0a84ff' : colors.accent;
  const inactiveTint = darkChrome ? '#aeaeb2' : colors.secondaryText;

  return (
    <AndroidTabBarHeightContext.Provider value={totalTabClearance}>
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
            <View pointerEvents="box-none" style={[styles.barDock, { bottom: bottomOffset }]}>
              <View
                style={[
                  styles.barPill,
                  {
                    backgroundColor: pillBg,
                    borderColor: pillBorder,
                  },
                ]}
              >
                <View
                  style={styles.barInner}
                  onLayout={(e) => setInnerWidth(e.nativeEvent.layout.width)}
                >
                  {slotWidth > 0 ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.slidingLens,
                        {
                          width: slotWidth,
                          backgroundColor: lensBg,
                          borderColor: lensBorder,
                          elevation: isDark || darkChrome ? 0 : 2,
                          transform: [{ translateX: slideX }],
                        },
                      ]}
                    />
                  ) : null}

                  {state.routes.map((route, index) => {
                    const isFocused = index === state.index;
                    const options = descriptors[route.key].options;
                    const label = options.title ?? route.name;
                    const iconName = options.featherIcon ?? 'circle';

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
                        <Feather name={iconName} size={19} color={isFocused ? activeTint : inactiveTint} />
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
  barDock: {
    position: 'absolute',
    left: 32,
    right: 32,
    alignItems: 'center',
  },
  barPill: {
    width: '100%',
    maxWidth: 312,
    height: ANDROID_TAB_BAR_HEIGHT,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    padding: PILL_PADDING,
    elevation: 10,
  },
  barInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  slidingLens: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    height: '100%',
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  tabPressed: {
    transform: [{ scale: 0.94 }],
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    lineHeight: 13,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
});

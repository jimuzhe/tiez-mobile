import { createContext, useContext } from 'react';
import { Platform } from 'react-native';
import { useBottomTabBarHeight } from 'react-native-bottom-tabs';

/** Provides the bottom clearance occupied by our floating pill tab bar on Android. */
export const AndroidTabBarHeightContext = createContext(0);

/**
 * Unified bottom tab bar height across platforms:
 * - iOS: native UITabBar height from react-native-bottom-tabs
 * - Android: floating capsule tab bar height + bottom safe-area clearance
 */
export function useTabBarInset(): number {
  const androidHeight = useContext(AndroidTabBarHeightContext);
  if (Platform.OS === 'ios') {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useBottomTabBarHeight() ?? 0;
  }
  return androidHeight;
}

import { createContext, useContext } from 'react';
import { Platform } from 'react-native';
import { BottomTabBarHeightContext } from 'react-native-bottom-tabs';

/** Provides the bottom clearance occupied by our floating pill tab bar on Android. */
export const AndroidTabBarHeightContext = createContext(0);

/**
 * Unified bottom tab bar height across platforms:
 * - iOS: native UITabBar height from react-native-bottom-tabs
 * - Android: floating capsule tab bar height + bottom safe-area clearance
 * Screens opened outside the tabs (privacy policy from the first-launch guide) get 0.
 */
export function useTabBarInset(): number {
  const androidHeight = useContext(AndroidTabBarHeightContext);
  const iosHeight = useContext(BottomTabBarHeightContext);
  return Platform.OS === 'ios' ? iosHeight ?? 0 : androidHeight;
}

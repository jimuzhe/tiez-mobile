import AsyncStorage from '@react-native-async-storage/async-storage';
import { keyboardClipboardAvailable } from './keyboardClipboard';
import { KEYBOARD_ONBOARDING_KEY, shouldShowKeyboardOnboarding } from './onboardingCore';

export async function hasSeenKeyboardOnboarding(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEYBOARD_ONBOARDING_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function markKeyboardOnboardingSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYBOARD_ONBOARDING_KEY, '1');
  } catch {
    // Non-fatal: onboarding will simply be shown again if storage fails.
  }
}

export async function resolveInitialKeyboardOnboarding(hasInitialDeepLink: boolean): Promise<boolean> {
  if (!keyboardClipboardAvailable || hasInitialDeepLink) return false;
  const seen = await hasSeenKeyboardOnboarding();
  return shouldShowKeyboardOnboarding({
    available: keyboardClipboardAvailable,
    seen,
    hasInitialDeepLink,
  });
}

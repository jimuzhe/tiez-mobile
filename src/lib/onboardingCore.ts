export const KEYBOARD_ONBOARDING_KEY = 'mobile.keyboard_onboarding_seen_v1';

export function shouldShowKeyboardOnboarding(params: {
  available: boolean;
  seen: boolean;
  hasInitialDeepLink: boolean;
}): boolean {
  return params.available && !params.seen && !params.hasInitialDeepLink;
}

import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Android only (modules/tiez-sms): forwards the verification code from an incoming SMS to
 * the computer over MQTT, with no JS running. Like the iOS shortcut, it reads its own copy
 * of the MQTT settings, written by syncShortcutRelay in shortcutRelay.ts.
 */
type SmsRelayModule = {
  setRelay(configJSON: string | null): Promise<void>;
  hasRelay(): Promise<boolean>;
  takeUploads(): Promise<string>;
  getForwardingState(): Promise<SmsForwardingState>;
  setForwarding(enabled: boolean): Promise<void>;
  requestIgnoreBatteryOptimizations(): Promise<boolean>;
  getCodeRules(): Promise<SmsCodeRules>;
  setCodeRules(keywords: string[], pattern: string): Promise<void>;
  previewCode(body: string, keywords: string[], pattern: string): Promise<{ code: string | null; patternError: string | null }>;
};

/** Additions to the built-in code rules (SmsCode.kt). */
export type SmsCodeRules = {
  /** Extra words that mark a message as carrying a code. */
  keywords: string[];
  /** Tried before the built-in rules; sends group 1 if it has one, else the whole match. */
  pattern: string;
};

export type SmsForwardingState = {
  /** The user turned it on (the SMS receiver is enabled). */
  enabled: boolean;
  permissionGranted: boolean;
  /** Off means the system may hold back the network while the phone sits idle. */
  batteryOptimizationIgnored: boolean;
};

export const smsRelay = Platform.OS === 'android'
  ? requireOptionalNativeModule<SmsRelayModule>('TieZSmsRelay')
  : null;

export const smsForwardingAvailable = smsRelay !== null;

export async function getSmsForwardingState(): Promise<SmsForwardingState | null> {
  return smsRelay ? smsRelay.getForwardingState() : null;
}

export type EnableResult = 'enabled' | 'denied' | 'blocked';

/** Asks for the SMS permission, then switches the receiver on. "blocked": only system settings can grant it now. */
export async function enableSmsForwarding(): Promise<EnableResult> {
  if (!smsRelay) return 'denied';
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS);
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
  if (result !== PermissionsAndroid.RESULTS.GRANTED) return 'denied';
  await smsRelay.setForwarding(true);
  return 'enabled';
}

export async function disableSmsForwarding() {
  await smsRelay?.setForwarding(false);
}

/** Opens the system prompt (or list) for leaving TieZ out of battery optimization. */
export async function requestIgnoreBatteryOptimizations() {
  return smsRelay ? smsRelay.requestIgnoreBatteryOptimizations() : false;
}

export const EMPTY_CODE_RULES: SmsCodeRules = { keywords: [], pattern: '' };

/** "取件码 提货码，凭" → ["取件码", "提货码", "凭"]. */
export function parseKeywords(text: string) {
  return text.split(/[\s,，、;；]+/).map((word) => word.trim()).filter(Boolean);
}

export async function getSmsCodeRules(): Promise<SmsCodeRules> {
  return smsRelay ? smsRelay.getCodeRules() : EMPTY_CODE_RULES;
}

/** Rejects an invalid regex; the error message is the reason. */
export async function saveSmsCodeRules(rules: SmsCodeRules) {
  if (!smsRelay) return;
  try {
    await smsRelay.setCodeRules(rules.keywords, rules.pattern);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.split('Caused by:').pop()?.trim() || message);
  }
}

/** What would be forwarded for this SMS with these rules (saved or not). */
export async function previewSmsCode(body: string, rules: SmsCodeRules) {
  if (!smsRelay) return { code: null, patternError: null };
  return smsRelay.previewCode(body, rules.keywords, rules.pattern);
}

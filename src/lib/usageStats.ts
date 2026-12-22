import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import packageJson from '../../package.json';
import { apiEndpoints, requestFirst } from './apiRequest';
import { keyboardClipboardAvailable } from './keyboardClipboard';
import { hasSeenKeyboardOnboarding } from './onboarding';
import { createUsageStats } from './usageStatsCore';

const usageStats = createUsageStats({
  storage: AsyncStorage,
  informed: async () => !keyboardClipboardAvailable || hasSeenKeyboardOnboarding(),
  newId: () => Crypto.randomUUID(),
  platform: Platform.OS,
  version: packageJson.version,
  send: report => requestFirst(apiEndpoints('/api/v1/mobile-usage'), async response => {
    if (!response.ok) throw new Error(`usage report: ${response.status}`);
  }, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  }),
});

export const isUsageStatsEnabled = usageStats.isEnabled;
export const setUsageStatsEnabled = usageStats.setEnabled;

export async function reportDailyUsage(): Promise<void> {
  if (__DEV__ || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
  await usageStats.reportDaily();
}

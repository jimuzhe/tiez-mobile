import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { modelNameFrom } from './deviceNameCore';

export * from './deviceNameCore';

/** This phone's model name to suggest as its name, or '' when unknown. */
export function detectModelName(): string {
  return modelNameFrom(Platform.OS, Device);
}

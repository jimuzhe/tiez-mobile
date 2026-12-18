import { useSyncExternalStore } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';
import { getLanguage, isPreference, resolveLanguage, setLanguage, type Preference } from './core';

type LocaleBridge = {
  preferredLanguages?(): string[];
  getLanguage?(): string;
  setLanguage?(tag: Preference): void;
};
const bridge = requireOptionalNativeModule<LocaleBridge>('TieZKeyboard');
const web = Platform.OS === 'web' && typeof window !== 'undefined';
const saved = bridge?.getLanguage?.() ?? (web ? window.localStorage.getItem('TieZLanguage') : null);
let preference: Preference = isPreference(saved) ? saved : 'system';
const listeners = new Set<() => void>();
function refresh() {
  const tags = bridge?.preferredLanguages?.() ?? (web ? navigator.languages : [Intl.DateTimeFormat().resolvedOptions().locale]);
  setLanguage(resolveLanguage(preference, tags));
  listeners.forEach(fn => fn());
}
refresh();

export function selectLanguage(next: string) {
  if (!isPreference(next) || preference === next) return;
  bridge?.setLanguage?.(next);
  if (web) window.localStorage.setItem('TieZLanguage', next);
  preference = next;
  refresh();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, getLanguage);
export const usePreference = () => useSyncExternalStore(subscribe, () => preference, () => preference);

export function observeLanguage() {
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active' && preference === 'system') refresh();
  });
  return () => subscription.remove();
}

// Shared, foreground-only 30s ticker so memoized rows update their relative
// timestamps without re-rendering the entire screen or running in background.
import { useSyncExternalStore } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { formatRelativeTime } from '../lib/sync';

let tick = 0;
const listeners = new Set<() => void>();
let intervalId: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove: () => void } | null = null;

function startTicker() {
  if (intervalId) return;
  intervalId = setInterval(() => {
    tick += 1;
    listeners.forEach((l) => l());
  }, 30_000);
}

function stopTicker() {
  if (!intervalId) return;
  clearInterval(intervalId);
  intervalId = null;
}

function handleAppStateChange(state: AppStateStatus) {
  if (state === 'active') {
    tick += 1;
    listeners.forEach((l) => l());
    if (listeners.size > 0) startTicker();
  } else {
    stopTicker();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    if (AppState.currentState === 'active') startTicker();
    appStateSub = AppState.addEventListener('change', handleAppStateChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopTicker();
      appStateSub?.remove();
      appStateSub = null;
    }
  };
}

export function useRelativeTime(timestamp: number): string {
  useSyncExternalStore(subscribe, () => tick);
  return formatRelativeTime(timestamp);
}

// Lets a screen ask for a dark tab bar on Android while it shows full-screen
// dark content (the 互传 camera). iOS keeps the theme's tab bar consistent
// across tabs instead of inverting on the scanner.
import { useSyncExternalStore } from 'react';

let dark = false;
const listeners = new Set<() => void>();

export function setDarkTabBar(value: boolean) {
  if (dark === value) return;
  dark = value;
  listeners.forEach((l) => l());
}

export function useDarkTabBar() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => dark,
  );
}

// Lets a screen ask for a dark tab bar while it shows full-screen dark
// content (the 互传 camera). Only systems with a solid bar need it: iOS 26+
// draws a glass bar that already adapts to what's behind it.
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

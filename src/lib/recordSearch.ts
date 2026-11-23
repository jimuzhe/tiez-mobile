// The 记录 search text. The search bar is part of the navigation options set
// when the screen is created (so the list's insets include it from the first
// layout); it reports its text here and the screen listens.
import { useSyncExternalStore } from 'react';

let query = '';
const listeners = new Set<() => void>();

export function setRecordSearch(text: string) {
  if (text === query) return;
  query = text;
  listeners.forEach((l) => l());
}

export function useRecordSearch() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => query,
  );
}

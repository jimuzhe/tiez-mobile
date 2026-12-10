// Centralized action dispatch for tiez:// deep links (sync-now / sync-pull / sync-push).
// Ensures initialURL is consumed once and works regardless of which tab is focused.

export type DeepLinkAction = 'sync';

type Listener = (action: DeepLinkAction) => void;

const listeners = new Set<Listener>();
let pendingAction: DeepLinkAction | null = null;
let initialUrlConsumed = false;

export function parseDeepLinkAction(url: string | null | undefined): DeepLinkAction | null {
  if (!url) return null;
  const lower = url.toLowerCase();
  if (lower.includes('sync-now') || lower.includes('sync-pull') || lower.includes('sync-push')) {
    return 'sync';
  }
  return null;
}

export function emitDeepLinkAction(action: DeepLinkAction) {
  if (listeners.size === 0) {
    pendingAction = action;
    return;
  }
  listeners.forEach((listener) => listener(action));
}

export function onDeepLinkAction(listener: Listener) {
  listeners.add(listener);
  if (pendingAction) {
    const next = pendingAction;
    pendingAction = null;
    listener(next);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function consumeInitialDeepLinkUrl(url: string | null | undefined): DeepLinkAction | null {
  if (initialUrlConsumed) return null;
  initialUrlConsumed = true;
  return parseDeepLinkAction(url);
}

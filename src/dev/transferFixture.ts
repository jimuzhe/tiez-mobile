// Development-only: show the 互传 "需要重新扫码" card without a real
// computer. Start Metro with EXPO_PUBLIC_TIEZ_TRANSFER_FIXTURE=stale in a
// development build; never active in release builds. Nothing is stored.
export const TRANSFER_FIXTURE: 'stale' | null =
  __DEV__ && process.env.EXPO_PUBLIC_TIEZ_TRANSFER_FIXTURE === 'stale' ? 'stale' : null;

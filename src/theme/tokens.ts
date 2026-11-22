import { Platform } from 'react-native';

// Sizes shared with the desktop app, one step larger for touch.

/** 0, 2, 4, 6, 8, 10, 12, 16, 20, 24, then multiples of 4. */
export const Space = {
  page: 16,
  rowX: 16,
  rowY: 11,
} as const;

export const Radius = {
  /** Inset grouped lists and text boxes. */
  list: 12,
  /** Sheets and floating panels. */
  sheet: 18,
  thumb: 8,
  pill: 999,
} as const;

export const FontSize = {
  largeTitle: 34,
  body: 16,
  secondary: 13,
  min: 12,
  /** Code is set a little smaller so the monospace line length matches. */
  code: 14,
} as const;

export const Motion = {
  press: 120,
  open: 180,
  panel: 240,
} as const;

export const monospace = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Disabled controls are the one place opacity is used. */
export const DISABLED_OPACITY = 0.45;

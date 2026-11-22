// Colour roles shared with the desktop app (see docs: DESIGN-LANGUAGE).
//
// Use the role names in the first block of each theme. Dim text by moving to
// a lower role (text → secondaryText → mutedText), never with opacity; only a
// disabled control uses opacity. The accent is for the primary action and the
// current selection only.
//
// The second block keeps older names working for screens not restyled yet.
const light = {
  background: '#f6f6f6', // bg-window
  panel: '#ffffff', // bg-panel
  text: '#1d1d1f', // text-primary
  secondaryText: '#636368', // text-secondary
  mutedText: '#6f6f73', // text-muted
  line: 'rgba(0, 0, 0, 0.08)', // line-soft
  fill: 'rgba(0, 0, 0, 0.05)', // fill
  accent: '#007aff',
  onAccent: '#ffffff',
  success: '#34c759',
  warning: '#ff9f0a',
  danger: '#ff3b30',
  overlay: 'rgba(0, 0, 0, 0.32)',
  /** Tint over the blur on systems without Liquid Glass. */
  // Strong enough that list text scrolling behind a floating bar can't be read through it.
  floatingTint: 'rgba(255, 255, 255, 0.86)',
  /** Selected item of a segmented control (sits on `fill`). */
  segmentSelected: '#ffffff',

  card: '#ffffff',
  subText: '#636368',
  border: 'rgba(0, 0, 0, 0.08)',
  primary: '#007aff',
  primaryText: '#ffffff',
  iconBackground: 'rgba(118, 118, 128, 0.12)',
  divider: 'rgba(0, 0, 0, 0.12)',
  tabBarBackground: 'rgba(255, 255, 255, 0.86)',
  tagPill: 'rgba(0, 0, 0, 0.05)',
  tagPillActive: '#007aff',
  tagTextActive: '#ffffff',
};

const dark: typeof light = {
  background: '#1e1e1e',
  panel: '#282828',
  text: '#f2f2f7',
  secondaryText: '#aeaeb2',
  mutedText: '#8e8e93',
  line: 'rgba(255, 255, 255, 0.08)',
  fill: 'rgba(255, 255, 255, 0.08)',
  accent: '#0a84ff',
  onAccent: '#ffffff',
  success: '#34c759',
  warning: '#ff9f0a',
  danger: '#ff3b30',
  overlay: 'rgba(0, 0, 0, 0.5)',
  floatingTint: 'rgba(54, 54, 56, 0.94)',
  segmentSelected: '#48484a',

  card: '#282828',
  subText: '#aeaeb2',
  border: 'rgba(255, 255, 255, 0.08)',
  primary: '#0a84ff',
  primaryText: '#ffffff',
  iconBackground: 'rgba(118, 118, 128, 0.24)',
  divider: 'rgba(255, 255, 255, 0.12)',
  tabBarBackground: 'rgba(40, 40, 40, 0.86)',
  tagPill: 'rgba(255, 255, 255, 0.08)',
  tagPillActive: '#0a84ff',
  tagTextActive: '#ffffff',
};

export const Colors = { light, dark };
export type ThemeColors = typeof light;

// Palette aligned with the desktop macOS theme.
//
// New screens should use the semantic names in the first block of each theme
// (panel, secondaryText, mutedText, line, accent, ...). The second block keeps
// the older names working for screens that have not been restyled yet; they
// now resolve to the same palette, so `primary` is the accent colour.
const light = {
  background: '#f6f6f6',
  panel: '#ffffff',
  text: '#1d1d1f',
  secondaryText: '#636368',
  mutedText: '#8e8e93',
  line: 'rgba(0, 0, 0, 0.08)',
  accent: '#007aff',
  accentSoft: 'rgba(0, 122, 255, 0.12)',
  onAccent: '#ffffff',
  chip: 'rgba(0, 0, 0, 0.05)',
  success: '#34c759',
  warning: '#ff9f0a',
  danger: '#ff3b30',
  overlay: 'rgba(0, 0, 0, 0.32)',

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
  panel: '#2a2a2c',
  text: '#f2f2f7',
  secondaryText: '#aeaeb2',
  mutedText: '#8e8e93',
  line: 'rgba(255, 255, 255, 0.08)',
  accent: '#0a84ff',
  accentSoft: 'rgba(10, 132, 255, 0.18)',
  onAccent: '#ffffff',
  chip: 'rgba(255, 255, 255, 0.07)',
  success: '#30d158',
  warning: '#ff9f0a',
  danger: '#ff453a',
  overlay: 'rgba(0, 0, 0, 0.5)',

  card: '#2a2a2c',
  subText: '#aeaeb2',
  border: 'rgba(255, 255, 255, 0.08)',
  primary: '#0a84ff',
  primaryText: '#ffffff',
  iconBackground: 'rgba(118, 118, 128, 0.24)',
  divider: 'rgba(255, 255, 255, 0.12)',
  tabBarBackground: 'rgba(40, 40, 42, 0.86)',
  tagPill: 'rgba(255, 255, 255, 0.07)',
  tagPillActive: '#0a84ff',
  tagTextActive: '#ffffff',
};

export const Colors = { light, dark };
export type ThemeColors = typeof light;

// Shape and type scale shared with the desktop macOS theme.
export const Radius = {
  card: 16,
  control: 12,
  icon: 8,
  pill: 999,
} as const;

export const FontSize = {
  body: 15,
  control: 13,
  meta: 12,
  caption: 11,
  tag: 10,
} as const;

/** Floating tab bar geometry, so screens can keep content clear of it. */
export const TabBar = {
  height: 62,
  sideInset: 16,
  /** Gap below the bar on devices without a home indicator. */
  minBottomGap: 12,
} as const;

export function tabBarBottomGap(safeAreaBottom: number) {
  return safeAreaBottom > 0 ? Math.max(safeAreaBottom - 10, TabBar.minBottomGap) : TabBar.minBottomGap;
}

/** Total space the floating tab bar takes up from the bottom edge. */
export function tabBarOccupiedHeight(safeAreaBottom: number) {
  return TabBar.height + tabBarBottomGap(safeAreaBottom);
}

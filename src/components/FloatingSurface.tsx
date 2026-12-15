import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme } from '../theme/ThemeContext';

// Material for things we draw that float over content (DESIGN-LANGUAGE §9):
//   iOS 26+   system Liquid Glass, tinted so content behind can't be read
//   iOS 15-25 system blur with the same tint
//   Android   opaque panel with light elevation (blur is slow there)
export const HAS_LIQUID_GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable();

type Props = {
  /** Size and placement; applied to the outer view that carries the shadow. */
  style?: StyleProp<ViewStyle>;
  radius: number;
  /** Android only: Material elevation. */
  elevation?: number;
  children: ReactNode;
};

export default function FloatingSurface({ style, radius, elevation = 3, children }: Props) {
  const { colors, isDark } = useTheme();
  const shape: ViewStyle = { borderRadius: radius, overflow: 'hidden', flex: 1 };
  const edge: ViewStyle = { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line };

  if (HAS_LIQUID_GLASS) {
    return (
      <View style={[styles.shadow, style]}>
        <GlassView
          glassEffectStyle="regular"
          tintColor={colors.floatingTint}
          colorScheme={isDark ? 'dark' : 'light'}
          style={[shape, edge]}
        >
          {children}
        </GlassView>
      </View>
    );
  }

  if (Platform.OS === 'ios') {
    return (
      <View style={[styles.shadow, style]}>
        <View style={[shape, edge]}>
          <BlurView tint={isDark ? 'systemThickMaterialDark' : 'systemThickMaterialLight'} intensity={100} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.floatingTint }]} />
          {children}
        </View>
      </View>
    );
  }

  return (
    <View style={[{ borderRadius: radius, elevation: Math.min(elevation, 2), backgroundColor: colors.panel }, style]}>
      <View style={[shape, edge, { backgroundColor: colors.panel }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
  },
});

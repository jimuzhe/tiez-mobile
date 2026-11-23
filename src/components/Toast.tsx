import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useReduceMotion } from '../lib/motion';
import { FontSize, Radius } from '../theme/tokens';

type ToastListener = (message: string) => void;
const toastListeners = new Set<ToastListener>();

/** Shows a toast on whichever screen is listening (e.g. after a sheet closes). */
export function emitToast(message: string) {
  toastListeners.forEach((l) => l(message));
}

export function onToast(listener: ToastListener) {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

/** Short message pill; `show` replaces whatever is on screen. */
export function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  const anim = useRef(new Animated.Value(0)).current;

  const show = useCallback((next: string, durationMs = 1200) => {
    setMessage(next);
    anim.stopAnimation();
    anim.setValue(0);
    Animated.sequence([
      Animated.timing(anim, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.delay(durationMs),
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) setMessage(null);
    });
  }, [anim]);

  useEffect(() => () => anim.stopAnimation(), [anim]);

  return { message, anim, show };
}

export function Toast({ message, anim, bottom }: { message: string | null; anim: Animated.Value; bottom: number }) {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReduceMotion();
  if (!message) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        {
          bottom,
          backgroundColor: isDark ? '#3a3a3c' : '#1d1d1f',
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [reduceMotion ? 0 : 8, 0] }) }],
        },
      ]}
    >
      <Text style={[styles.text, { color: colors.onAccent }]}>{message}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '80%',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: Radius.pill,
    zIndex: 999,
  },
  text: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});

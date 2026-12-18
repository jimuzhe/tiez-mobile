import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useReduceMotion } from '../lib/motion';
import { FontSize, Radius } from '../theme/tokens';

// The pill is dark in both themes; this blue keeps 4.5:1 on it.
const TOAST_ACTION = '#409cff';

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

export type ToastAction = { label: string; onPress: () => void };

/** Short message pill; `show` replaces whatever is on screen. An action (e.g. 撤销) makes it tappable. */
export function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  const [action, setAction] = useState<ToastAction | null>(null);
  const anim = useRef(new Animated.Value(0)).current;

  const hide = useCallback(() => {
    anim.stopAnimation();
    Animated.timing(anim, { toValue: 0, duration: 150, useNativeDriver: true }).start(({ finished }) => {
      if (finished) {
        setMessage(null);
        setAction(null);
      }
    });
  }, [anim]);

  const show = useCallback((next: string, durationMs = 1200, nextAction: ToastAction | null = null) => {
    setMessage(next);
    setAction(nextAction);
    anim.stopAnimation();
    anim.setValue(0);
    Animated.sequence([
      Animated.timing(anim, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.delay(durationMs),
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) {
        setMessage(null);
        setAction(null);
      }
    });
  }, [anim]);

  useEffect(() => () => anim.stopAnimation(), [anim]);

  return { message, action, anim, show, hide };
}

export function Toast({
  message,
  anim,
  bottom,
  action,
  onAction,
}: {
  message: string | null;
  anim: Animated.Value;
  bottom: number;
  action?: ToastAction | null;
  /** Called after the action runs, e.g. to hide the toast. */
  onAction?: () => void;
}) {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReduceMotion();
  if (!message) return null;
  return (
    <Animated.View
      pointerEvents={action ? 'box-none' : 'none'}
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
      {action ? (
        <Pressable
          onPress={() => {
            action.onPress();
            onAction?.();
          }}
          accessibilityRole="button"
          hitSlop={12}
          style={styles.action}
        >
          <Text style={[styles.text, { color: TOAST_ACTION }]}>{action.label}</Text>
        </Pressable>
      ) : null}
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
    flexDirection: 'row',
    alignItems: 'center',
  },
  action: { marginLeft: 14 },
  text: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});

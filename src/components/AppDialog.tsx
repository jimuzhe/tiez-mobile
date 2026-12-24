import { t } from '../i18n/core.ts';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type AlertButton,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useReduceMotion } from '../lib/motion';
import { FontSize, Radius } from '../theme/tokens';

export type DialogButton = AlertButton;

type DialogRequest = {
  title: string;
  message?: string;
  buttons: DialogButton[];
};

type Listener = (req: DialogRequest) => void;

const listeners = new Set<Listener>();
const pendingQueue: DialogRequest[] = [];

/**
 * Drop-in replacement for Alert.alert:
 * - iOS: uses native UIAlertController (keeps iOS 26 Liquid Glass style).
 * - Android: shows our bespoke rounded modal dialog matching TieZ's UI.
 */
export function showAlert(title: string, message?: string, buttons?: DialogButton[]) {
  if (Platform.OS === 'ios') {
    Alert.alert(title, message, buttons);
    return;
  }

  const normalizedButtons: DialogButton[] =
    buttons && buttons.length > 0 ? buttons : [{ text: t("好的"), style: 'default' }];
  const req: DialogRequest = { title, message, buttons: normalizedButtons };

  if (listeners.size === 0) {
    pendingQueue.push(req);
    return;
  }
  listeners.forEach((fn) => fn(req));
}

/** Mounted once in App.tsx to render queued Android dialogs. */
export function AppDialogHost() {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReduceMotion();
  const { height: windowHeight } = useWindowDimensions();
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const push = (req: DialogRequest) => setQueue((prev) => [...prev, req]);
    listeners.add(push);
    if (pendingQueue.length > 0) {
      const drained = pendingQueue.splice(0, pendingQueue.length);
      setQueue((prev) => [...prev, ...drained]);
    }
    return () => {
      listeners.delete(push);
    };
  }, []);

  const current = queue[0] ?? null;

  useEffect(() => {
    if (!current) return;
    if (reduceMotion) {
      anim.setValue(1);
      return;
    }
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, current, reduceMotion]);

  if (Platform.OS === 'ios' || !current) return null;

  const dismiss = (onPress?: () => void) => {
    setQueue((prev) => prev.slice(1));
    if (onPress) {
      // Run callback after modal starts closing so chained alerts or navigation feel smooth.
      setTimeout(onPress, 16);
    }
  };

  const cancelButton = current.buttons.find((b) => b.style === 'cancel');
  const handleBackdropDismiss = () => {
    if (cancelButton) dismiss(cancelButton.onPress);
    else if (current.buttons.length === 1) dismiss(current.buttons[0].onPress);
  };

  // Order buttons naturally: on 2-button horizontal rows, cancel sits on the left;
  // on 3+ vertical stacks, cancel sits at the bottom.
  const orderedButtons = (() => {
    const cancel = current.buttons.filter((b) => b.style === 'cancel');
    const rest = current.buttons.filter((b) => b.style !== 'cancel');
    if (current.buttons.length === 2) return [...cancel, ...rest];
    return [...rest, ...cancel];
  })();

  const isHorizontal = orderedButtons.length === 2;

  const cardScale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={handleBackdropDismiss}
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { backgroundColor: colors.overlay, opacity: anim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleBackdropDismiss} />
        </Animated.View>

        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: colors.panel,
              borderColor: isDark ? colors.line : 'transparent',
              borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
              opacity: anim,
              transform: [{ scale: cardScale }],
            },
          ]}
        >
          <Text style={[styles.title, { color: colors.text }]}>{current.title}</Text>
          {current.message ? (
            // Long text, such as release notes, scrolls so the buttons stay on screen.
            <ScrollView style={[styles.messageScroll, { maxHeight: windowHeight * 0.45 }]}>
              <Text style={[styles.message, { color: colors.secondaryText }]}>{current.message}</Text>
            </ScrollView>
          ) : null}

          <View style={[styles.actions, isHorizontal ? styles.actionsRow : styles.actionsCol]}>
            {orderedButtons.map((btn, index) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';
              const isPrimary = !isCancel && !isDestructive && (orderedButtons.length <= 2 || index === 0);

              const bg = isDestructive
                ? colors.danger
                : isPrimary
                  ? colors.accent
                  : colors.fill;
              const fg = isDestructive || isPrimary ? colors.onAccent : colors.text;

              return (
                <Pressable
                  key={`${btn.text ?? 'btn'}-${index}`}
                  onPress={() => dismiss(btn.onPress)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.button,
                    isHorizontal && styles.buttonFlex,
                    { backgroundColor: bg },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.buttonText,
                      { color: fg, fontWeight: isCancel ? '500' : '600' },
                    ]}
                    numberOfLines={1}
                  >
                    {btn.text ?? t("好的")}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  card: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    elevation: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  messageScroll: {
    flexGrow: 0,
    marginTop: 8,
  },
  actions: {
    marginTop: 20,
    gap: 10,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionsCol: {
    flexDirection: 'column',
  },
  button: {
    height: 44,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonFlex: {
    flex: 1,
  },
  buttonText: {
    fontSize: FontSize.body - 1,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
  },
});

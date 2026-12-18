import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { FontSize, Radius } from '../theme/tokens';

type Props = {
  title: string;
  hint: string;
  bullets?: string[];
  /** False while the screen is hidden: the camera stops and no prompt shows. */
  active: boolean;
  /**
   * Handles a scanned code. Throw an Error with a short message when the
   * code isn't the right one; it is shown under the frame.
   */
  onScan: (data: string) => Promise<void> | void;
  /** Shows a close button (for scanners opened over another page). */
  onClose?: () => void;
  /** Space taken by a tab bar at the bottom. */
  bottomInset?: number;
  /** Extra content pinned to the bottom (e.g. 互传's 重试 card). */
  footer?: ReactNode;
};

type Feedback = { kind: 'working' } | { kind: 'error'; message: string } | null;

/**
 * The one QR scanner used for 互传 and for importing desktop settings: same
 * frame, hint layout, camera permission handling, and feedback (status under
 * the frame plus a haptic for success or failure).
 */
export default function QrScanner({ title, hint, bullets, active, onScan, onClose, bottomInset = 0, footer }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const askedRef = useRef(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // First time: the system prompt, once.
  useEffect(() => {
    if (!active || !permission || permission.granted || !permission.canAskAgain || askedRef.current) return;
    askedRef.current = true;
    void requestPermission();
  }, [active, permission, requestPermission]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (clearTimer.current) clearTimeout(clearTimer.current);
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
    };
  }, []);

  const handle = async (data: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (clearTimer.current) clearTimeout(clearTimer.current);
    if (unlockTimer.current) clearTimeout(unlockTimer.current);
    setFeedback({ kind: 'working' });
    try {
      await onScan(String(data ?? '').trim());
      triggerHaptic('success');
      if (mountedRef.current) setFeedback(null);
    } catch (error) {
      triggerHaptic('error');
      if (mountedRef.current) {
        setFeedback({ kind: 'error', message: error instanceof Error ? error.message : t("这个二维码无法识别") });
        clearTimer.current = setTimeout(() => {
          if (mountedRef.current) setFeedback(null);
        }, 2500);
      }
    } finally {
      // A short pause so the same code isn't read again straight away.
      unlockTimer.current = setTimeout(() => {
        busyRef.current = false;
      }, 1200);
    }
  };

  const closeButton = onClose ? (
    <Pressable
      onPress={onClose}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={t("关闭")}
      style={[styles.close, { top: insets.top + 8 }]}
    >
      <Feather name="x" size={22} color="#fff" />
    </Pressable>
  ) : null;

  if (!permission) return <View style={[styles.fill, styles.dark]} />;

  if (!permission.granted) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background, paddingBottom: bottomInset }]}>
        <Text style={[styles.permTitle, { color: colors.text }]}>{t("需要使用相机")}</Text>
        <Text style={[styles.permBody, { color: colors.secondaryText }]}>
          {t("扫描电脑上的二维码需要相机。\nTieZ 只用相机扫码和拍照发送，不会保存画面。")}
        </Text>
        <Pressable
          onPress={() => (permission.canAskAgain ? void requestPermission() : void Linking.openSettings())}
          accessibilityRole="button"
          style={({ pressed }) => [styles.permButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
        >
          <Text style={[styles.permButtonText, { color: colors.onAccent }]}>
            {permission.canAskAgain ? t("允许使用相机") : t("打开系统设置")}
          </Text>
        </Pressable>
        {onClose ? (
          <Pressable onPress={onClose} hitSlop={8} style={styles.permCancel} accessibilityRole="button">
            <Text style={{ color: colors.secondaryText, fontSize: 15 }}>{t("取消")}</Text>
          </Pressable>
        ) : null}
        {footer}
      </View>
    );
  }

  return (
    <View style={[styles.fill, styles.dark]}>
      {active ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => void handle(data)}
        />
      ) : null}
      <View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, styles.overlay, { paddingTop: insets.top + 48, paddingBottom: bottomInset }]}
      >
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
        <View style={styles.frame}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
        <View style={styles.statusSlot} accessibilityLiveRegion="polite">
          {feedback?.kind === 'working' ? (
            <View style={styles.status}>
              <ActivityIndicator size="small" color="#fff" />
              <Text style={styles.statusText}>{t("正在识别…")}</Text>
            </View>
          ) : feedback?.kind === 'error' ? (
            <View style={styles.status}>
              <Feather name="alert-circle" size={15} color="#ff9f0a" />
              <Text style={styles.statusText}>{feedback.message}</Text>
            </View>
          ) : null}
        </View>
        {bullets?.length ? (
          <View style={styles.bullets}>
            {bullets.map((b) => <Text key={b} style={styles.bullet}>· {b}</Text>)}
          </View>
        ) : null}
      </View>
      {closeButton}
      {footer}
    </View>
  );
}

const WHITE_SOFT = 'rgba(255,255,255,0.78)';
const textShadow = { textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dark: { backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  permTitle: { fontSize: 20, fontWeight: '600', marginBottom: 8 },
  permBody: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 24 },
  permButton: { height: 44, paddingHorizontal: 24, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  permButtonText: { fontSize: FontSize.body, fontWeight: '600' },
  permCancel: { marginTop: 16, padding: 8 },
  pressed: { transform: [{ scale: 0.97 }] },
  overlay: { alignItems: 'center' },
  title: { color: '#fff', fontSize: 20, fontWeight: '600', marginBottom: 8, ...textShadow },
  hint: { color: WHITE_SOFT, fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 32, ...textShadow },
  frame: { width: 240, height: 240, marginTop: 40, marginBottom: 16 },
  corner: { position: 'absolute', width: 36, height: 36, borderColor: '#fff', borderWidth: 3 },
  tl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 20 },
  tr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 20 },
  bl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 20 },
  br: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 20 },
  statusSlot: { minHeight: 36, justifyContent: 'center', marginBottom: 12 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 320,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  statusText: { color: '#fff', fontSize: 14, flexShrink: 1 },
  bullets: { alignSelf: 'stretch', paddingHorizontal: 48, gap: 6 },
  bullet: { color: WHITE_SOFT, fontSize: FontSize.secondary, ...textShadow },
  close: {
    position: 'absolute',
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});

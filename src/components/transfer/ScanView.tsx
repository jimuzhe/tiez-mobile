import { useEffect, useRef } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import FloatingSurface from '../FloatingSurface';
import { setDarkTabBar } from '../../lib/tabBarChrome';

type Props = {
  /** Space the tab bar takes at the bottom (iOS draws content under it). */
  bottomInset: number;
  onScanned: (data: string) => void;
  /** A saved computer that didn't answer; shown as a card with 重试. */
  staleDeviceLabel: string | null;
  retrying: boolean;
  onRetry: () => void;
};

/**
 * 互传 without a working connection: the camera scanner straight away, with
 * the pairing hints over it. Handles the camera permission in place.
 */
export default function ScanView({ bottomInset, onScanned, staleDeviceLabel, retrying, onRetry }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const askedRef = useRef(false);
  const handledRef = useRef(false);

  // First visit: the system prompt, once.
  useEffect(() => {
    if (!focused || !permission || permission.granted || !permission.canAskAgain || askedRef.current) return;
    askedRef.current = true;
    void requestPermission();
  }, [focused, permission, requestPermission]);

  // The camera is black: ask for a matching dark tab bar while it shows.
  const cameraShowing = focused && !!permission?.granted;
  useEffect(() => {
    setDarkTabBar(cameraShowing);
    return () => setDarkTabBar(false);
  }, [cameraShowing]);

  // Allow another scan after leaving the tab and coming back.
  useEffect(() => {
    if (!focused) handledRef.current = false;
  }, [focused]);

  const staleCard = staleDeviceLabel ? (
    <FloatingSurface radius={Radius.sheet} style={[styles.card, { bottom: bottomInset + 12 }]}>
      <View style={styles.cardRow}>
        <View style={styles.cardBody}>
          <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>{staleDeviceLabel}</Text>
          <Text style={[styles.cardText, { color: colors.secondaryText }]}>上次连接 · 需要重新扫码</Text>
        </View>
        <Pressable onPress={onRetry} disabled={retrying} hitSlop={8} accessibilityRole="button" style={styles.retry}>
          {retrying ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Text style={[styles.retryText, { color: colors.accent }]}>重试</Text>
          )}
        </Pressable>
      </View>
    </FloatingSurface>
  ) : null;

  if (!permission) {
    return <View style={[styles.fill, { backgroundColor: colors.background }]} />;
  }

  if (!permission.granted) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background, paddingBottom: bottomInset }]}>
        <Text style={[styles.title, { color: colors.text }]}>需要使用相机</Text>
        <Text style={[styles.body, { color: colors.secondaryText }]}>
          {'扫描电脑上「局域网互传」的二维码需要相机。\nTieZ 只用相机扫码和拍照发送，不会保存画面。'}
        </Text>
        <Pressable
          onPress={() => (permission.canAskAgain ? void requestPermission() : void Linking.openSettings())}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && styles.pressed]}
        >
          <Text style={[styles.buttonText, { color: colors.onAccent }]}>
            {permission.canAskAgain ? '允许使用相机' : '打开系统设置'}
          </Text>
        </Pressable>
        {staleCard}
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: '#000' }]}>
      {focused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (handledRef.current) return;
            handledRef.current = true;
            onScanned(String(data ?? ''));
            // Let a wrong code be followed by another attempt.
            setTimeout(() => { handledRef.current = false; }, 1500);
          }}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, styles.overlay, { paddingTop: insets.top + 48, paddingBottom: bottomInset }]}>
        <Text style={styles.scanTitle}>扫码连接电脑</Text>
        <Text style={styles.scanText}>{'在电脑上打开 TieZ 的「局域网互传」\n扫描屏幕上的二维码'}</Text>
        <View style={styles.frame}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
        <View style={styles.hints}>
          <Text style={styles.hint}>· 手机和电脑需要连同一个 Wi-Fi</Text>
          <Text style={styles.hint}>· 连上后，下次打开会直接进入传输页面</Text>
        </View>
      </View>
      {staleCard}
    </View>
  );
}

const WHITE_SOFT = 'rgba(255,255,255,0.78)';
const textShadow = { textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  title: { fontSize: 20, fontWeight: '600', marginBottom: 8 },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 24 },
  button: { height: 44, paddingHorizontal: 24, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: FontSize.body, fontWeight: '600' },
  pressed: { transform: [{ scale: 0.97 }] },
  overlay: { alignItems: 'center' },
  scanTitle: { color: '#fff', fontSize: 20, fontWeight: '600', marginBottom: 8, ...textShadow },
  scanText: { color: WHITE_SOFT, fontSize: 14, lineHeight: 20, textAlign: 'center', ...textShadow },
  frame: { width: 240, height: 240, marginTop: 48, marginBottom: 32 },
  corner: { position: 'absolute', width: 36, height: 36, borderColor: '#fff', borderWidth: 3 },
  tl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 20 },
  tr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 20 },
  bl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 20 },
  br: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 20 },
  hints: { alignSelf: 'stretch', paddingHorizontal: 48, gap: 6 },
  hint: { color: WHITE_SOFT, fontSize: FontSize.secondary, ...textShadow },
  card: { position: 'absolute', left: 16, right: 16 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 16, paddingRight: 12 },
  cardBody: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 15, fontWeight: '600' },
  cardText: { fontSize: FontSize.secondary, marginTop: 2 },
  retry: { minWidth: 56, height: 34, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 15, fontWeight: '600' },
});

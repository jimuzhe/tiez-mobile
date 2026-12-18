import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import FloatingSurface from '../FloatingSurface';
import QrScanner from '../QrScanner';
import { setDarkTabBar } from '../../lib/tabBarChrome';

type Props = {
  /** Space the tab bar takes at the bottom (iOS draws content under it). */
  bottomInset: number;
  /** Throws with a short message when the code isn't a 互传 code. */
  onScanned: (data: string) => Promise<void>;
  /** A saved computer that didn't answer; shown as a card with 重试. */
  staleDeviceLabel: string | null;
  retrying: boolean;
  onRetry: () => void;
};

/**
 * 互传 without a working connection: the camera scanner straight away, with
 * the pairing hints over it, and a 重试 card for a computer that stopped
 * answering.
 */
export default function ScanView({ bottomInset, onScanned, staleDeviceLabel, retrying, onRetry }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const focused = useIsFocused();
  // Read only to know whether the camera shows; the scanner asks for it.
  const [permission] = useCameraPermissions();

  // The camera is black: ask for a matching dark tab bar while it shows.
  const cameraShowing = focused && !!permission?.granted;
  useEffect(() => {
    setDarkTabBar(cameraShowing);
    return () => setDarkTabBar(false);
  }, [cameraShowing]);

  const staleCard = staleDeviceLabel ? (
    <FloatingSurface radius={Radius.sheet} style={[styles.card, { bottom: bottomInset + 12 }]}>
      <View style={styles.cardRow}>
        <View style={styles.cardBody}>
          <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>{staleDeviceLabel}</Text>
          <Text style={[styles.cardText, { color: colors.secondaryText }]}>{t("连不上时可重试，或扫新码")}</Text>
        </View>
        <Pressable onPress={onRetry} disabled={retrying} hitSlop={8} accessibilityRole="button" style={styles.retry}>
          {retrying ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Text style={[styles.retryText, { color: colors.accent }]}>{t("重试")}</Text>
          )}
        </Pressable>
      </View>
    </FloatingSurface>
  ) : null;

  return (
    <QrScanner
      title={t("扫码连接电脑")}
      hint={t("打开电脑端「局域网互传」扫描二维码")}
      bullets={[t("手机和电脑需要连接同一 Wi-Fi")]}
      active={focused}
      bottomInset={bottomInset}
      onScan={onScanned}
      footer={staleCard}
    />
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 16, right: 16 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 16, paddingRight: 12 },
  cardBody: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 15, fontWeight: '600' },
  cardText: { fontSize: FontSize.secondary, marginTop: 2 },
  retry: { minWidth: 56, height: 34, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 15, fontWeight: '600' },
});

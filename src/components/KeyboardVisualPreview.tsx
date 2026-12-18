import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useReduceMotion } from '../lib/motion';
import { FontSize, Radius } from '../theme/tokens';

const IS_IOS = Platform.OS === 'ios';

/** Animated mock toggle pill matching iOS/Android switch feel. */
function MockSwitch({
  active,
  delay = 0,
  accentColor,
}: {
  active: boolean;
  delay?: number;
  accentColor: string;
}) {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReduceMotion();
  const anim = useRef(new Animated.Value(active && reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (!active) {
      anim.setValue(0);
      return;
    }
    if (reduceMotion) {
      anim.setValue(1);
      return;
    }
    const timer = setTimeout(() => {
      Animated.timing(anim, {
        toValue: 1,
        duration: 360,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    }, delay);
    return () => clearTimeout(timer);
  }, [active, anim, delay, reduceMotion]);

  const trackBg = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)', accentColor],
  });
  const thumbX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 20],
  });

  return (
    <Animated.View style={[styles.switchTrack, { backgroundColor: trackBg }]}>
      <Animated.View style={[styles.switchThumb, { transform: [{ translateX: thumbX }], backgroundColor: '#ffffff' }]} />
    </Animated.View>
  );
}

/**
 * Native-style visual preview showing the exact system toggles to enable
 * (modeled after WeType / Sogou keyboard onboarding).
 */
export function KeyboardEnablePreview({ surface = 'panel' }: { surface?: 'panel' | 'background' }) {
  useLanguage();
  const { colors } = useTheme();
  const switchColor = IS_IOS ? colors.success : colors.accent;
  const frameBg = surface === 'background' ? colors.background : colors.panel;

  if (IS_IOS) {
    return (
      <View style={[styles.frame, { backgroundColor: frameBg, borderColor: colors.line }]}>
        <View style={[styles.navRow, { borderBottomColor: colors.line }]}>
          <View style={styles.navBack}>
            <Feather name="chevron-left" size={16} color={colors.accent} />
            <Text style={[styles.navBackText, { color: colors.accent }]}>TieZ</Text>
          </View>
          <Text style={[styles.navTitle, { color: colors.text }]}>{t("键盘")}</Text>
          <View style={styles.navSpacer} />
        </View>

        <View style={styles.mockList}>
          <View style={styles.mockRow}>
            <Text style={[styles.mockRowLabel, { color: colors.text }]}>{t("剪贴板")}</Text>
            <MockSwitch active delay={260} accentColor={switchColor} />
          </View>
          <View style={[styles.divider, { backgroundColor: colors.line }]} />
          <View style={styles.mockRow}>
            <Text style={[styles.mockRowLabel, { color: colors.text }]}>{t("允许完全访问")}</Text>
            <MockSwitch active={false} accentColor={switchColor} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.frame, { backgroundColor: frameBg, borderColor: colors.line }]}>
      <View style={[styles.androidHeader, { borderBottomColor: colors.line }]}>
        <Text style={[styles.navTitle, { color: colors.text }]}>{t("管理屏幕键盘")}</Text>
      </View>

      <View style={styles.mockList}>
        <View style={styles.mockRow}>
          <Text style={[styles.mockRowMuted, { color: colors.mutedText }]}>{t("系统默认输入法")}</Text>
          <MockSwitch active={false} accentColor={switchColor} />
        </View>
        <View style={[styles.divider, { backgroundColor: colors.line }]} />
        <View style={styles.mockRow}>
          <Text style={[styles.mockRowLabel, { color: colors.text, fontWeight: '600' }]}>{t("TieZ 剪贴板")}</Text>
          <MockSwitch active delay={320} accentColor={switchColor} />
        </View>
      </View>
    </View>
  );
}

/**
 * Minimal keyboard-bar illustration highlighting how to switch keyboards:
 * globe icon on iOS; common Android switch methods (corner grid/keyboard icon,
 * long-press spacebar, globe, or notification shade).
 */
export function KeyboardSwitchHint() {
  useLanguage();
  const { colors } = useTheme();
  if (IS_IOS) {
    return (
      <View style={[styles.hintBar, { backgroundColor: colors.fill }]}>
        <View style={[styles.globePill, { backgroundColor: colors.accent }]}>
          <Feather name="globe" size={14} color={colors.onAccent} />
        </View>
        <Text style={[styles.hintText, { color: colors.secondaryText }]}>{t("打字时轻点键盘左下角地球图标，切换至「TieZ」")}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.androidHintBox, { backgroundColor: colors.fill }]}>
      <View style={styles.androidHintHead}>
        <View style={[styles.globePill, { backgroundColor: colors.accent }]}>
          <Feather name="grid" size={13} color={colors.onAccent} />
        </View>
        <Text style={[styles.androidHintTitle, { color: colors.text }]}>{t("日常打字切换方式")}</Text>
      </View>
      <Text style={[styles.androidHintList, { color: colors.secondaryText }]}>
        {t("· 点屏幕右下角键盘或九宫格小点图标\n· 长按键盘空格键，或点输入法地球图标\n· 下拉通知栏点击「选择输入法」")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: Radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    height: 40,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  androidHeader: {
    paddingHorizontal: 16,
    height: 40,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  navBack: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 64,
  },
  navBackText: {
    fontSize: 14,
  },
  navTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  navSpacer: {
    width: 64,
  },
  mockList: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  mockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
  },
  mockRowLabel: {
    fontSize: FontSize.body,
  },
  mockRowMuted: {
    fontSize: 15,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  switchTrack: {
    width: 44,
    height: 26,
    borderRadius: Radius.pill,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  hintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: Radius.list,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  globePill: {
    width: 26,
    height: 26,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintText: {
    flex: 1,
    fontSize: FontSize.secondary,
    lineHeight: 18,
  },
  androidHintBox: {
    borderRadius: Radius.list,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  androidHintHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  androidHintTitle: {
    fontSize: FontSize.secondary,
    fontWeight: '600',
  },
  androidHintList: {
    fontSize: FontSize.secondary,
    lineHeight: 20,
    paddingLeft: 2,
  },
});

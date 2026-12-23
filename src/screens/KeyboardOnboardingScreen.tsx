import { useLanguage } from '../i18n/language';
import { getLanguage, t } from '../i18n/core.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { FontSize, Radius, Space } from '../theme/tokens';
import {
  getIosKeyboardFullAccessSeenAt,
  isAndroidKeyboardAdded,
  isAndroidKeyboardSelected,
  isIosKeyboardAdded,
  openAndroidKeyboardSettings,
  setKeyboardClipboardEnabled,
  showAndroidInputMethodPicker,
} from '../lib/keyboardClipboard';
import { markKeyboardOnboardingSeen } from '../lib/onboarding';
import { syncKeyboardAutoRefreshIfEligible } from '../lib/sync';
import { KeyboardEnablePreview, KeyboardSwitchHint } from '../components/KeyboardVisualPreview';
import { showAlert } from '../components/AppDialog';
import type { RootStackParamList } from '../navigation/AppNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'KeyboardOnboarding'>;

const IS_ANDROID = Platform.OS === 'android';
const IS_IOS = Platform.OS === 'ios';

/**
 * First-launch keyboard onboarding modeled after WeType / Sogou:
 * single-focus 2-step flow with native toggle illustrations and automatic
 * progression once the user returns from system settings.
 */
export default function KeyboardOnboardingScreen({ navigation }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<1 | 2>(1);
  const [testValue, setTestValue] = useState('');
  const [androidSelected, setAndroidSelected] = useState(false);
  // iOS: came back from Settings and the keyboard still isn't listed.
  const [iosNotAdded, setIosNotAdded] = useState(false);
  // iOS: the keyboard reported Full Access while this guide was open.
  const [iosFullAccess, setIosFullAccess] = useState(false);
  const openedAtRef = useRef(Date.now());

  const openedSettingsRef = useRef(false);
  const inputRef = useRef<TextInput>(null);
  const pickerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshAndroidStatus = useCallback(async () => {
    if (!IS_ANDROID) return;
    const [added, selected] = await Promise.all([
      isAndroidKeyboardAdded().catch(() => false),
      isAndroidKeyboardSelected().catch(() => false),
    ]);
    setAndroidSelected(selected);
    if (added) {
      setStep(2);
    }
  }, []);

  // iOS can't be asked directly; when it can't tell (null), coming back from
  // Settings still moves on, as before, so nobody gets stuck on step 1.
  const refreshIosStatus = useCallback(async (backFromSettings: boolean) => {
    if (!IS_IOS) return;
    const added = await isIosKeyboardAdded();
    if (added === true || (added === null && backFromSettings)) {
      setIosNotAdded(false);
      setStep(2);
    } else if (added === false && backFromSettings) {
      setIosNotAdded(true);
    }
  }, []);

  useEffect(() => {
    if (IS_ANDROID) {
      void refreshAndroidStatus();
    } else {
      void refreshIosStatus(false);
    }
    const appSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (IS_ANDROID) {
        void refreshAndroidStatus();
      } else if (openedSettingsRef.current) {
        openedSettingsRef.current = false;
        void refreshIosStatus(true);
      }
    });
    const kbSub = IS_ANDROID ? Keyboard.addListener('keyboardDidShow', () => void refreshAndroidStatus()) : null;
    return () => {
      appSub.remove();
      kbSub?.remove();
      if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
      if (recheckTimerRef.current) clearTimeout(recheckTimerRef.current);
    };
  }, [refreshAndroidStatus, refreshIosStatus]);

  // The keyboard records Full Access when it opens; check while trying it out.
  useEffect(() => {
    if (!IS_IOS || step !== 2 || iosFullAccess) return;
    const check = () => {
      void getIosKeyboardFullAccessSeenAt().then((seenAt) => {
        if (seenAt !== null && seenAt >= openedAtRef.current) setIosFullAccess(true);
      });
    };
    check();
    const timer = setInterval(check, 1500);
    return () => clearInterval(timer);
  }, [step, iosFullAccess]);

  const finish = async () => {
    triggerHaptic('light');
    await markKeyboardOnboardingSeen();
    navigation.replace('Tabs');
  };

  const handleOpenSettings = async () => {
    triggerHaptic();
    openedSettingsRef.current = true;
    try {
      await setKeyboardClipboardEnabled(true);
      await syncKeyboardAutoRefreshIfEligible();
    } catch {
      // Best-effort: never block opening system settings.
    }
    if (IS_ANDROID) {
      openAndroidKeyboardSettings().catch(() => {
        showAlert(t("无法打开系统设置"), t("请手动前往系统「语言与输入法」开启「TieZ 剪贴板」。"));
      });
    } else {
      void Linking.openSettings();
    }
  };

  const handlePickAndroidKeyboard = () => {
    triggerHaptic();
    inputRef.current?.focus();
    if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
    pickerTimerRef.current = setTimeout(() => {
      void showAndroidInputMethodPicker();
      if (recheckTimerRef.current) clearTimeout(recheckTimerRef.current);
      recheckTimerRef.current = setTimeout(() => void refreshAndroidStatus(), 900);
    }, 180);
  };

  const openPrivacyPolicy = () => {
    triggerHaptic('light');
    if (IS_IOS) {
      navigation.navigate('PrivacyPolicy');
      return;
    }
    // The in-app policy is written for iOS; the website one covers Android.
    const chinese = getLanguage().startsWith('zh');
    void Linking.openURL('https://tiezapp.com/' + (chinese ? 'zh/privacy' : 'privacy')).catch(() => {});
  };
  // Without an argument the slot stays in place, so the link follows each language's word order.
  const [consentBefore, consentAfter] = t("继续即同意{0}和匿名统计").split('{0}');

  const tryReady = testValue.trim().length > 0 || (IS_ANDROID && androidSelected);

  return (
    <KeyboardAvoidingView
      behavior={IS_IOS ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top }]}
    >
      <View style={styles.topBar}>
        <View style={styles.topSide}>
          {step === 2 ? (
            <Pressable
              onPress={() => {
                triggerHaptic('light');
                setStep(1);
              }}
              hitSlop={12}
              accessibilityRole="button"
              style={styles.backBtn}
            >
              <Feather name="chevron-left" size={18} color={colors.secondaryText} />
              <Text style={[styles.topActionText, { color: colors.secondaryText }]}>{t("上一步")}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.dots} accessible accessibilityLabel={t("第 {0} 步，共 2 步", step)}>
          {[1, 2].map((n) => {
            const active = step === n;
            return (
              <View
                key={n}
                style={[
                  styles.dot,
                  active ? styles.dotActive : undefined,
                  { backgroundColor: active ? colors.accent : colors.fill },
                ]}
              />
            );
          })}
        </View>

        <View style={[styles.topSide, styles.topSideRight]}>
          <Pressable
            onPress={() => void finish()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t("跳过引导")}
            style={styles.skipBtn}
          >
            <Text style={[styles.topActionText, { color: colors.secondaryText }]}>{t("跳过")}</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {step === 1 ? (
          <View style={styles.stepBody}>
            <View style={styles.hero}>
              <Image source={require('../../assets/icon.png')} style={styles.appIcon} />
              <Text style={[styles.title, { color: colors.text }]}>{t("开启 TieZ 键盘")}</Text>
              <Text style={[styles.subtitle, { color: colors.secondaryText }]}>
                {IS_IOS
                  ? t("在设置里点「键盘」，打开「剪贴板」，打字时就能直接粘贴最近的记录。") + '\n' + t("「允许完全访问」可以先不开。")
                  : t("在系统输入法中勾选「TieZ 剪贴板」")}
              </Text>
            </View>

            <View style={styles.previewWrap}>
              <KeyboardEnablePreview />
            </View>

            {iosNotAdded ? (
              <View style={styles.readyRow}>
                <Feather name="alert-circle" size={16} color={colors.secondaryText} />
                <Text style={[styles.readyText, { color: colors.secondaryText }]}>
                  {t("还没检测到 TieZ 键盘，请在设置里点「键盘」打开「剪贴板」")}
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.stepBody}>
            <View style={styles.heroCompact}>
              <Text style={[styles.title, { color: colors.text }]}>{t("切到 TieZ 试一试")}</Text>
              <Text style={[styles.subtitle, { color: colors.secondaryText }]}>
                {IS_IOS
                  ? t("点下方输入框，按左下角地球图标切换")
                  : t("切到「TieZ 剪贴板」，点击记录即可粘贴")}
              </Text>
            </View>

            <View style={[styles.tryCard, { backgroundColor: colors.panel }]}>
              <View style={styles.testBoxWrap}>
                <TextInput
                  ref={inputRef}
                  value={testValue}
                  onChangeText={setTestValue}
                  onFocus={() => void refreshAndroidStatus()}
                  placeholder={t("试贴一条记录…")}
                  placeholderTextColor={colors.mutedText}
                  multiline
                  style={[styles.testInput, { color: colors.text, backgroundColor: colors.fill }]}
                />
                {testValue.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      triggerHaptic('light');
                      setTestValue('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t("清空试贴内容")}
                    hitSlop={8}
                    style={styles.clearBtn}
                  >
                    <Feather name="x-circle" size={18} color={colors.mutedText} />
                  </Pressable>
                ) : null}
              </View>

              {tryReady ? (
                <View style={styles.readyRow}>
                  <Feather name="check-circle" size={16} color={colors.success} />
                  <Text style={[styles.readyText, { color: colors.success }]}>{t("试贴成功")}</Text>
                </View>
              ) : null}

              {iosFullAccess ? (
                <View style={styles.readyRow}>
                  <Feather name="check-circle" size={16} color={colors.success} />
                  <Text style={[styles.readyText, { color: colors.success }]}>{t("已允许完全访问")}</Text>
                </View>
              ) : null}

              {IS_ANDROID ? (
                <Pressable
                  onPress={handlePickAndroidKeyboard}
                  accessibilityRole="button"
                  android_ripple={{ color: colors.fill }}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    { backgroundColor: colors.fill },
                    pressed && IS_IOS && styles.pressed,
                  ]}
                >
                  <Feather name="grid" size={16} color={colors.text} />
                  <Text style={[styles.secondaryBtnText, { color: colors.text }]}>{t("选择「TieZ 剪贴板」")}</Text>
                </Pressable>
              ) : null}

              <KeyboardSwitchHint />
            </View>
          </View>
        )}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, 16) + 8, backgroundColor: colors.background },
        ]}
      >
        {step === 1 ? (
          <>
            <Pressable
              onPress={() => void handleOpenSettings()}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: colors.accent },
                pressed && IS_IOS && styles.pressed,
              ]}
            >
              <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
                {IS_ANDROID ? t("前往系统启用") : t("前往设置开启")}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                triggerHaptic('light');
                setStep(2);
              }}
              hitSlop={8}
              accessibilityRole="button"
              style={styles.subAction}
            >
              <Text style={[styles.subActionText, { color: colors.secondaryText }]}>{t("已开启，去试一试")}</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => void finish()}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: colors.accent },
              pressed && IS_IOS && styles.pressed,
            ]}
          >
            <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
              {t("完成")}
            </Text>
          </Pressable>
        )}
        <Text style={[styles.consent, { color: colors.mutedText }]}>
          {t("TieZ 不收集你的剪贴板内容，代码开源可查") + '\n' + consentBefore}
          <Text
            onPress={openPrivacyPolicy}
            accessibilityRole="link"
            style={styles.consentLink}
          >
            {t("《隐私政策》")}
          </Text>
          {consentAfter}
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.page,
    height: 44,
  },
  topSide: {
    width: 80,
    alignItems: 'flex-start',
  },
  topSideRight: {
    alignItems: 'flex-end',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  skipBtn: {
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  topActionText: {
    fontSize: 15,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: Radius.pill,
  },
  dotActive: {
    width: 18,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Space.page + 4,
    paddingVertical: 20,
  },
  stepBody: {
    gap: 28,
  },
  hero: {
    alignItems: 'center',
    gap: 10,
  },
  heroCompact: {
    alignItems: 'center',
    gap: 8,
  },
  appIcon: {
    width: 58,
    height: 58,
    borderRadius: 15,
    marginBottom: 4,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  previewWrap: {
    width: '100%',
  },
  tryCard: {
    borderRadius: Radius.sheet,
    padding: 16,
    gap: 12,
  },
  testBoxWrap: {
    position: 'relative',
  },
  testInput: {
    borderRadius: Radius.list,
    paddingHorizontal: 14,
    paddingVertical: 12,
    paddingRight: 36,
    minHeight: 84,
    fontSize: FontSize.body,
    textAlignVertical: 'top',
  },
  clearBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    padding: 4,
  },
  readyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  consent: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  consentLink: {
    textDecorationLine: 'underline',
  },
  readyText: {
    fontSize: 14,
    fontWeight: '500',
  },
  secondaryBtn: {
    height: 44,
    borderRadius: Radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: Space.page + 4,
    paddingTop: 12,
    gap: 10,
  },
  primaryBtn: {
    height: 50,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: FontSize.body,
    fontWeight: '600',
  },
  subAction: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  subActionText: {
    fontSize: 14,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
});

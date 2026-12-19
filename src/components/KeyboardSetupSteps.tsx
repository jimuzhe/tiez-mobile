import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { FontSize, Radius, Space } from '../theme/tokens';
import {
  isAndroidKeyboardAdded,
  isAndroidKeyboardSelected,
  isIosKeyboardAdded,
  openAndroidKeyboardSettings,
  setKeyboardClipboardEnabled,
  showAndroidInputMethodPicker,
} from '../lib/keyboardClipboard';
import { KeyboardEnablePreview, KeyboardSwitchHint } from './KeyboardVisualPreview';
import { syncKeyboardAutoRefreshIfEligible } from '../lib/sync';
import { showAlert } from './AppDialog';

const IS_ANDROID = Platform.OS === 'android';
const IOS = Platform.OS === 'ios';

type Props = {
  /** Called before opening system settings; defaults to enabling keyboard history best-effort. */
  onPrepareKeyboard?: () => Promise<void> | void;
  /** Notifies parent when the user finishes at least one setup step. */
  onProgressChange?: (ready: boolean) => void;
};

function StepHeader({
  step,
  title,
  done,
  doneLabel,
}: {
  step: number;
  title: string;
  done?: boolean;
  doneLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.stepHeader}>
      <View style={[styles.stepBadge, { backgroundColor: done ? colors.success : colors.accent }]}>
        {done ? (
          <Feather name="check" size={13} color={colors.onAccent} />
        ) : (
          <Text style={[styles.stepNum, { color: colors.onAccent }]}>{step}</Text>
        )}
      </View>
      <Text style={[styles.stepTitle, { color: colors.text }]}>{title}</Text>
      {done && doneLabel ? (
        <Text style={[styles.doneTag, { color: colors.success }]}>{doneLabel}</Text>
      ) : null}
    </View>
  );
}

/**
 * Compact two-step keyboard guide used inside Settings → 添加键盘引导,
 * sharing the same visual toggle illustrations as first-launch onboarding.
 */
export default function KeyboardSetupSteps({ onPrepareKeyboard, onProgressChange }: Props) {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();

  const inputRef = useRef<TextInput>(null);
  const pickerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [testValue, setTestValue] = useState('');
  const [androidAdded, setAndroidAdded] = useState<boolean | null>(null);
  const [androidSelected, setAndroidSelected] = useState(false);
  const [iosAdded, setIosAdded] = useState<boolean | null>(null);

  const refreshStatus = useCallback(() => {
    if (!IS_ANDROID) {
      isIosKeyboardAdded()
        .then(setIosAdded)
        .catch(() => {});
      return;
    }
    isAndroidKeyboardAdded()
      .then(setAndroidAdded)
      .catch(() => {});
    isAndroidKeyboardSelected()
      .then(setAndroidSelected)
      .catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshStatus();
    }, [refreshStatus]),
  );

  useEffect(() => {
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshStatus();
    });
    const kbSub = IS_ANDROID ? Keyboard.addListener('keyboardDidShow', refreshStatus) : null;
    return () => {
      appSub.remove();
      kbSub?.remove();
      if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
      if (recheckTimerRef.current) clearTimeout(recheckTimerRef.current);
    };
  }, [refreshStatus]);

  // iOS: null (can't tell) leaves step 1 unticked, as before.
  const step1Done = IS_ANDROID ? androidAdded === true : iosAdded === true;
  const step2Done = testValue.trim().length > 0 || (IS_ANDROID && androidSelected);

  useEffect(() => {
    onProgressChange?.(step1Done || step2Done);
  }, [onProgressChange, step1Done, step2Done]);

  const handleOpenSystemSettings = async () => {
    triggerHaptic();
    try {
      if (onPrepareKeyboard) {
        await onPrepareKeyboard();
      } else {
        await setKeyboardClipboardEnabled(true);
        await syncKeyboardAutoRefreshIfEligible();
      }
    } catch {
      // Best-effort: never block jumping to system settings.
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
      recheckTimerRef.current = setTimeout(refreshStatus, 900);
    }, 180);
  };

  return (
    <View style={styles.list}>
      <View style={[styles.card, { backgroundColor: colors.panel }]}>
        <StepHeader
          step={1}
          title={IS_ANDROID ? t("在系统启用「TieZ 剪贴板」") : t("在系统开启「TieZ」键盘")}
          done={step1Done}
          doneLabel={t("已启用")}
        />

        <Text style={[styles.body, { color: colors.secondaryText }]}>
          {IS_ANDROID
            ? t("在系统输入法列表中勾选「TieZ 剪贴板」。")
            : t("点「键盘」打开「剪贴板」，与键盘共享最近记录。「允许完全访问」可选，仅在线拉取、复制图片或富文本等功能需要。")}
        </Text>

        {!step1Done ? <KeyboardEnablePreview surface="background" /> : null}

        <Pressable
          onPress={() => void handleOpenSystemSettings()}
          accessibilityRole="button"
          android_ripple={{ color: colors.fill }}
          style={({ pressed }) => [
            styles.actionBtn,
            step1Done ? { backgroundColor: colors.fill } : { backgroundColor: colors.accent },
            pressed && IOS && styles.pressed,
          ]}
        >
          {step1Done ? <Feather name="sliders" size={16} color={colors.text} /> : null}
          <Text
            style={[
              styles.actionBtnText,
              { color: step1Done ? colors.text : colors.onAccent },
            ]}
          >
            {step1Done ? t("查看系统输入法设置") : IS_ANDROID ? t("前往系统启用") : t("前往设置开启")}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: colors.panel }]}>
        <StepHeader
          step={2}
          title={t("切换并试贴")}
          done={step2Done}
          doneLabel={testValue.trim().length > 0 ? t("已试贴") : t("已切换")}
        />

        <View style={styles.testBoxWrap}>
          <TextInput
            ref={inputRef}
            value={testValue}
            onChangeText={setTestValue}
            onFocus={refreshStatus}
            placeholder={t("试贴一条记录…")}
            placeholderTextColor={colors.mutedText}
            multiline
            style={[
              styles.testInput,
              { color: colors.text, backgroundColor: colors.fill },
            ]}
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

        {IS_ANDROID ? (
          <Pressable
            onPress={handlePickAndroidKeyboard}
            accessibilityRole="button"
            android_ripple={{ color: colors.fill }}
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: colors.fill },
              pressed && IOS && styles.pressed,
            ]}
          >
            <Feather name="grid" size={16} color={colors.text} />
            <Text style={[styles.actionBtnText, { color: colors.text }]}>{t("选择「TieZ 剪贴板」")}</Text>
          </Pressable>
        ) : null}

        <KeyboardSwitchHint />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 14,
  },
  card: {
    marginHorizontal: Space.page,
    borderRadius: Radius.list,
    padding: 16,
    gap: 12,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepTitle: {
    flex: 1,
    fontSize: FontSize.body,
    fontWeight: '600',
  },
  doneTag: {
    fontSize: FontSize.secondary,
    fontWeight: '600',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  actionBtn: {
    height: 44,
    borderRadius: Radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  actionBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
  testBoxWrap: {
    position: 'relative',
  },
  testInput: {
    borderRadius: Radius.list,
    paddingHorizontal: 12,
    paddingVertical: 11,
    paddingRight: 36,
    minHeight: 68,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  clearBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    padding: 4,
  },
});

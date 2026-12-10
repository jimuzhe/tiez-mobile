import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { FontSize, Radius, Space } from '../../theme/tokens';
import { isWebDavConfigured } from '../../lib/sync';
import {
  isAndroidKeyboardSelected,
  showAndroidInputMethodPicker,
} from '../../lib/keyboardClipboard';
import { useSettings } from './SettingsModel';
import { FormBlock, Group, Note, PrimaryButton, SecondaryButton, SettingsPage } from './ui';
import type { SettingsStackParamList } from './SettingsStack';

type Props = NativeStackScreenProps<SettingsStackParamList, 'KeyboardGuide'>;

const IS_ANDROID = Platform.OS === 'android';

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
      <View
        style={[
          styles.stepBadge,
          { backgroundColor: done ? colors.success : colors.accent },
        ]}
      >
        {done ? (
          <Feather name="check" size={14} color={colors.onAccent} />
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

/** 分步引导用户启用、切换并试用 TieZ 剪贴板键盘（Android / iOS 自适应）。 */
export default function KeyboardGuide({ navigation }: Props) {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();

  const inputRef = useRef<TextInput>(null);
  const pickerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [testValue, setTestValue] = useState('');
  const [androidSelected, setAndroidSelected] = useState(false);

  const refreshStatus = useCallback(() => {
    if (!IS_ANDROID) return;
    s.refreshAndroidKeyboardStatus().catch(() => {});
    isAndroidKeyboardSelected()
      .then(setAndroidSelected)
      .catch(() => {});
  }, [s]);

  useFocusEffect(
    useCallback(() => {
      refreshStatus();
    }, [refreshStatus]),
  );

  useEffect(() => {
    if (!IS_ANDROID) return;
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshStatus();
    });
    const kbSub = Keyboard.addListener('keyboardDidShow', () => {
      refreshStatus();
    });
    return () => {
      appSub.remove();
      kbSub.remove();
      if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
      if (recheckTimerRef.current) clearTimeout(recheckTimerRef.current);
    };
  }, [refreshStatus]);

  const handleOpenSystemSettings = () => {
    if (IS_ANDROID) {
      s.openSystemKeyboardSettings();
    } else {
      triggerHaptic();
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
      recheckTimerRef.current = setTimeout(() => {
        refreshStatus();
      }, 900);
    }, 180);
  };

  const webDavReady = s.syncSettings ? isWebDavConfigured(s.syncSettings) : false;
  const step1Done = IS_ANDROID ? s.androidKeyboardAdded === true : false;
  const step2Done = testValue.trim().length > 0 || (IS_ANDROID && androidSelected);
  const step3Done = s.keyboardHistoryEnabled === true && s.keyboardAutoRefresh;
  const busy = s.isTogglingKeyboard || s.isSaving;

  return (
    <SettingsPage>
      <View style={styles.hero}>
        <View style={[styles.heroIcon, { backgroundColor: colors.fill }]}>
          <Feather name="clipboard" size={24} color={colors.accent} />
        </View>
        <Text style={[styles.heroTitle, { color: colors.text }]}>启用 TieZ 剪贴板键盘</Text>
        <Text style={[styles.heroSubtitle, { color: colors.secondaryText }]}>
          在任意应用的输入框里，一键粘贴电脑同步过来的文字、代码与图片。
        </Text>
      </View>

      <Group>
        <FormBlock>
          <StepHeader
            step={1}
            title={IS_ANDROID ? '在系统启用「TieZ 剪贴板」' : '在系统添加「TieZ」键盘'}
            done={step1Done}
            doneLabel="已启用"
          />
          <Text style={[styles.body, { color: colors.secondaryText }]}>
            {IS_ANDROID
              ? '前往系统「语言与输入法 / 管理键盘」，勾选开启「TieZ 剪贴板」后返回本页，状态会自动更新。'
              : '打开系统「设置 → 通用 → 键盘 → 键盘 → 添加新键盘」，选择「TieZ」。如需自动拉取 WebDAV 或复制图片，再点进「TieZ」打开「允许完全访问」。'}
          </Text>
          {step1Done ? (
            <SecondaryButton label="查看系统输入法设置" icon="sliders" onPress={handleOpenSystemSettings} />
          ) : (
            <PrimaryButton
              label={IS_ANDROID ? '前往系统启用' : '打开系统设置'}
              onPress={handleOpenSystemSettings}
            />
          )}
        </FormBlock>
      </Group>

      <Group>
        <FormBlock>
          <StepHeader
            step={2}
            title="切换并试贴一条记录"
            done={step2Done}
            doneLabel={testValue.trim().length > 0 ? '已试贴' : '已切换'}
          />
          <Text style={[styles.body, { color: colors.secondaryText }]}>
            {IS_ANDROID
              ? '点下方按钮可直接调起系统输入法列表选择「TieZ 剪贴板」。日常打字时，点屏幕右下角系统小键盘图标（或输入法地球键）即可切出。'
              : '轻点下方输入框呼出键盘，再点左下角地球图标切换到「TieZ - 剪贴板」，点按任意记录即可插入。'}
          </Text>
          <View style={styles.testBoxWrap}>
            <TextInput
              ref={inputRef}
              value={testValue}
              onChangeText={setTestValue}
              onFocus={refreshStatus}
              placeholder="点这里呼出键盘，试着插入一条内容…"
              placeholderTextColor={colors.mutedText}
              multiline
              style={[
                styles.testInput,
                { color: colors.text, backgroundColor: colors.fill, borderColor: colors.line },
              ]}
            />
            {testValue.length > 0 ? (
              <Pressable
                onPress={() => {
                  triggerHaptic('light');
                  setTestValue('');
                }}
                accessibilityRole="button"
                accessibilityLabel="清空试贴内容"
                style={styles.clearBtn}
              >
                <Feather name="x-circle" size={18} color={colors.mutedText} />
              </Pressable>
            ) : null}
          </View>
          {IS_ANDROID ? (
            <SecondaryButton
              label={step1Done ? '选择输入法试贴' : '调起输入法选择器'}
              icon="globe"
              onPress={handlePickAndroidKeyboard}
            />
          ) : null}
          {IS_ANDROID ? (
            <Note>
              部分国产手机若隐藏了「全面屏手势提示线」，右下角小键盘切换按钮也会被隐藏；如需更顺手，可在「设置 → 键盘」保持开启「输入后自动切回原输入法」。
            </Note>
          ) : null}
        </FormBlock>
      </Group>

      <Group>
        <FormBlock>
          <StepHeader
            step={3}
            title="开启同步与自动拉取"
            done={step3Done}
            doneLabel="已就绪"
          />
          <Text style={[styles.body, { color: colors.secondaryText }]}>
            {step3Done
              ? '键盘剪贴板历史与 WebDAV 自动拉取均已开启，切出键盘时会自动拉取电脑端最新记录。'
              : !s.keyboardHistoryEnabled
                ? '先开启「键盘剪贴板历史」，允许 TieZ 将最近 20 条记录缓存给键盘使用。'
                : webDavReady
                  ? '你已配置 WebDAV 同步。开启「键盘自动拉取」后，切到键盘无需先打开主应用也能自动刷新记录。'
                  : '配置 WebDAV 云端同步后，即可在切出键盘时自动拉取电脑端最新剪贴板记录。'}
          </Text>
          {!s.keyboardHistoryEnabled ? (
            <PrimaryButton
              label="开启键盘剪贴板历史"
              busy={busy}
              onPress={() => void s.toggleKeyboardHistory(true)}
            />
          ) : !s.keyboardAutoRefresh ? (
            webDavReady ? (
              <PrimaryButton
                label="开启键盘自动拉取"
                busy={busy}
                onPress={() => void s.toggleKeyboardAutoRefresh(true)}
              />
            ) : (
              <SecondaryButton
                label="前往配置 WebDAV 同步"
                icon="cloud"
                onPress={() => {
                  triggerHaptic('light');
                  navigation.navigate('CloudSync');
                }}
              />
            )
          ) : null}
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    paddingHorizontal: Space.page * 1.5,
    paddingTop: 12,
    paddingBottom: 20,
  },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 6,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepTitle: {
    flex: 1,
    fontSize: FontSize.body,
    fontWeight: '600',
  },
  doneTag: {
    fontSize: 13,
    fontWeight: '600',
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
  testBoxWrap: {
    position: 'relative',
  },
  testInput: {
    borderRadius: Radius.list,
    borderWidth: StyleSheet.hairlineWidth,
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

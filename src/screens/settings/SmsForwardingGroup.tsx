import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { t } from '../../i18n/core.ts';
import AppSwitch from '../../components/AppSwitch';
import { showAlert } from '../../components/AppDialog';
import { useHaptics } from '../../context/HapticContext';
import {
  disableSmsForwarding,
  enableSmsForwarding,
  getSmsCodeRules,
  getSmsForwardingState,
  requestIgnoreBatteryOptimizations,
  type SmsForwardingState,
} from '../../lib/smsForwarding';
import { Group, Row } from './ui';
import type { SettingsStackParamList } from './SettingsStack';

/**
 * Android: forward SMS verification codes to the computer over MQTT. Shown under the MQTT
 * settings because it uses them; usable only once they're saved.
 */
export default function SmsForwardingGroup({ mqttReady }: { mqttReady: boolean }) {
  const { triggerHaptic } = useHaptics();
  const [state, setState] = useState<SmsForwardingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [customRules, setCustomRules] = useState(false);
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList>>();

  // Back from the rules page: show whether custom rules are now in use.
  useFocusEffect(useCallback(() => {
    getSmsCodeRules()
      .then((rules) => setCustomRules(rules.keywords.length > 0 || rules.pattern.length > 0))
      .catch(() => {});
  }, []));

  const refresh = useCallback(() => {
    getSmsForwardingState().then(setState).catch(() => {});
  }, []);

  // Coming back from system settings may have changed the permission or battery setting.
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const on = !!state?.enabled && !!state.permissionGranted;

  const askBattery = () => {
    showAlert(
      t("允许 TieZ 在后台运行"),
      t("否则手机闲置一段时间后，系统可能会拦下网络，验证码要等你打开手机才发出。"),
      [
        { text: t("以后再说"), style: 'cancel' },
        { text: t("去允许"), onPress: () => void requestIgnoreBatteryOptimizations().then(refresh) },
      ],
    );
  };

  const toggle = async (value: boolean) => {
    if (busy) return;
    triggerHaptic();
    setBusy(true);
    try {
      if (!value) {
        await disableSmsForwarding();
        return;
      }
      const result = await enableSmsForwarding();
      if (result === 'blocked') {
        showAlert(t("需要短信权限"), t("请在系统设置里允许 TieZ 接收短信。"), [
          { text: t("取消"), style: 'cancel' },
          { text: t("去设置"), onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      if (result === 'enabled') {
        const next = await getSmsForwardingState();
        if (next && !next.batteryOptimizationIgnored) askBattery();
      }
    } catch (error) {
      showAlert(t("设置失败"), error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  if (!state) return null;

  return (
    <Group
      title={t("短信验证码")}
      footer={mqttReady
        ? t("收到带验证码的短信时，自动把验证码发到电脑，不发送短信全文。手机重启后要先解锁一次才会转发。")
        : t("先保存上面的 MQTT 配置，才能开启。")}
    >
      <Row
        icon="message-square"
        label={t("自动转发短信验证码")}
        disabled={!mqttReady && !on}
        right={
          <AppSwitch
            accessibilityLabel={t("自动转发短信验证码")}
            value={on}
            disabled={busy || (!mqttReady && !on)}
            onValueChange={(value) => void toggle(value)}
          />
        }
      />
      {state.enabled && !state.permissionGranted ? (
        <Row icon="alert-circle" label={t("短信权限已关闭，点此重新开启")} chevron onPress={() => void toggle(true)} />
      ) : null}
      {on && !state.batteryOptimizationIgnored ? (
        <Row icon="battery" label={t("允许后台运行")} value={t("未允许")} chevron onPress={askBattery} />
      ) : null}
      {on ? (
        <Row
          icon="filter"
          label={t("识别规则")}
          value={customRules ? t("已自定义") : t("默认")}
          chevron
          onPress={() => navigation.navigate('SmsRules')}
        />
      ) : null}
      {on ? (
        <Row icon="settings" label={t("自启动等系统设置")} chevron onPress={() => void Linking.openSettings()} />
      ) : null}
    </Group>
  );
}

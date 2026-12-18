import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import QrScanner from '../../components/QrScanner';
import { showAlert } from '../../components/AppDialog';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { FontSize, Radius, Space } from '../../theme/tokens';
import {
  isMqttConfigured,
  isWebDavConfigured,
  testMqttConnection,
  testWebDavConnection,
  type MqttProtocol,
} from '../../lib/sync';
import { isShortcutReady, nativeMqttAvailable } from '../../lib/shortcutRelay';
import { smsForwardingAvailable } from '../../lib/smsForwarding';
import SmsForwardingGroup from './SmsForwardingGroup';
import { useSettings, type ConfigScanKind } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SecondaryButton, SettingsPage } from './ui';

type WebDavDraft = {
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
  webdavBasePath: string;
};

type MqttDraft = {
  mqttServer: string;
  mqttPort: string;
  mqttProtocol: MqttProtocol;
  mqttUsername: string;
  mqttPassword: string;
  mqttWsPath: string;
  mqttClientId: string;
  mqttTopic: string;
};

const EMPTY_WEBDAV: WebDavDraft = {
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  webdavBasePath: 'tiez-sync',
};

const WS_PROTOCOLS = ['ws://', 'wss://'] as const;
const MQTT_PROTOCOLS = ['mqtt://', 'mqtts://', 'ws://', 'wss://'] as const;

const EMPTY_MQTT: MqttDraft = {
  mqttServer: '',
  mqttPort: '443',
  mqttProtocol: 'wss://',
  mqttUsername: '',
  mqttPassword: '',
  mqttWsPath: '/mqtt',
  mqttClientId: '',
  mqttTopic: '',
};

/** 云端同步: clean segmented WebDAV / MQTT views with smart QR import and collapsible MQTT advanced fields. */
export default function CloudSyncSettings() {
  useLanguage();
  const { colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const sync = s.syncSettings;

  const [tab, setTab] = useState<ConfigScanKind>('webdav');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [showMqttAdvanced, setShowMqttAdvanced] = useState(false);
  const [webdav, setWebdav] = useState<WebDavDraft>(EMPTY_WEBDAV);
  const [mqtt, setMqtt] = useState<MqttDraft>(EMPTY_MQTT);
  const [testingWebDav, setTestingWebDav] = useState(false);
  const [testingMqtt, setTestingMqtt] = useState(false);
  const [shortcutReady, setShortcutReady] = useState(false);

  // Sync local drafts when persisted settings load or change (e.g. after QR import).
  useEffect(() => {
    if (!sync) return;
    setWebdav({
      webdavUrl: sync.webdavUrl,
      webdavUsername: sync.webdavUsername,
      webdavPassword: sync.webdavPassword,
      webdavBasePath: sync.webdavBasePath,
    });
    setMqtt({
      mqttServer: sync.mqttServer,
      mqttPort: sync.mqttPort,
      mqttProtocol: sync.mqttProtocol,
      mqttUsername: sync.mqttUsername,
      mqttPassword: sync.mqttPassword,
      mqttWsPath: sync.mqttWsPath,
      mqttClientId: sync.mqttClientId,
      mqttTopic: sync.mqttTopic,
    });
  }, [sync]);

  // Saving and QR import both change `sync`, and both update the shortcut's copy.
  useEffect(() => {
    if (!nativeMqttAvailable) return;
    let cancelled = false;
    isShortcutReady().then((ready) => { if (!cancelled) setShortcutReady(ready); }).catch(() => {});
    return () => { cancelled = true; };
  }, [sync]);

  const webdavReady = sync ? isWebDavConfigured(sync) : false;
  const mqttReady = sync ? isMqttConfigured(sync) : false;

  const openScanner = () => {
    triggerHaptic();
    setScannerOpen(true);
  };

  const onScan = async (data: string) => {
    const importedKind = await s.applyConfigQr(data);
    setTab(importedKind);
    setScannerOpen(false);
  };

  const setWebdavField = <K extends keyof WebDavDraft>(field: K) => (value: WebDavDraft[K]) => {
    setWebdav((prev) => ({ ...prev, [field]: value }));
  };

  const setMqttField = <K extends keyof MqttDraft>(field: K) => (value: MqttDraft[K]) => {
    setMqtt((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'mqttProtocol') {
        const portFor: Record<string, string> = { 'mqtt://': '1883', 'mqtts://': '8883', 'ws://': '8083', 'wss://': '8084' };
        const common = ['8083', '8084', '1883', '8883', '80', '443'];
        if (!prev.mqttPort || common.includes(prev.mqttPort)) {
          next.mqttPort = portFor[value as string] ?? prev.mqttPort;
        }
      }
      return next;
    });
  };

  const saveWebDav = async () => {
    triggerHaptic();
    await s.savePatch(webdav, { alertTitle: t("已保存"), alertMessage: t("WebDAV 配置已更新") });
  };

  const saveMqtt = async () => {
    triggerHaptic();
    await s.savePatch(mqtt, { alertTitle: t("已保存"), alertMessage: t("MQTT 配置已更新") });
  };

  const runTestWebDav = async () => {
    if (testingWebDav) return;
    triggerHaptic();
    setTestingWebDav(true);
    try {
      await testWebDavConnection(webdav);
      triggerHaptic('success');
      showAlert(t("连接成功"), t("WebDAV 服务器可以正常访问。"));
    } catch (error) {
      triggerHaptic('error');
      showAlert(t("连接失败"), error instanceof Error ? error.message : t("无法连接到 WebDAV 服务器"));
    } finally {
      setTestingWebDav(false);
    }
  };

  const runTestMqtt = async () => {
    if (testingMqtt || !sync) return;
    triggerHaptic();
    setTestingMqtt(true);
    try {
      await testMqttConnection({ ...sync, ...mqtt });
      triggerHaptic('success');
      showAlert(t("连接成功"), t("MQTT 服务器连接正常。"));
    } catch (error) {
      triggerHaptic('error');
      showAlert(t("连接失败"), error instanceof Error ? error.message : t("无法连接到 MQTT 服务器"));
    } finally {
      setTestingMqtt(false);
    }
  };

  return (
    <SettingsPage>
      {/* Top segmented switcher: WebDAV | MQTT */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: colors.fill, borderColor: isDark ? colors.line : 'transparent' },
        ]}
        accessibilityRole="tablist"
      >
        {(
          [
            { id: 'webdav', label: 'WebDAV', ready: webdavReady },
            { id: 'mqtt', label: 'MQTT', ready: mqttReady },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                triggerHaptic('selection');
                setTab(item.id);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[
                styles.tabItem,
                active && [
                  styles.tabItemActive,
                  { backgroundColor: colors.segmentSelected },
                  Platform.OS === 'android' && !isDark && styles.tabItemShadowAndroid,
                ],
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? colors.text : colors.secondaryText, fontWeight: active ? '600' : '500' },
                ]}
              >
                {item.label}
              </Text>
              {item.ready ? <View style={[styles.readyDot, { backgroundColor: colors.success }]} /> : null}
            </Pressable>
          );
        })}
      </View>

      {tab === 'webdav' ? (
        <Group>
          <FormBlock>
            <SecondaryButton icon="camera" label={t("扫码导入电脑配置")} onPress={openScanner} />
            <Field
              label={t("服务器地址")}
              value={webdav.webdavUrl}
              onChangeText={setWebdavField('webdavUrl')}
              placeholder="https://dav.example.com"
            />
            <Field
              label={t("用户名")}
              value={webdav.webdavUsername}
              onChangeText={setWebdavField('webdavUsername')}
              placeholder="your-username"
            />
            <Field
              label={t("密码")}
              value={webdav.webdavPassword}
              onChangeText={setWebdavField('webdavPassword')}
              placeholder="WebDAV Password"
              secureTextEntry
            />
            <Field
              label={t("基础路径")}
              value={webdav.webdavBasePath}
              onChangeText={setWebdavField('webdavBasePath')}
              placeholder="tiez-sync"
            />
            {/^http:\/\//i.test(webdav.webdavUrl.trim()) ? (
              <Note tone="warning">{t("当前使用未加密 HTTP，公网环境建议改为 HTTPS。")}</Note>
            ) : null}
            <View style={styles.buttonRow}>
              <View>
                <SecondaryButton
                  icon="wifi"
                  label={testingWebDav ? t("测试中…") : t("测试连接")}
                  onPress={() => void runTestWebDav()}
                />
              </View>
              <View style={styles.flex1}>
                <PrimaryButton label={s.isSaving ? t("保存中…") : t("保存")} busy={s.isSaving} onPress={() => void saveWebDav()} />
              </View>
            </View>
          </FormBlock>
        </Group>
      ) : (
        <>
        <Group footer={t("可选。上传方式选 MQTT 时，电脑收到得更快。")}>
          <FormBlock>
            <SecondaryButton icon="camera" label={t("扫码导入电脑配置")} onPress={openScanner} />
            <Field
              label={t("服务器地址")}
              value={mqtt.mqttServer}
              onChangeText={setMqttField('mqttServer')}
              placeholder="broker.emqx.io"
            />
            <View style={styles.rowFields}>
              <View style={styles.flex1}>
                <Field
                  label={t("端口")}
                  value={mqtt.mqttPort}
                  onChangeText={setMqttField('mqttPort')}
                  placeholder="8883"
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.flex2}>
                <Text style={[styles.label, { color: colors.secondaryText }]}>{t("协议")}</Text>
                <View style={[styles.segment, { backgroundColor: colors.fill }]}>
                  {(nativeMqttAvailable ? MQTT_PROTOCOLS : WS_PROTOCOLS).map((p) => {
                    const on = mqtt.mqttProtocol === p;
                    return (
                      <Pressable
                        key={p}
                        onPress={() => setMqttField('mqttProtocol')(p)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        style={[styles.segmentItem, on && { backgroundColor: colors.segmentSelected }]}
                      >
                        <Text numberOfLines={1} style={{ color: on ? colors.text : colors.secondaryText, fontWeight: on ? '600' : '400', fontSize: 15 }}>
                          {p.replace('://', '')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
            <Field
              label={t("主题（Topic）")}
              value={mqtt.mqttTopic}
              onChangeText={setMqttField('mqttTopic')}
              placeholder="tiez/your-unique-topic"
            />

            <Pressable
              onPress={() => {
                triggerHaptic('light');
                setShowMqttAdvanced((v) => !v);
              }}
              accessibilityRole="button"
              style={styles.advancedToggle}
            >
              <Text style={[styles.advancedToggleText, { color: colors.secondaryText }]}>{t("更多选项（账号 / 路径 / 客户端 ID）")}</Text>
              <Feather
                name={showMqttAdvanced ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.mutedText}
              />
            </Pressable>

            {showMqttAdvanced ? (
              <View style={styles.advancedBox}>
                <Field
                  label={t("用户名（可选）")}
                  value={mqtt.mqttUsername}
                  onChangeText={setMqttField('mqttUsername')}
                  placeholder="Username"
                />
                <Field
                  label={t("密码（可选）")}
                  value={mqtt.mqttPassword}
                  onChangeText={setMqttField('mqttPassword')}
                  placeholder="Password"
                  secureTextEntry
                />
                <View style={styles.rowFields}>
                  {mqtt.mqttProtocol.startsWith('ws') ? (
                    <View style={styles.flex1}>
                      <Field
                        label={t("WS 路径")}
                        value={mqtt.mqttWsPath}
                        onChangeText={setMqttField('mqttWsPath')}
                        placeholder="/mqtt"
                      />
                    </View>
                  ) : null}
                  <View style={styles.flex1}>
                    <View style={styles.labelRow}>
                      <Text style={[styles.label, { color: colors.secondaryText }]}>{t("客户端 ID")}</Text>
                      <Pressable
                        hitSlop={8}
                        accessibilityLabel={t("重新生成客户端 ID")}
                        onPress={() => {
                          triggerHaptic();
                          setMqttField('mqttClientId')(`tiez_mobile_${Math.random().toString(36).substring(2, 10)}`);
                        }}
                      >
                        <Feather name="refresh-cw" size={12} color={colors.secondaryText} />
                      </Pressable>
                    </View>
                    <Field
                      value={mqtt.mqttClientId}
                      onChangeText={setMqttField('mqttClientId')}
                      placeholder="Mobile-Device"
                      accessibilityLabel={t("客户端 ID")}
                    />
                  </View>
                </View>
              </View>
            ) : null}

            {mqtt.mqttProtocol === 'ws://' || mqtt.mqttProtocol === 'mqtt://' ? (
              <Note tone="warning">{nativeMqttAvailable ? t("当前连接未加密，建议优先使用 MQTTS 或 WSS。") : t("当前连接未加密，建议优先使用 WSS。")}</Note>
            ) : null}

            <View style={styles.buttonRow}>
              <View>
                <SecondaryButton
                  icon="wifi"
                  label={testingMqtt ? t("测试中…") : t("测试连接")}
                  onPress={() => void runTestMqtt()}
                />
              </View>
              <View style={styles.flex1}>
                <PrimaryButton label={s.isSaving ? t("保存中…") : t("保存")} busy={s.isSaving} onPress={() => void saveMqtt()} />
              </View>
            </View>
            {nativeMqttAvailable ? (
              <Note>
                {shortcutReady
                  ? t("已可在「快捷指令」App 中使用 TieZ 的「上传到电脑」。")
                  : t("保存完整的 MQTT 配置后，可在「快捷指令」App 中使用 TieZ 的「上传到电脑」。")}
              </Note>
            ) : null}
          </FormBlock>
        </Group>
        {smsForwardingAvailable ? <SmsForwardingGroup mqttReady={mqttReady} /> : null}
        </>
      )}

      <Modal
        visible={scannerOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setScannerOpen(false)}
      >
        <QrScanner
          title={t("扫码导入电脑同步配置")}
          hint={t("打开电脑端 TieZ 设置中的 WebDAV 或 MQTT 二维码扫描")}
          active={scannerOpen}
          onScan={onScan}
          onClose={() => setScannerOpen(false)}
        />
      </Modal>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: Space.page,
    marginBottom: 16,
    padding: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tabItemActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },
  tabItemShadowAndroid: {
    elevation: 1,
  },
  tabLabel: {
    fontSize: 15,
  },
  readyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  rowFields: { flexDirection: 'row', gap: 12 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  label: { fontSize: FontSize.secondary, marginBottom: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  segment: { flexDirection: 'row', borderRadius: Radius.list, padding: 2, height: 44 },
  segmentItem: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  advancedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  advancedToggleText: {
    fontSize: FontSize.secondary,
    fontWeight: '500',
  },
  advancedBox: {
    gap: 12,
  },
});

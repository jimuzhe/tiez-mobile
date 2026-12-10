import { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import QrScanner from '../../components/QrScanner';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { Radius } from '../../theme/tokens';
import { testMqttConnection, testWebDavConnection, type MqttProtocol } from '../../lib/sync';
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

/** 云端同步: independent WebDAV & MQTT drafts with connectivity test and desktop QR import. */
export default function CloudSyncSettings() {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const sync = s.syncSettings;
  const [scanKind, setScanKind] = useState<ConfigScanKind | null>(null);
  const [webdav, setWebdav] = useState<WebDavDraft>(EMPTY_WEBDAV);
  const [mqtt, setMqtt] = useState<MqttDraft>(EMPTY_MQTT);
  const [testingWebDav, setTestingWebDav] = useState(false);
  const [testingMqtt, setTestingMqtt] = useState(false);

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

  const openScanner = (kind: ConfigScanKind) => {
    triggerHaptic();
    setScanKind(kind);
  };

  const onScan = async (data: string) => {
    if (!scanKind) return;
    await s.applyConfigQr(scanKind, data);
    setScanKind(null);
  };

  const setWebdavField = <K extends keyof WebDavDraft>(field: K) => (value: WebDavDraft[K]) => {
    setWebdav((prev) => ({ ...prev, [field]: value }));
  };

  const setMqttField = <K extends keyof MqttDraft>(field: K) => (value: MqttDraft[K]) => {
    setMqtt((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'mqttProtocol') {
        const portFor: Record<string, string> = { 'ws://': '8083', 'wss://': '8084' };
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
    await s.savePatch(webdav, { alertTitle: '已保存', alertMessage: 'WebDAV 配置已经更新' });
  };

  const saveMqtt = async () => {
    triggerHaptic();
    await s.savePatch(mqtt, { alertTitle: '已保存', alertMessage: 'MQTT 配置已经更新' });
  };

  const runTestWebDav = async () => {
    if (testingWebDav) return;
    triggerHaptic();
    setTestingWebDav(true);
    try {
      await testWebDavConnection(webdav);
      triggerHaptic('success');
      Alert.alert('连接成功', 'WebDAV 服务器可以正常访问。');
    } catch (error) {
      triggerHaptic('error');
      Alert.alert('连接失败', error instanceof Error ? error.message : '无法连接到 WebDAV 服务器');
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
      Alert.alert('连接成功', 'MQTT 服务器握手成功。');
    } catch (error) {
      triggerHaptic('error');
      Alert.alert('连接失败', error instanceof Error ? error.message : '无法连接到 MQTT 服务器');
    } finally {
      setTestingMqtt(false);
    }
  };

  return (
    <SettingsPage>
      <Group title="WebDAV" footer="用来同步记录：电脑和手机都连同一个 WebDAV，记录页会显示电脑上复制过的内容。">
        <FormBlock>
          <SecondaryButton icon="camera" label="扫码导入电脑 WebDAV 配置" onPress={() => openScanner('webdav')} />
          <Field label="服务器地址" value={webdav.webdavUrl} onChangeText={setWebdavField('webdavUrl')} placeholder="https://dav.example.com" />
          <Field label="用户名" value={webdav.webdavUsername} onChangeText={setWebdavField('webdavUsername')} placeholder="your-username" />
          <Field label="密码" value={webdav.webdavPassword} onChangeText={setWebdavField('webdavPassword')} placeholder="WebDAV Password" secureTextEntry />
          <Field label="基础路径" value={webdav.webdavBasePath} onChangeText={setWebdavField('webdavBasePath')} placeholder="tiez-sync" />
          {/^http:\/\//i.test(webdav.webdavUrl.trim()) ? (
            <Note tone="warning">当前 WebDAV 使用未加密 HTTP。功能仍可使用，但账号和同步内容可能被截获，公网环境建议改为 HTTPS。</Note>
          ) : null}
          <View style={styles.buttonRow}>
            <View style={styles.flex1}>
              <SecondaryButton
                icon="wifi"
                label={testingWebDav ? '测试中…' : '测试连接'}
                onPress={() => void runTestWebDav()}
              />
            </View>
            <View style={styles.flex2}>
              <PrimaryButton label={s.isSaving ? '保存中…' : '保存 WebDAV'} busy={s.isSaving} onPress={() => void saveWebDav()} />
            </View>
          </View>
        </FormBlock>
      </Group>

      <Group title="MQTT" footer="可选：推送到电脑时更快。在「推送方式」里选择 MQTT 后使用。">
        <FormBlock>
          <SecondaryButton icon="camera" label="扫码导入电脑 MQTT 配置" onPress={() => openScanner('mqtt')} />
          <Field label="服务器地址 (Host)" value={mqtt.mqttServer} onChangeText={setMqttField('mqttServer')} placeholder="broker.emqx.io" />
          <View style={styles.rowFields}>
            <View style={styles.flex1}>
              <Field label="端口" value={mqtt.mqttPort} onChangeText={setMqttField('mqttPort')} placeholder="8883" keyboardType="numeric" />
            </View>
            <View style={styles.flex2}>
              <Text style={[styles.label, { color: colors.secondaryText }]}>协议</Text>
              <View style={[styles.segment, { backgroundColor: colors.fill }]}>
                {(['ws://', 'wss://'] as const).map((p) => {
                  const on = mqtt.mqttProtocol === p;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => setMqttField('mqttProtocol')(p)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[styles.segmentItem, on && { backgroundColor: colors.segmentSelected }]}
                    >
                      <Text style={{ color: on ? colors.text : colors.secondaryText, fontWeight: on ? '600' : '400', fontSize: 15 }}>
                        {p.replace('://', '')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
          <Field label="用户名（可选）" value={mqtt.mqttUsername} onChangeText={setMqttField('mqttUsername')} placeholder="Username" />
          <Field label="密码（可选）" value={mqtt.mqttPassword} onChangeText={setMqttField('mqttPassword')} placeholder="Password" secureTextEntry />
          <View style={styles.rowFields}>
            <View style={styles.flex1}>
              <Field label="WS 路径" value={mqtt.mqttWsPath} onChangeText={setMqttField('mqttWsPath')} placeholder="/mqtt" />
            </View>
            <View style={styles.flex1}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: colors.secondaryText }]}>客户端 ID</Text>
                <Pressable
                  hitSlop={8}
                  accessibilityLabel="重新生成客户端 ID"
                  onPress={() => {
                    triggerHaptic();
                    setMqttField('mqttClientId')(`tiez_mobile_${Math.random().toString(36).substring(2, 10)}`);
                  }}
                >
                  <Feather name="refresh-cw" size={12} color={colors.secondaryText} />
                </Pressable>
              </View>
              <Field value={mqtt.mqttClientId} onChangeText={setMqttField('mqttClientId')} placeholder="Mobile-Device" accessibilityLabel="客户端 ID" />
            </View>
          </View>
          <Field label="推送主题 (Topic)" value={mqtt.mqttTopic} onChangeText={setMqttField('mqttTopic')} placeholder="tiez/your-unique-topic" />
          {mqtt.mqttProtocol === 'ws://' ? (
            <Note tone="warning">当前连接未加密。功能仍可使用，但用户名、密码和剪贴板内容可能被同一网络中的设备看到，建议优先使用 WSS。</Note>
          ) : null}
          <View style={styles.buttonRow}>
            <View style={styles.flex1}>
              <SecondaryButton
                icon="wifi"
                label={testingMqtt ? '测试中…' : '测试连接'}
                onPress={() => void runTestMqtt()}
              />
            </View>
            <View style={styles.flex2}>
              <PrimaryButton label={s.isSaving ? '保存中…' : '保存 MQTT'} busy={s.isSaving} onPress={() => void saveMqtt()} />
            </View>
          </View>
        </FormBlock>
      </Group>

      <Modal
        visible={scanKind !== null}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setScanKind(null)}
      >
        <QrScanner
          title={scanKind === 'mqtt' ? '扫码导入 MQTT 配置' : '扫码导入 WebDAV 配置'}
          hint={`在电脑上打开 TieZ 设置里的 ${scanKind === 'mqtt' ? 'MQTT' : 'WebDAV'} 配置二维码\n对准屏幕扫描`}
          bullets={['导入后会自动保存，可在这里再修改']}
          active={scanKind !== null}
          onScan={onScan}
          onClose={() => setScanKind(null)}
        />
      </Modal>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  rowFields: { flexDirection: 'row', gap: 12 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  label: { fontSize: 13, marginBottom: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  segment: { flexDirection: 'row', borderRadius: Radius.list, padding: 2, height: 44 },
  segmentItem: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});

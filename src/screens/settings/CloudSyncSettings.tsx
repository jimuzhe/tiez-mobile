import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import QrScanner from '../../components/QrScanner';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { Radius } from '../../theme/tokens';
import { useSettings, type ConfigScanKind } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SecondaryButton, SettingsPage } from './ui';

/** 云端同步: the WebDAV and MQTT forms and their desktop QR import. */
export default function CloudSyncSettings() {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const sync = s.syncSettings;
  const [scanKind, setScanKind] = useState<ConfigScanKind | null>(null);

  const openScanner = (kind: ConfigScanKind) => {
    triggerHaptic();
    setScanKind(kind);
  };

  // Errors are shown by the scanner itself; on success it closes and the
  // import summary appears.
  const onScan = async (data: string) => {
    if (!scanKind) return;
    await s.applyConfigQr(scanKind, data);
    setScanKind(null);
  };

  const set = (field: Parameters<typeof s.updateField>[0]) => (text: string) => void s.updateField(field, text);

  return (
    <SettingsPage>
      <Group title="WebDAV" footer="用来同步记录：电脑和手机都连同一个 WebDAV，记录页会显示电脑上复制过的内容。">
        <FormBlock>
          <SecondaryButton icon="camera" label="扫码导入电脑 WebDAV 配置" onPress={() => openScanner('webdav')} />
          <Field label="服务器地址" value={sync?.webdavUrl ?? ''} onChangeText={set('webdavUrl')} placeholder="https://dav.example.com" />
          <Field label="用户名" value={sync?.webdavUsername ?? ''} onChangeText={set('webdavUsername')} placeholder="your-username" />
          <Field label="密码" value={sync?.webdavPassword ?? ''} onChangeText={set('webdavPassword')} placeholder="WebDAV Password" secureTextEntry />
          <Field label="基础路径" value={sync?.webdavBasePath ?? ''} onChangeText={set('webdavBasePath')} placeholder="tiez-sync" />
          {/^http:\/\//i.test(sync?.webdavUrl.trim() ?? '') ? (
            <Note tone="warning">当前 WebDAV 使用未加密 HTTP。功能仍可使用，但账号和同步内容可能被截获，公网环境建议改为 HTTPS。</Note>
          ) : null}
          <PrimaryButton label={s.isSaving ? '保存中…' : '保存 WebDAV 配置'} busy={s.isSaving} onPress={() => void s.saveAll()} />
        </FormBlock>
      </Group>

      <Group title="MQTT" footer="可选：推送到电脑时更快。在「推送方式」里选择 MQTT 后使用。">
        <FormBlock>
          <SecondaryButton icon="camera" label="扫码导入电脑 MQTT 配置" onPress={() => openScanner('mqtt')} />
          <Field label="服务器地址 (Host)" value={sync?.mqttServer ?? ''} onChangeText={set('mqttServer')} placeholder="broker.emqx.io" />
          <View style={styles.rowFields}>
            <View style={styles.flex1}>
              <Field label="端口" value={sync?.mqttPort ?? ''} onChangeText={set('mqttPort')} placeholder="8883" keyboardType="numeric" />
            </View>
            <View style={styles.flex2}>
              <Text style={[styles.label, { color: colors.secondaryText }]}>协议</Text>
              <View style={[styles.segment, { backgroundColor: colors.fill }]}>
                {(['ws://', 'wss://'] as const).map((p) => {
                  const on = sync?.mqttProtocol === p;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => void s.updateField('mqttProtocol', p)}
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
          <Field label="用户名（可选）" value={sync?.mqttUsername ?? ''} onChangeText={set('mqttUsername')} placeholder="Username" />
          <Field label="密码（可选）" value={sync?.mqttPassword ?? ''} onChangeText={set('mqttPassword')} placeholder="Password" secureTextEntry />
          <View style={styles.rowFields}>
            <View style={styles.flex1}>
              <Field label="WS 路径" value={sync?.mqttWsPath ?? '/mqtt'} onChangeText={set('mqttWsPath')} placeholder="/mqtt" />
            </View>
            <View style={styles.flex1}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: colors.secondaryText }]}>客户端 ID</Text>
                <Pressable
                  hitSlop={8}
                  accessibilityLabel="重新生成客户端 ID"
                  onPress={() => {
                    triggerHaptic();
                    void s.updateField('mqttClientId', `tiez_mobile_${Math.random().toString(36).substring(2, 10)}`);
                  }}
                >
                  <Feather name="refresh-cw" size={12} color={colors.secondaryText} />
                </Pressable>
              </View>
              <Field value={sync?.mqttClientId ?? ''} onChangeText={set('mqttClientId')} placeholder="Mobile-Device" accessibilityLabel="客户端 ID" />
            </View>
          </View>
          <Field label="推送主题 (Topic)" value={sync?.mqttTopic ?? ''} onChangeText={set('mqttTopic')} placeholder="tiez/your-unique-topic" />
          {sync?.mqttProtocol === 'ws://' ? (
            <Note tone="warning">当前连接未加密。功能仍可使用，但用户名、密码和剪贴板内容可能被同一网络中的设备看到，建议优先使用 WSS。</Note>
          ) : null}
          <PrimaryButton label={s.isSaving ? '保存中…' : '保存 MQTT 配置'} busy={s.isSaving} onPress={() => void s.saveAll()} />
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
  flex1: { flex: 1 },
  flex2: { flex: 2 },
  label: { fontSize: 13, marginBottom: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  segment: { flexDirection: 'row', borderRadius: Radius.list, padding: 2, height: 44 },
  segmentItem: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});

import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { Radius } from '../../theme/tokens';
import { useSettings, type ConfigScanKind } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SecondaryButton, SettingsPage } from './ui';

/** 云端同步: the WebDAV and MQTT forms and their desktop QR import. */
export default function CloudSyncSettings() {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const sync = s.syncSettings;
  const [scanKind, setScanKind] = useState<ConfigScanKind | null>(null);
  const [handlingScan, setHandlingScan] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const openScanner = async (kind: ConfigScanKind) => {
    triggerHaptic();
    const permission = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
    if (!permission?.granted) {
      Alert.alert('需要相机权限', '请允许相机权限后再扫码导入配置。');
      return;
    }
    setHandlingScan(false);
    setScanKind(kind);
  };

  const closeScanner = () => {
    setScanKind(null);
    setHandlingScan(false);
  };

  const onScanned = async ({ data }: { data: string }) => {
    if (!scanKind || handlingScan) return;
    setHandlingScan(true);
    try {
      await s.applyConfigQr(scanKind, data);
      closeScanner();
    } catch (error) {
      triggerHaptic('error');
      setHandlingScan(false);
      Alert.alert('二维码无效', error instanceof Error ? error.message : '请扫描电脑端对应设置里的配置二维码。');
    }
  };

  const set = (field: Parameters<typeof s.updateField>[0]) => (text: string) => void s.updateField(field, text);

  return (
    <SettingsPage>
      <Group title="WebDAV" footer="用来同步记录：电脑和手机都连同一个 WebDAV，记录页会显示电脑上复制过的内容。">
        <FormBlock>
          <SecondaryButton icon="camera" label="扫码导入电脑 WebDAV 配置" onPress={() => void openScanner('webdav')} />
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
          <SecondaryButton icon="camera" label="扫码导入电脑 MQTT 配置" onPress={() => void openScanner('mqtt')} />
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

      <Modal visible={scanKind !== null} animationType="slide" onRequestClose={closeScanner}>
        <View style={[styles.scanRoot, { paddingTop: insets.top }]}>
          <View style={styles.scanHeader}>
            <Pressable onPress={closeScanner} style={styles.scanClose} hitSlop={12} accessibilityLabel="关闭">
              <Feather name="x" size={22} color="#fff" />
            </Pressable>
            <Text style={styles.scanTitle}>{scanKind === 'mqtt' ? '扫描 MQTT 配置' : '扫描 WebDAV 配置'}</Text>
            <View style={styles.scanClose} />
          </View>
          <Text style={styles.scanHint}>对准电脑端设置页中的配置二维码</Text>
          <View style={styles.scanCamera}>
            {scanKind ? (
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={handlingScan ? undefined : onScanned}
              />
            ) : null}
            <View style={styles.scanFrame} />
          </View>
          {handlingScan ? (
            <View style={styles.scanLoading}>
              <ActivityIndicator color="#fff" />
              <Text style={styles.scanLoadingText}>正在导入…</Text>
            </View>
          ) : null}
        </View>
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
  scanRoot: { flex: 1, backgroundColor: '#000' },
  scanHeader: { height: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scanClose: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  scanTitle: { color: '#fff', fontSize: 16, fontWeight: '600' },
  scanHint: { color: 'rgba(255,255,255,0.72)', fontSize: 13, textAlign: 'center', marginBottom: 16 },
  scanCamera: { marginHorizontal: 24, aspectRatio: 1, borderRadius: 18, overflow: 'hidden', backgroundColor: '#111' },
  scanFrame: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)', borderRadius: 18 },
  scanLoading: { marginTop: 24, alignItems: 'center', gap: 10 },
  scanLoadingText: { color: '#fff', fontSize: 13 },
});

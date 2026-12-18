import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import ImageView from 'react-native-image-viewing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { useTabBarInset } from '../lib/tabBarInset';
import { DISABLED_OPACITY, FontSize } from '../theme/tokens';
import { transferDeviceLabel } from '../lib/transferConnection';
import { useTransferSession, type TransferMessage } from '../hooks/useTransferSession';
import ScanView from '../components/transfer/ScanView';
import TransferMessageBubble from '../components/transfer/TransferMessageBubble';
import CaptureCameraModal, { type CaptureDraft } from '../components/transfer/CaptureCameraModal';
import VideoPreviewModal from '../components/transfer/VideoPreviewModal';
import FullTextModal from '../components/transfer/FullTextModal';
import { showAlert } from '../components/AppDialog';

const HEADER_HEIGHT = 56;
const keyExtractor = (item: TransferMessage) => String(item.id);

export default function ScannerScreen() {
  useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();

  const [permission, requestPermission] = useCameraPermissions();
  const session = useTransferSession();

  const [inputText, setInputText] = useState('');
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isKeyboardVisible, setKeyboardVisible] = useState(false);
  const [previewImages, setPreviewImages] = useState<Array<{ uri: string; cache?: 'force-cache' }>>([]);
  const [isPreviewVisible, setPreviewVisible] = useState(false);
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [fullScreenText, setFullScreenText] = useState<string | null>(null);
  const [isCaptureVisible, setCaptureVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Inverted list keeps newest messages naturally anchored at the bottom
  // without fighting user scrolling when images finish sizing.
  const invertedMessages = useMemo(() => [...session.messages].reverse(), [session.messages]);

  const linkReady = session.linkStatus === 'online';
  const canCompose = linkReady && !session.isUploading;

  const confirmForget = useCallback(() => {
    showAlert(t("断开这台电脑？"), t("断开后需要重新扫码才能再次连接。"), [
      { text: t("取消"), style: 'cancel' },
      { text: t("断开"), style: 'destructive', onPress: () => void session.clearConnection() },
    ]);
  }, [session.clearConnection]);

  const handleSend = useCallback(async () => {
    if (!canCompose || !inputText.trim()) return;
    const text = inputText;
    setInputText('');
    const ok = await session.sendText(text);
    if (!ok) setInputText(text);
  }, [canCompose, inputText, session.sendText]);

  const handlePlusPress = useCallback(() => {
    if (!linkReady) return;
    Keyboard.dismiss();
    triggerHaptic();
    setIsPlusMenuOpen((open) => !open);
  }, [linkReady, triggerHaptic]);

  const pickImageAndSend = useCallback(async () => {
    setIsPlusMenuOpen(false);
    if (!session.savedDeviceIp) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.8 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      await session.uploadFile(asset.uri, asset.fileName || 'image.jpg', asset.mimeType || 'image/jpeg');
    } catch {
      showAlert(t("错误"), t("无法打开相册"));
    }
  }, [session.savedDeviceIp, session.uploadFile]);

  const openCaptureCamera = useCallback(async () => {
    setIsPlusMenuOpen(false);
    if (!session.savedDeviceIp) return;
    const current = permission?.granted ? permission : await requestPermission();
    if (!current.granted) {
      if (!current.canAskAgain) {
        showAlert(t("权限不足"), t("需要在系统设置里允许 TieZ 使用相机。"), [
          { text: t("取消"), style: 'cancel' },
          { text: t("打开系统设置"), onPress: () => void Linking.openSettings() },
        ]);
      } else {
        showAlert(t("权限不足"), t("需要相机权限"));
      }
      return;
    }
    setCaptureVisible(true);
  }, [permission, requestPermission, session.savedDeviceIp]);

  const pickAndSendFile = useCallback(async () => {
    setIsPlusMenuOpen(false);
    if (!session.savedDeviceIp) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled || !result.assets[0]) return;
      const file = result.assets[0];
      await session.uploadFile(file.uri, file.name, file.mimeType || 'application/octet-stream');
    } catch {
      showAlert(t("发送异常"), t("文件读取失败"));
    }
  }, [session.savedDeviceIp, session.uploadFile]);

  const handleCaptureConfirm = useCallback(async (draft: CaptureDraft) => {
    setCaptureVisible(false);
    await session.uploadFile(draft.uri, draft.fileName, draft.mimeType);
  }, [session.uploadFile]);

  const handlePreviewImage = useCallback((uri: string) => {
    setPreviewImages([{ uri, cache: 'force-cache' }]);
    setPreviewVisible(true);
  }, []);

  const renderMessage = useCallback(({ item }: { item: TransferMessage }) => (
    <TransferMessageBubble
      item={item}
      connection={session.connection}
      resolvedUri={session.resolvedMedia[item.content]}
      isUploading={session.isUploading}
      uploadProgress={session.uploadProgress}
      onPreviewImage={handlePreviewImage}
      onPreviewVideo={setPreviewVideoUrl}
      onCopyText={(text) => void session.copyText(text)}
      onOpenFullText={setFullScreenText}
      onDownload={(msg) => void session.downloadMessage(msg)}
    />
  ), [
    handlePreviewImage,
    session.connection,
    session.copyText,
    session.downloadMessage,
    session.isUploading,
    session.resolvedMedia,
    session.uploadProgress,
  ]);

  if (session.linkStatus === 'booting') {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.mutedText} />
      </View>
    );
  }

  if (session.savedDeviceIp && !session.scanning) {
    const deviceTitle = transferDeviceLabel(session.savedDeviceIp);
    const statusLabel =
      session.linkStatus === 'connecting' ? t("正在连回上次的电脑") :
      session.linkStatus === 'reconnecting' ? t("连接中断，正在重连…") :
      session.linkStatus === 'expired' ? t("连接已失效，请重新扫码") :
      session.linkStatus === 'offline' ? t("未连接") :
      t("已连接");

    const dotColor =
      session.linkStatus === 'online' ? colors.success :
      session.linkStatus === 'reconnecting' ? colors.warning :
      colors.danger;

    const emptyTitle =
      session.linkStatus === 'connecting' ? t("正在连回上次的电脑") :
      session.linkStatus === 'reconnecting' ? t("正在重连电脑…") :
      session.linkStatus === 'expired' ? t("配对已过期") :
      session.linkStatus === 'offline' ? t("现在还传不了") :
      session.hasLoadedHistory ? t("还没有历史记录") :
      t("正在加载记录");

    const emptyDesc =
      session.linkStatus === 'connecting' ? t("连上后就可以继续传文件和文字") :
      session.linkStatus === 'reconnecting' ? t("网络恢复后会自动补齐漏掉的消息") :
      session.linkStatus === 'expired' ? t("电脑重新打开了「局域网互传」，重新扫码即可继续") :
      session.linkStatus === 'offline' ? t("电脑端互传可能已关闭，可重试或重新扫码") :
      session.hasLoadedHistory ? t("当前没有可显示的历史消息") :
      t("稍等一下，或下拉重试");

    const showBanner = session.linkStatus === 'offline' || session.linkStatus === 'expired';

    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 20) }]}>
        <View style={[styles.chatHeader, { borderBottomColor: colors.line }]}>
          <View style={styles.headerSideLeft}>
            {session.linkStatus === 'connecting' || session.linkStatus === 'reconnecting' || session.isRetrying ? (
              <ActivityIndicator size="small" color={colors.mutedText} />
            ) : (
              <View style={[styles.linkDot, { backgroundColor: dotColor }]} />
            )}
          </View>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>{deviceTitle}</Text>
            <Text style={[styles.headerStatus, { color: colors.secondaryText }]} numberOfLines={1}>{statusLabel}</Text>
          </View>
          <TouchableOpacity
            onPress={confirmForget}
            style={styles.headerSideRight}
            accessibilityRole="button"
            accessibilityLabel={t("断开这台电脑")}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.headerAction, { color: colors.text }]}>{t("断开")}</Text>
          </TouchableOpacity>
        </View>

        {showBanner ? (
          <View style={[styles.banner, { backgroundColor: colors.panel, borderBottomColor: colors.line }]}>
            <View style={styles.bannerBody}>
              <Text style={[styles.bannerTitle, { color: colors.text }]}>
                {session.linkStatus === 'expired' ? t("连接已失效") : t("连不上这台电脑")}
              </Text>
              <Text style={[styles.bannerText, { color: colors.secondaryText }]}>
                {session.linkStatus === 'expired' ? t("电脑重启了互传服务，请重新扫码配对") : t("可重试，或重新扫码配对")}
              </Text>
            </View>
            {session.linkStatus === 'offline' ? (
              <TouchableOpacity
                onPress={() => void session.retryConnection()}
                disabled={session.isRetrying}
                accessibilityRole="button"
                style={styles.bannerAction}
              >
                {session.isRetrying ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Text style={[styles.bannerActionText, { color: colors.accent }]}>{t("重试")}</Text>
                )}
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={session.startRescan} accessibilityRole="button" style={styles.bannerAction}>
              <Text style={[styles.bannerActionText, { color: colors.accent }]}>{t("重新扫码")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? Math.max(insets.top, 20) + HEADER_HEIGHT : 0}
          style={[styles.body, { paddingBottom: isKeyboardVisible || isPlusMenuOpen ? 0 : tabBarInset }]}
        >
          {invertedMessages.length > 0 ? (
            <FlatList
              data={invertedMessages}
              inverted
              keyExtractor={keyExtractor}
              renderItem={renderMessage}
              contentContainerStyle={styles.listContent}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={session.isLoadingHistory}
                  onRefresh={() => void session.fetchHistory()}
                  tintColor={colors.mutedText}
                  enabled={linkReady}
                />
              }
            />
          ) : (
            <ScrollView
              contentContainerStyle={styles.emptyListContent}
              refreshControl={
                <RefreshControl
                  refreshing={session.isLoadingHistory}
                  onRefresh={() => void session.fetchHistory()}
                  tintColor={colors.mutedText}
                  enabled={linkReady}
                />
              }
            >
              <View style={styles.emptyHistoryBox}>
                {session.linkStatus === 'connecting' || session.linkStatus === 'reconnecting' || session.isLoadingHistory ? (
                  <ActivityIndicator color={colors.secondaryText} />
                ) : (
                  <Feather
                    name={session.linkStatus === 'offline' || session.linkStatus === 'expired' ? 'wifi-off' : 'inbox'}
                    size={34}
                    color={colors.secondaryText}
                  />
                )}
                <Text style={[styles.emptyHistoryTitle, { color: colors.text }]}>{emptyTitle}</Text>
                <Text style={[styles.emptyHistoryDesc, { color: colors.secondaryText }]}>{emptyDesc}</Text>
              </View>
            </ScrollView>
          )}

          <View style={[styles.composerWrap, { backgroundColor: colors.background }]}>
            <View style={[styles.inputBar, { borderTopColor: colors.line }, !canCompose && { opacity: DISABLED_OPACITY }]}>
              <TouchableOpacity
                style={[styles.plusBtn, { backgroundColor: colors.panel }]}
                onPress={handlePlusPress}
                disabled={!canCompose}
                accessibilityRole="button"
                accessibilityLabel={t("更多发送选项")}
              >
                {session.isUploading ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Feather name="plus" size={24} color={colors.text} />
                )}
              </TouchableOpacity>
              <TextInput
                style={[styles.input, { backgroundColor: colors.panel, color: colors.text }]}
                placeholder={
                  linkReady ? t("输入内容...") :
                  session.linkStatus === 'connecting' || session.linkStatus === 'reconnecting' ? t("连接成功后可发送") :
                  t("连上后再发送")
                }
                placeholderTextColor={colors.mutedText}
                value={inputText}
                onChangeText={setInputText}
                multiline
                editable={canCompose}
                onFocus={() => setIsPlusMenuOpen(false)}
              />
              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  { backgroundColor: colors.accent, opacity: canCompose && inputText.trim().length > 0 ? 1 : 0.4 },
                ]}
                onPress={() => void handleSend()}
                disabled={!canCompose || inputText.trim().length === 0}
                accessibilityRole="button"
                accessibilityLabel={t("发送")}
              >
                <Feather name="send" size={20} color={colors.onAccent} />
              </TouchableOpacity>
            </View>

            {isPlusMenuOpen ? (
              <View style={[styles.accessoryBar, { paddingBottom: Math.max(tabBarInset, 20) }]}>
                <ActionItem icon="image" label={t("照片")} color="#007AFF" onPress={() => void pickImageAndSend()} />
                <ActionItem icon="camera" label={t("拍摄")} color="#34C759" onPress={() => void openCaptureCamera()} />
                <ActionItem icon="file" label={t("文件")} color="#FF9500" onPress={() => void pickAndSendFile()} />
              </View>
            ) : null}
          </View>
        </KeyboardAvoidingView>

        <ImageView
          images={previewImages}
          imageIndex={0}
          visible={isPreviewVisible}
          onRequestClose={() => setPreviewVisible(false)}
        />

        {isCaptureVisible ? (
          <CaptureCameraModal
            onClose={() => setCaptureVisible(false)}
            onConfirm={handleCaptureConfirm}
          />
        ) : null}

        {previewVideoUrl ? (
          <VideoPreviewModal
            uri={previewVideoUrl}
            onClose={() => setPreviewVideoUrl(null)}
          />
        ) : null}

        {fullScreenText !== null ? (
          <FullTextModal
            text={fullScreenText}
            onClose={() => setFullScreenText(null)}
            onCopyAndClose={() => {
              void session.copyText(fullScreenText);
              setFullScreenText(null);
            }}
          />
        ) : null}
      </View>
    );
  }

  return (
    <ScanView
      bottomInset={tabBarInset}
      onScanned={session.handleBarcodeScanned}
      staleDeviceLabel={session.savedDeviceIp ? transferDeviceLabel(session.savedDeviceIp) : null}
      retrying={session.isRetrying}
      onRetry={() => void session.retryConnection()}
    />
  );
}

function ActionItem({
  icon,
  label,
  color,
  onPress,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  color: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={styles.accessoryItem} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.accessoryIcon, { backgroundColor: color }]}>
        <Feather name={icon} size={24} color="#fff" />
      </View>
      <Text style={[styles.accessoryText, { color: colors.secondaryText }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center' },
  body: { flex: 1 },
  chatHeader: {
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSideLeft: { width: 36, height: 40, justifyContent: 'center', alignItems: 'flex-start' },
  headerSideRight: { minWidth: 56, maxWidth: '32%', height: 40, justifyContent: 'center', alignItems: 'flex-end' },
  headerCenter: { flex: 1, alignItems: 'center', paddingHorizontal: 8, minWidth: 0 },
  headerTitle: { fontSize: 17, fontWeight: '600' },
  headerStatus: { fontSize: FontSize.min, marginTop: 2 },
  headerAction: { fontSize: FontSize.body },
  linkDot: { width: 8, height: 8, borderRadius: 4 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerBody: { flex: 1, minWidth: 0, paddingRight: 8 },
  bannerTitle: { fontSize: 14, fontWeight: '600' },
  bannerText: { fontSize: FontSize.min, marginTop: 2 },
  bannerAction: { minWidth: 48, height: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  bannerActionText: { fontSize: 15, fontWeight: '600' },
  listContent: { padding: 16, paddingTop: 20 },
  emptyListContent: { flexGrow: 1, justifyContent: 'center' },
  emptyHistoryBox: { alignItems: 'center', paddingHorizontal: 32 },
  emptyHistoryTitle: { fontSize: 18, fontWeight: '700', marginTop: 16 },
  emptyHistoryDesc: { fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 10 },
  composerWrap: {},
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: FontSize.body,
    maxHeight: 100,
    marginHorizontal: 10,
  },
  plusBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  sendBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  accessoryBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingTop: 18,
    paddingHorizontal: 20,
  },
  accessoryItem: { flex: 1, alignItems: 'center' },
  accessoryIcon: { width: 60, height: 60, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  accessoryText: { fontSize: FontSize.secondary },
});

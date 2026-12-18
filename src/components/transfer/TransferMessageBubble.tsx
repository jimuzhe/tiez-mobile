import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { memo, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import { buildTransferUrl, type TransferConnection } from '../../lib/transferConnection';
import { transferFileName } from '../../lib/transferApi';
import type { TransferMessage } from '../../hooks/useTransferSession';
import AppMenu, { type AppMenuAction } from '../AppMenu';

const aspectCache = new Map<string, number>();
const videoThumbCache = new Map<string, string>();

const buildCachedImageSource = (uri: string) => ({ uri, cache: 'force-cache' as const });

function AutoHeightImage({ uri, maxWidth }: { uri: string; maxWidth: number }) {
  useLanguage();
  const [aspectRatio, setAspectRatio] = useState<number>(() => aspectCache.get(uri) ?? 1);

  useEffect(() => {
    const cached = aspectCache.get(uri);
    if (cached) {
      setAspectRatio(cached);
      return;
    }
    let cancelled = false;
    Image.getSize(
      uri,
      (w, h) => {
        if (!cancelled && w > 0 && h > 0) {
          const ratio = Math.max(0.4, Math.min(2.5, w / h));
          aspectCache.set(uri, ratio);
          setAspectRatio(ratio);
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return (
    <Image
      source={buildCachedImageSource(uri)}
      style={{ width: maxWidth, height: undefined, aspectRatio, borderRadius: Radius.list }}
      resizeMode="cover"
    />
  );
}

function VideoThumbnailView({ uri }: { uri: string }) {
  useLanguage();
  const { colors } = useTheme();
  const [thumb, setThumb] = useState<string | null>(() => videoThumbCache.get(uri) ?? null);

  useEffect(() => {
    const cached = videoThumbCache.get(uri);
    if (cached) {
      setThumb(cached);
      return;
    }
    let cancelled = false;
    VideoThumbnails.getThumbnailAsync(uri, { time: 0 })
      .then(({ uri: thumbUri }) => {
        videoThumbCache.set(uri, thumbUri);
        if (!cancelled) setThumb(thumbUri);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return (
    <View style={styles.videoThumbBox}>
      {thumb ? (
        <Image source={{ uri: thumb }} style={styles.videoThumb} />
      ) : (
        <View style={[styles.videoThumb, { backgroundColor: colors.panel }]} />
      )}
    </View>
  );
}

type Props = {
  item: TransferMessage;
  connection: TransferConnection | null;
  resolvedUri?: string;
  isUploading: boolean;
  uploadProgress: number;
  onPreviewImage: (uri: string) => void;
  onPreviewVideo: (uri: string) => void;
  onCopyText: (text: string) => void;
  onOpenFullText: (text: string) => void;
  onDownload: (item: TransferMessage) => void;
};

function TransferMessageBubble({
  item,
  connection,
  resolvedUri,
  isUploading,
  uploadProgress,
  onPreviewImage,
  onPreviewVideo,
  onCopyText,
  onOpenFullText,
  onDownload,
}: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();

  const isMe = item.direction === 'in';
  const isRemoteMedia = (item.msg_type === 'image' || item.msg_type === 'video') && item.content.startsWith('/download');
  const needsResolvedFile = Boolean(connection && (connection.lanKey || connection.accessToken));
  const mediaUrl = isRemoteMedia && connection
    ? (needsResolvedFile ? (resolvedUri ?? null) : buildTransferUrl(connection, item.content))
    : (isMe && (item.msg_type === 'image' || item.msg_type === 'video') ? item.content : null);

  const showUploadBadge = Boolean(item.isOptimistic && isUploading);
  const uploadPercent = Math.max(1, Math.min(99, Math.round(uploadProgress * 100)));
  const isBareMedia = (item.msg_type === 'image' || item.msg_type === 'video') && Boolean(mediaUrl);

  const menuActions: AppMenuAction[] = item.msg_type === 'text'
    ? [
        { id: 'copy', title: t("复制"), iosIcon: 'doc.on.doc', androidIcon: 'copy' },
        { id: 'select', title: t("全屏选择"), iosIcon: 'arrow.up.left.and.arrow.down.right', androidIcon: 'maximize-2' },
      ]
    : [
        {
          id: 'download',
          title: item.msg_type === 'image' ? t("保存到相册") : t("保存 / 分享"),
          iosIcon: 'square.and.arrow.down',
          androidIcon: 'download',
        },
      ];

  const handleMenuAction = (event: string) => {
    if (event === 'copy') onCopyText(item.content);
    else if (event === 'select') onOpenFullText(item.content);
    else if (event === 'download') onDownload(item);
  };

  const renderBubble = (onLongPress?: () => void) => (
    <Pressable
      onPress={() => {
        if (item.isOptimistic) return;
        if (item.msg_type === 'image' && mediaUrl) onPreviewImage(mediaUrl);
        else if (item.msg_type === 'video' && mediaUrl) onPreviewVideo(mediaUrl);
        else if (item.msg_type === 'file') onDownload(item);
      }}
      onLongPress={onLongPress}
      delayLongPress={320}
      style={({ pressed }) => [
        styles.bubble,
        { maxWidth: width * 0.75 },
        isMe
          ? [styles.myBubble, { backgroundColor: colors.accent }]
          : [styles.otherBubble, { backgroundColor: colors.panel, borderColor: colors.line }],
        isBareMedia && styles.bareMediaBubble,
        pressed && styles.pressed,
        item.isOptimistic && styles.optimistic,
      ]}
    >
      {item.msg_type === 'text' ? (
        <Text style={[styles.text, { color: isMe ? colors.onAccent : colors.text }]}>{item.content}</Text>
      ) : null}

      {item.msg_type === 'image' && mediaUrl ? (
        <View>
          <AutoHeightImage uri={mediaUrl} maxWidth={Math.min(280, width * 0.6)} />
          {showUploadBadge ? (
            <View style={styles.uploadBadge}>
              <Text style={styles.uploadBadgeText}>{uploadPercent}%</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {item.msg_type === 'video' && mediaUrl ? (
        <View style={[styles.videoContainer, { width: Math.min(240, width * 0.52), backgroundColor: colors.panel }]}>
          <VideoThumbnailView uri={mediaUrl} />
          <View style={styles.videoPlayOverlay}>
            <Feather name="play" size={24} color="#fff" />
          </View>
          {showUploadBadge ? (
            <View style={styles.uploadBadge}>
              <Text style={styles.uploadBadgeText}>{uploadPercent}%</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {(item.msg_type === 'file' || (item.msg_type === 'image' && !mediaUrl) || (item.msg_type === 'video' && !mediaUrl)) ? (
        <View style={styles.fileContainer}>
          <View style={styles.fileRow}>
            <Feather
              name={item.msg_type === 'image' ? 'image' : item.msg_type === 'video' ? 'video' : 'file'}
              size={20}
              color={isMe ? colors.onAccent : colors.text}
            />
            <Text style={[styles.fileName, { color: isMe ? colors.onAccent : colors.text }]} numberOfLines={2}>
              {item.msg_type === 'image'
                ? t("图片加载中…")
                : item.msg_type === 'video'
                  ? t("视频加载中…")
                  : transferFileName(item.content)}
            </Text>
          </View>
          {showUploadBadge ? (
            <View style={styles.fileFooterRow}>
              <View style={[styles.uploadBadge, styles.uploadBadgeInline]}>
                <Text style={styles.uploadBadgeText}>{uploadPercent}%</Text>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <View style={[styles.messageRow, isMe ? styles.myRow : styles.otherRow]}>
      {item.isOptimistic ? (
        renderBubble()
      ) : (
        <AppMenu
          openOnLongPress
          alignRight={isMe}
          onSelect={handleMenuAction}
          actions={menuActions}
        >
          {(open) => renderBubble(open)}
        </AppMenu>
      )}
    </View>
  );
}

export default memo(TransferMessageBubble);

const styles = StyleSheet.create({
  messageRow: { marginBottom: 14, flexDirection: 'row', width: '100%' },
  myRow: { justifyContent: 'flex-end' },
  otherRow: { justifyContent: 'flex-start' },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 11,
    overflow: 'hidden',
  },
  myBubble: { borderBottomRightRadius: 4 },
  otherBubble: { borderBottomLeftRadius: 4, borderWidth: StyleSheet.hairlineWidth },
  bareMediaBubble: {
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 14,
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
  optimistic: { opacity: 0.6 },
  text: { fontSize: FontSize.body, lineHeight: 23 },
  fileContainer: { paddingVertical: 2 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fileName: { fontSize: 14, flexShrink: 1 },
  fileFooterRow: { marginTop: 8, alignItems: 'flex-end' },
  uploadBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    minWidth: 38,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  uploadBadgeInline: { position: 'relative', right: 0, bottom: 0 },
  uploadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  videoContainer: { aspectRatio: 16 / 9, borderRadius: Radius.list, overflow: 'hidden' },
  videoThumbBox: { ...StyleSheet.absoluteFillObject },
  videoThumb: { width: '100%', height: '100%' },
  videoPlayOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
});

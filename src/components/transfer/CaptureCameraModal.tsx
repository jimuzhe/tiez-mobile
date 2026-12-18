import { t } from '../../i18n/core.ts';
// On-demand mounted camera/video capture modal for LAN transfer.
// Mounted only while visible so CameraView & AVPlayer/ExoPlayer release cleanly on close.
import { useEffect, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  Image,
  Modal,
  NativeSyntheticEvent,
  NativeTouchEvent,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Camera, CameraView, type FocusMode } from 'expo-camera';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showAlert } from '../AppDialog';

const MAX_VIDEO_DURATION_SECONDS = 15;

export type CaptureDraft = {
  uri: string;
  kind: 'image' | 'video';
  mimeType: string;
  fileName: string;
};

type Props = {
  onClose: () => void;
  onConfirm: (draft: CaptureDraft) => Promise<void> | void;
};

const getTouchDistance = (touches: NativeTouchEvent['touches']) => {
  if (touches.length < 2) return null;
  const [first, second] = touches;
  const dx = first.pageX - second.pageX;
  const dy = first.pageY - second.pageY;
  return Math.sqrt(dx * dx + dy * dy);
};

function DraftVideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={styles.previewMedia}
      contentFit="contain"
      allowsFullscreen
      allowsPictureInPicture
    />
  );
}

export default function CaptureCameraModal({ onClose, onConfirm }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const [isRecording, setIsRecording] = useState(false);
  const [recordSecondsLeft, setRecordSecondsLeft] = useState(MAX_VIDEO_DURATION_SECONDS);
  const [facing, setFacing] = useState<'front' | 'back'>('back');
  const [zoom, setZoom] = useState(0);
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const [pendingRecordStart, setPendingRecordStart] = useState(false);
  const [autofocus, setAutofocus] = useState<FocusMode>('off');
  const [focusIndicator, setFocusIndicator] = useState({ x: width / 2, y: width / 2, visible: false });

  const cameraRef = useRef<CameraView | null>(null);
  const isRecordingRef = useRef(false);
  const didLongPressRef = useRef(false);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(0);

  const resetRecording = () => {
    isRecordingRef.current = false;
    setIsRecording(false);
    setPendingRecordStart(false);
    setRecordSecondsLeft(MAX_VIDEO_DURATION_SECONDS);
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }
    if (recordingStartTimeoutRef.current) {
      clearTimeout(recordingStartTimeoutRef.current);
      recordingStartTimeoutRef.current = null;
    }
  };

  useEffect(() => () => {
    if (isRecordingRef.current) cameraRef.current?.stopRecording();
    resetRecording();
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
  }, []);

  const stopRecordingIfNeeded = () => {
    if (!isRecordingRef.current) return;
    cameraRef.current?.stopRecording();
  };

  useEffect(() => {
    if (!pendingRecordStart || draft) return;
    recordingStartTimeoutRef.current = setTimeout(async () => {
      if (isRecordingRef.current || !cameraRef.current) return;
      setPendingRecordStart(false);
      setIsRecording(true);
      setRecordSecondsLeft(MAX_VIDEO_DURATION_SECONDS);
      isRecordingRef.current = true;

      recordingIntervalRef.current = setInterval(() => {
        setRecordSecondsLeft((prev) => {
          if (prev <= 1) {
            stopRecordingIfNeeded();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      try {
        const video = await cameraRef.current.recordAsync({ maxDuration: MAX_VIDEO_DURATION_SECONDS });
        resetRecording();
        if (video?.uri) {
          setDraft({ uri: video.uri, kind: 'video', mimeType: 'video/mp4', fileName: 'video.mp4' });
        }
      } catch (error) {
        resetRecording();
        showAlert(t("录像失败"), error instanceof Error ? error.message : t("请稍后重试"));
      }
    }, 200);

    return () => {
      if (recordingStartTimeoutRef.current) {
        clearTimeout(recordingStartTimeoutRef.current);
        recordingStartTimeoutRef.current = null;
      }
    };
  }, [pendingRecordStart, draft]);

  const handleClose = () => {
    if (isRecordingRef.current) cameraRef.current?.stopRecording();
    resetRecording();
    onClose();
  };

  const handleTouchStart = (event: NativeSyntheticEvent<NativeTouchEvent>) => {
    const dist = getTouchDistance(event.nativeEvent.touches);
    if (dist == null) return;
    pinchStartDistanceRef.current = dist;
    pinchStartZoomRef.current = zoom;
  };

  const handleTouchMove = (event: NativeSyntheticEvent<NativeTouchEvent>) => {
    const start = pinchStartDistanceRef.current;
    const current = getTouchDistance(event.nativeEvent.touches);
    if (start == null || current == null) return;
    const next = Math.max(0, Math.min(1, pinchStartZoomRef.current + (current - start) / 240));
    setZoom(next);
  };

  const handleTouchEnd = (event: NativeSyntheticEvent<NativeTouchEvent>) => {
    if (event.nativeEvent.touches.length < 2) {
      pinchStartDistanceRef.current = null;
      pinchStartZoomRef.current = zoom;
    }
  };

  const handleFocusTap = (event: GestureResponderEvent) => {
    if (draft || isRecordingRef.current) return;
    const { locationX, locationY } = event.nativeEvent;
    setFocusIndicator({ x: locationX, y: locationY, visible: true });
    setAutofocus('on');
    if (focusTimeoutRef.current) clearTimeout(focusTimeoutRef.current);
    focusTimeoutRef.current = setTimeout(() => {
      setFocusIndicator((prev) => ({ ...prev, visible: false }));
      setAutofocus('off');
    }, 900);
  };

  const handleTakePhoto = async () => {
    if (isRecordingRef.current || !cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8, shutterSound: false });
      if (!photo?.uri) return;
      setDraft({ uri: photo.uri, kind: 'image', mimeType: 'image/jpeg', fileName: 'photo.jpg' });
    } catch {
      showAlert(t("拍照失败"), t("请稍后重试"));
    }
  };

  const handleStartRecording = async () => {
    if (isRecordingRef.current || pendingRecordStart || !cameraRef.current) return;
    didLongPressRef.current = true;
    const micPermission = await Camera.requestMicrophonePermissionsAsync();
    if (!micPermission.granted) {
      showAlert(t("权限不足"), t("录制视频需要麦克风权限"));
      didLongPressRef.current = false;
      return;
    }
    setRecordSecondsLeft(MAX_VIDEO_DURATION_SECONDS);
    setPendingRecordStart(true);
  };

  const handlePressOut = () => {
    if (pendingRecordStart && !isRecordingRef.current) {
      setPendingRecordStart(false);
      didLongPressRef.current = false;
      return;
    }
    if (isRecordingRef.current) stopRecordingIfNeeded();
  };

  return (
    <Modal visible animationType="slide" transparent={false} onRequestClose={handleClose}>
      <View
        style={styles.container}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {!draft ? (
          <>
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing={facing}
              mode="video"
              zoom={zoom}
              mirror={facing === 'front'}
              flash={flash}
              // Only turn on continuous torch while actively recording video, not during photo preview.
              enableTorch={flash === 'on' && isRecording}
              autofocus={autofocus}
            />
            <Pressable style={StyleSheet.absoluteFill} onPress={handleFocusTap}>
              {focusIndicator.visible ? (
                <View
                  pointerEvents="none"
                  style={[styles.focusIndicator, { left: focusIndicator.x - 34, top: focusIndicator.y - 34 }]}
                />
              ) : null}
            </Pressable>
          </>
        ) : draft.kind === 'image' ? (
          <Image source={{ uri: draft.uri }} style={styles.previewMedia} resizeMode="contain" />
        ) : (
          <DraftVideoPreview uri={draft.uri} />
        )}

        <View style={[styles.topBar, { top: Math.max(insets.top + 8, 24) }]}>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={draft ? () => { setDraft(null); setZoom(0); } : handleClose}
            accessibilityRole="button"
            accessibilityLabel={t("关闭")}
          >
            <Feather name="x" size={26} color="#fff" />
          </TouchableOpacity>
          {isRecording && !draft ? (
            <View style={styles.recordingBadge}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingText}>{recordSecondsLeft}s</Text>
            </View>
          ) : null}
        </View>

        <View style={[styles.bottomBar, { bottom: Math.max(insets.bottom + 16, 28) }]}>
          {!draft ? (
            <>
              <Text style={styles.hint}>{isRecording ? t("松开结束录像") : t("轻点拍照，长按录像")}</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.sideBtn, facing === 'front' && styles.sideBtnDisabled]}
                  onPress={() => { if (facing !== 'front') setFlash((p) => (p === 'on' ? 'off' : 'on')); }}
                  disabled={facing === 'front'}
                  accessibilityRole="button"
                  accessibilityLabel={t("闪光灯")}
                >
                  <Feather
                    name={flash === 'on' ? 'zap' : 'zap-off'}
                    size={20}
                    color={facing === 'front' ? 'rgba(255,255,255,0.35)' : '#fff'}
                  />
                </TouchableOpacity>
                <Pressable
                  onPress={() => {
                    if (didLongPressRef.current) {
                      didLongPressRef.current = false;
                      return;
                    }
                    void handleTakePhoto();
                  }}
                  onLongPress={() => void handleStartRecording()}
                  onPressOut={handlePressOut}
                  delayLongPress={220}
                  accessibilityRole="button"
                  accessibilityLabel={t("拍照或长按录像")}
                  style={({ pressed }) => [styles.shutterOuter, pressed && !isRecording && styles.shutterPressed]}
                >
                  <View style={[styles.shutterInner, isRecording && styles.shutterRecording]} />
                </Pressable>
                <TouchableOpacity
                  style={styles.sideBtn}
                  onPress={() => { if (!isRecordingRef.current) setFacing((p) => (p === 'back' ? 'front' : 'back')); }}
                  disabled={isRecording}
                  accessibilityRole="button"
                  accessibilityLabel={t("切换摄像头")}
                >
                  <Feather name="refresh-cw" size={20} color="#fff" />
                </TouchableOpacity>
              </View>
              <Text style={styles.subHint}>{t("双指缩放，录像最长 {0} 秒", MAX_VIDEO_DURATION_SECONDS)}</Text>
            </>
          ) : (
            <>
              <Text style={styles.hint}>{draft.kind === 'image' ? t("确认发送这张照片") : t("确认发送这段视频")}</Text>
              <View style={styles.confirmRow}>
                <TouchableOpacity
                  style={[styles.confirmBtn, styles.cancelBtn]}
                  onPress={() => { setDraft(null); setZoom(0); }}
                >
                  <Text style={styles.cancelText}>{t("重拍")}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.confirmBtn, styles.submitBtn]}
                  onPress={() => void onConfirm(draft)}
                >
                  <Text style={styles.submitText}>{t("发送")}</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  previewMedia: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000' },
  focusIndicator: {
    position: 'absolute',
    width: 68,
    height: 68,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#FDE68A',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  topBar: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.38)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  recordingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  recordingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF3B30', marginRight: 8 },
  recordingText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  bottomBar: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  hint: { color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: 18 },
  subHint: { color: 'rgba(255,255,255,0.72)', fontSize: 13, marginTop: 14 },
  actionRow: {
    width: '100%',
    paddingHorizontal: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sideBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sideBtnDisabled: { backgroundColor: 'rgba(0,0,0,0.2)' },
  shutterOuter: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.88)',
    backgroundColor: 'rgba(255,255,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterPressed: { transform: [{ scale: 0.96 }] },
  shutterInner: { width: 66, height: 66, borderRadius: 33, backgroundColor: '#fff' },
  shutterRecording: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FF3B30' },
  confirmRow: {
    width: '100%',
    paddingHorizontal: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  confirmBtn: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtn: { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.28)' },
  submitBtn: { backgroundColor: '#22C55E', borderColor: '#22C55E' },
  cancelText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  submitText: { color: '#08130A', fontSize: 16, fontWeight: '700' },
});

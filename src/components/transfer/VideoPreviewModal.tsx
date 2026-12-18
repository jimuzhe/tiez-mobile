import { t } from '../../i18n/core.ts';
// On-demand video preview modal: creates AVPlayer/ExoPlayer only while open.
import { Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  uri: string;
  onClose: () => void;
};

export default function VideoPreviewModal({ uri, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(uri, (p) => {
    p.play();
  });

  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={onClose}>
      <View style={styles.container}>
        <TouchableOpacity
          style={[styles.close, { top: Math.max(insets.top + 8, 24) }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("关闭")}
        >
          <Feather name="x" size={28} color="#fff" />
        </TouchableOpacity>
        <VideoView
          player={player}
          style={styles.video}
          allowsFullscreen
          allowsPictureInPicture
          contentFit="contain"
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  close: {
    position: 'absolute',
    right: 20,
    zIndex: 1,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  video: { width: '100%', height: '100%' },
});

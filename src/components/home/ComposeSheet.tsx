import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';

type Props = {
  visible: boolean;
  sending: boolean;
  onClose: () => void;
  /** Resolves true when the text was sent and the sheet can close. */
  onSend: (text: string) => Promise<boolean>;
};

/** Type a piece of text on the phone and send it to the computer. */
export default function ComposeSheet({ visible, sending, onClose, onSend }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');

  useEffect(() => {
    if (!visible) setText('');
  }, [visible]);

  const canSend = text.trim().length > 0 && !sending;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} onPress={onClose} accessibilityLabel="关闭" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: colors.panel, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.titleRow}>
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={[styles.cancel, { color: colors.secondaryText }]}>取消</Text>
            </Pressable>
            <Text style={[styles.title, { color: colors.text }]}>推送到电脑</Text>
            <Pressable
              onPress={async () => {
                if (!canSend) return;
                const sent = await onSend(text.trim());
                if (sent) setText('');
              }}
              disabled={!canSend}
              hitSlop={8}
              style={[styles.send, { backgroundColor: colors.accent, opacity: canSend ? 1 : 0.4 }]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.onAccent} />
              ) : (
                <Text style={[styles.sendText, { color: colors.onAccent }]}>推送</Text>
              )}
            </Pressable>
          </View>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="输入要推送到电脑的内容"
            placeholderTextColor={colors.mutedText}
            multiline
            autoFocus
            style={[styles.input, { color: colors.text, backgroundColor: colors.chip }]}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  cancel: { fontSize: FontSize.body },
  title: { fontSize: FontSize.body, fontWeight: '600' },
  send: { minWidth: 58, height: 30, borderRadius: Radius.pill, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  sendText: { fontSize: FontSize.control, fontWeight: '600' },
  input: {
    minHeight: 120,
    maxHeight: 240,
    borderRadius: Radius.control,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: FontSize.body,
    lineHeight: 21,
    textAlignVertical: 'top',
    marginBottom: 8,
  },
});

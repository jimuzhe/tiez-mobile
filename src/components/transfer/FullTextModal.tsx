import { t } from '../../i18n/core.ts';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';

type Props = {
  text: string;
  onClose: () => void;
  onCopyAndClose: () => void;
};

export default function FullTextModal({ text, onClose, onCopyAndClose }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 20) }]}>
        <View style={[styles.header, { borderBottomColor: colors.line }]}>
          <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("关闭")}>
            <Feather name="x" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: colors.text }]}>{t("文本预览")}</Text>
          <TouchableOpacity onPress={onCopyAndClose} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.copyAction, { color: colors.accent }]}>{t("复制")}</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <TextInput
            multiline
            editable={false}
            style={[styles.input, { color: colors.text }]}
            value={text}
            scrollEnabled={false}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 17, fontWeight: '600' },
  copyAction: { fontSize: 16, fontWeight: '600' },
  body: { padding: 20 },
  input: { fontSize: 17, lineHeight: 27, textAlignVertical: 'top' },
});

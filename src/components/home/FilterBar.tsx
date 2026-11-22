import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { FontSize, Radius } from '../../theme/tokens';
import { RECORD_FILTERS, type RecordFilter } from '../../lib/records';

type Props = {
  query: string;
  onQueryChange: (q: string) => void;
  filter: RecordFilter;
  onFilterChange: (f: RecordFilter) => void;
  tag: string | null;
  onClearTag: () => void;
};

/** Search field plus type chips; a chosen tag shows as a removable chip first. */
export default function FilterBar({ query, onQueryChange, filter, onFilterChange, tag, onClearTag }: Props) {
  const { colors } = useTheme();

  return (
    <View>
      <View style={[styles.search, { backgroundColor: colors.chip }]}>
        <Feather name="search" size={15} color={colors.mutedText} />
        <TextInput
          value={query}
          onChangeText={onQueryChange}
          placeholder="搜索复制过的内容"
          placeholderTextColor={colors.mutedText}
          style={[styles.input, { color: colors.text }]}
          returnKeyType="search"
          clearButtonMode="never"
          autoCorrect={false}
          accessibilityLabel="搜索复制过的内容"
        />
        {query ? (
          <Pressable onPress={() => onQueryChange('')} hitSlop={8} accessibilityLabel="清除搜索">
            <Feather name="x-circle" size={15} color={colors.mutedText} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        keyboardShouldPersistTaps="handled"
      >
        {tag ? (
          <Pressable
            onPress={onClearTag}
            accessibilityRole="button"
            accessibilityLabel={`取消标签 ${tag}`}
            style={[styles.chip, styles.tagChip, { backgroundColor: colors.accentSoft }]}
          >
            <Text style={[styles.chipText, { color: colors.accent, fontWeight: '600' }]}>#{tag}</Text>
            <Feather name="x" size={12} color={colors.accent} />
          </Pressable>
        ) : null}
        {RECORD_FILTERS.map(({ key, label }) => {
          const active = filter === key;
          return (
            <Pressable
              key={key}
              onPress={() => onFilterChange(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, { backgroundColor: active ? colors.accent : colors.chip }]}
            >
              <Text style={[styles.chipText, { color: active ? colors.onAccent : colors.secondaryText, fontWeight: active ? '600' : '500' }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  search: {
    marginHorizontal: 16,
    height: 38,
    borderRadius: Radius.control,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  input: { flex: 1, fontSize: FontSize.body, paddingVertical: 0 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: Radius.pill },
  tagChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipText: { fontSize: FontSize.control },
});

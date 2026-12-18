import { useLanguage } from '../i18n/language';
import { t } from '../i18n/core.ts';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  type SectionListRenderItemInfo,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, type CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NativeBottomTabScreenProps } from '@bottom-tabs/react-navigation';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { FontSize, Radius, Space } from '../theme/tokens';
import { useHomeSync } from '../hooks/useHomeSync';
import { setRecordSearch, useRecordSearch } from '../lib/recordSearch';
import { useTabBarInset } from '../lib/tabBarInset';
import { filterRecords, splitPinned, type HomeRecord, type RecordFilter } from '../lib/records';
import { onDeepLinkAction } from '../lib/deepLinkActions';
import SyncStatusLine from '../components/home/SyncStatusLine';
import TypeFilterMenu from '../components/home/TypeFilterMenu';
import PasteBar from '../components/home/PasteBar';
import AddButton, { ADD_BUTTON_SIZE, FLOATING_GAP } from '../components/home/AddButton';
import RecordRow, { type RowAction } from '../components/home/RecordRow';
import { copyRecordContent } from '../lib/recordActions';
import { onToast, Toast, useToast } from '../components/Toast';
import { showAlert } from '../components/AppDialog';
import type { HomeStackParamList, RootStackParamList, TabParamList } from '../navigation/AppNavigator';

/** Records rendered per page; more load as the list is scrolled. */
const PAGE_SIZE = 30;

type Section = { key: 'pinned' | 'recent'; title: string; data: HomeRecord[] };

type Props = CompositeScreenProps<
  NativeStackScreenProps<HomeStackParamList, 'Records'>,
  CompositeScreenProps<
    NativeBottomTabScreenProps<TabParamList, 'Home'>,
    NativeStackScreenProps<RootStackParamList>
  >
>;

const keyExtractor = (item: HomeRecord) => item.id;

function AndroidHomeHeader({
  showFilter,
  filter,
  onFilterChange,
}: {
  showFilter: boolean;
  filter: RecordFilter;
  onFilterChange: (next: RecordFilter) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const query = useRecordSearch();

  return (
    <View style={[styles.androidHeader, { paddingTop: insets.top + 10, backgroundColor: colors.background }]}>
      <View style={styles.androidTitleRow}>
        <Text style={[styles.androidTitle, { color: colors.text }]}>{t("记录")}</Text>
        {showFilter ? (
          <TypeFilterMenu variant="pill" value={filter} onChange={onFilterChange} />
        ) : null}
      </View>
      <View style={[styles.androidSearchBox, { backgroundColor: colors.panel, borderColor: colors.line }]}>
        <Feather name="search" size={16} color={colors.mutedText} />
        <TextInput
          value={query}
          onChangeText={setRecordSearch}
          placeholder={t("搜索记录")}
          placeholderTextColor={colors.mutedText}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.androidSearchInput, { color: colors.text }]}
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setRecordSearch('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("清空搜索")}
          >
            <Feather name="x-circle" size={16} color={colors.mutedText} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** How long a deleted WebDAV record can be brought back before the delete is sent. */
const UNDO_DELETE_MS = 4000;

export default function HomeScreen({ navigation }: Props) {
  const language = useLanguage();
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const tabBarHeight = useTabBarInset();
  const sync = useHomeSync();
  const toast = useToast();

  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Typed into the system search bar (see the 记录 stack's options).
  const rawQuery = useRecordSearch();
  const query = useDeferredValue(rawQuery);
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [extraPages, setExtraPages] = useState(0);

  useFocusEffect(
    useCallback(() => {
      void sync.onFocus();
    }, [sync.onFocus]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await sync.refresh();
    } catch (error) {
      showAlert(t("拉取失败"), error instanceof Error ? error.message : t("拉取失败"));
    } finally {
      setRefreshing(false);
    }
  }, [sync.refresh]);

  const uploadTexts = useCallback(async (texts: string[]) => {
    setUploading(true);
    try {
      await sync.upload(texts);
      triggerHaptic('success');
      toast.show(texts.length > 1 ? t("已上传 {0} 条", texts.length) : t("已上传"));
      return true;
    } catch (error) {
      showAlert(t("上传失败"), error instanceof Error ? error.message : t("上传失败"));
      return false;
    } finally {
      setUploading(false);
    }
  }, [sync.upload, toast.show, triggerHaptic]);

  const openDetail = useCallback((record: HomeRecord) => {
    navigation.navigate('RecordDetail', { record });
  }, [navigation]);

  const copyRecord = useCallback(async (record: HomeRecord) => {
    // A failed upload is retried on tap; copying stays in the detail sheet.
    if (record.upload === 'failed') {
      if (!uploading) void uploadTexts([record.content]);
      return;
    }
    try {
      // An image that hasn't fully synced can't be copied; show its details.
      if (!(await copyRecordContent(record))) {
        openDetail(record);
        return;
      }
      if (record.kind !== 'image') {
        await sync.markSelfClipboardText(record.content.trim());
      }
      triggerHaptic('success');
      toast.show(t("已复制"));
    } catch (error) {
      showAlert(t("复制失败"), error instanceof Error ? error.message : t("复制失败"));
    }
  }, [openDetail, sync.markSelfClipboardText, toast.show, triggerHaptic, uploadTexts, uploading]);

  const onRecordAction = useCallback((record: HomeRecord, action: RowAction) => {
    triggerHaptic('selection');
    const fail = (title: string) => (error: unknown) =>
      showAlert(title, error instanceof Error ? error.message : title);

    if (action === 'retry') {
      if (!uploading) void uploadTexts([record.content]);
      return;
    }
    if (record.isLocal) {
      sync.deleteLocal(record).then(() => toast.show(t("已从本机删除"))).catch(fail(t("删除失败")));
      return;
    }
    if (action === 'pin' || action === 'unpin') {
      sync.editRecord(record, action)
        .then(() => toast.show(action === 'pin' ? t("已固定") : t("已取消固定")))
        .catch(fail(action === 'pin' ? t("固定失败") : t("取消固定失败")));
      return;
    }
    // A delete reaches every device. Pinned and tagged records ask first; others can be undone for a moment.
    if (record.is_pinned || record.tags.some((tag) => tag.trim())) {
      showAlert(t("删除这条记录？"), t("电脑和其他设备上的这条也会删除，固定和带标签的记录也一样，删除后无法恢复。"), [
        { text: t("取消"), style: 'cancel' },
        {
          text: t("删除"),
          style: 'destructive',
          onPress: () => {
            sync.editRecord(record, 'delete').then(() => toast.show(t("已删除"))).catch(fail(t("删除失败")));
          },
        },
      ]);
      return;
    }
    const undo = sync.scheduleDelete(record, UNDO_DELETE_MS, fail(t("删除失败")));
    toast.show(t("已删除"), UNDO_DELETE_MS - 400, { label: t("撤销"), onPress: undo });
  }, [sync.deleteLocal, sync.editRecord, sync.scheduleDelete, toast.show, triggerHaptic, uploadTexts, uploading]);

  // Toasts from sheets (e.g. 复制 in the detail sheet) show here.
  useEffect(() => onToast(toast.show), [toast.show]);

  // Centralized tiez://sync-now action dispatched from AppNavigator.
  const syncActionRef = useRef<() => Promise<void>>(async () => {});
  syncActionRef.current = async () => {
    try {
      await sync.refresh();
      toast.show(t("已同步"));
    } catch (err) {
      showAlert(t("同步失败"), err instanceof Error ? err.message : t("同步失败"));
    }
  };
  useEffect(() => onDeepLinkAction((action) => {
    if (action === 'sync') void syncActionRef.current();
  }), []);

  const onLongPress = useCallback((record: HomeRecord) => {
    triggerHaptic('selection');
    openDetail(record);
  }, [openDetail, triggerHaptic]);

  const onTagPress = useCallback((next: string) => {
    triggerHaptic('selection');
    setTag((current) => (current === next ? null : next));
  }, [triggerHaptic]);

  const onPressStatus = useCallback(() => {
    const status = sync.status;
    if (status.state === 'unconfigured') navigation.navigate('Settings', { screen: 'CloudSync', initial: false });
    else if (status.state === 'error') {
      showAlert(t("同步失败"), status.message, [
        { text: t("关闭"), style: 'cancel' },
        { text: t("重试"), onPress: () => void onRefresh() },
      ]);
    } else if (status.state === 'ok') void onRefresh();
  }, [navigation, onRefresh, sync.status]);

  const isFiltering = Boolean(query.trim() || tag || filter !== 'all');

  useEffect(() => setExtraPages(0), [query, tag, filter]);

  const { sections, hiddenCount } = useMemo(() => {
    const { pinned, recent } = splitPinned(filterRecords(sync.records, { filter, query, tag }));
    const limit = isFiltering ? recent.length : PAGE_SIZE * (extraPages + 1);
    const out: Section[] = [];
    if (pinned.length) out.push({ key: 'pinned', title: t("已固定"), data: pinned });
    if (recent.length) out.push({ key: 'recent', title: t("最近"), data: recent.slice(0, limit) });
    return { sections: out, hiddenCount: Math.max(0, recent.length - limit) };
  }, [language, extraPages, filter, isFiltering, query, sync.records, tag]);

  const unconfigured = sync.status.state === 'unconfigured';
  const firstLoad = sync.status.state === 'syncing' && sync.records.length === 0;
  const pending = sync.pendingClipboard;

  // iOS content runs under the translucent/glass tab bar; Android uses a clean docked bar below.
  const floatBottom = (Platform.OS === 'ios' ? tabBarHeight + FLOATING_GAP : 16);
  const FLOAT_ROW_HEIGHT = ADD_BUTTON_SIZE;
  const listBottom = FLOAT_ROW_HEIGHT + 32;

  const openUpload = useCallback((text?: string) => {
    navigation.navigate('Upload', text ? { text } : undefined);
  }, [navigation]);

  const showFilter = sync.records.length > 0 || isFiltering;
  useLayoutEffect(() => {
    if (Platform.OS === 'android') return;
    navigation.setOptions({
      headerRight: showFilter
        ? () => (
            <TypeFilterMenu
              variant="header"
              value={filter}
              onChange={(f) => {
                triggerHaptic('selection');
                setFilter(f);
              }}
            />
          )
        : undefined,
    });
  }, [language, filter, navigation, showFilter, triggerHaptic]);

  const statusLine = useMemo(
    () => <SyncStatusLine status={sync.status} onPress={onPressStatus} />,
    [sync.status, onPressStatus],
  );

  const header = useMemo(() => (
    <View>
      {sections.length === 0 && !unconfigured ? <View style={styles.statusAlone}>{statusLine}</View> : null}
      {tag ? (
        <Pressable onPress={() => setTag(null)} accessibilityRole="button" style={styles.tagFilter}>
          <Text style={[styles.tagFilterText, { color: colors.secondaryText }]}>{t("只看 #")}{tag}</Text>
          <Feather name="x" size={14} color={colors.mutedText} />
        </Pressable>
      ) : null}
      {sync.e2eWarning ? (
        <Pressable onPress={sync.dismissE2eWarning} style={[styles.card, { backgroundColor: colors.panel }]}>
          <Text style={[styles.cardText, { color: colors.text }]}>{t("有设备的同步数据没有加密或密钥不同，已跳过。请让所有设备使用同一把端到端密钥。")}</Text>
          <Text style={[styles.cardHint, { color: colors.mutedText }]}>{t("轻点关闭")}</Text>
        </Pressable>
      ) : null}
      {unconfigured ? (
        <View style={[styles.card, { backgroundColor: colors.panel }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>{t("未开启云端同步")}</Text>
          <Text style={[styles.cardText, { color: colors.secondaryText }]}>{t("配置 WebDAV 后即可同步电脑剪贴板。")}</Text>
          <Pressable
            onPress={() => navigation.navigate('Settings', { screen: 'CloudSync', initial: false })}
            style={({ pressed }) => [styles.cardButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
          >
            <Text style={[styles.cardButtonText, { color: colors.onAccent }]}>{t("去设置")}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  ), [language, colors, navigation, sections.length, statusLine, sync.dismissE2eWarning, sync.e2eWarning, tag, unconfigured]);

  const empty = useMemo(() => (
    firstLoad ? (
      <View style={styles.empty}><ActivityIndicator color={colors.mutedText} /></View>
    ) : (
      <View style={styles.empty}>
        <Text style={[styles.emptyText, { color: colors.mutedText }]}>
          {isFiltering ? t("没有找到匹配的记录") : unconfigured ? '' : t("还没有记录，下拉刷新试试")}
        </Text>
      </View>
    )
  ), [language, colors.mutedText, firstLoad, isFiltering, unconfigured]);

  const firstSectionKey = sections[0]?.key;
  const renderSectionHeader = useCallback(({ section }: { section: Section }) => (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>{section.title}</Text>
      {section.key === firstSectionKey ? statusLine : null}
    </View>
  ), [colors.mutedText, firstSectionKey, statusLine]);

  const renderSectionFooter = useCallback(() => <View style={styles.sectionGap} />, []);

  const renderItem = useCallback(({ item, index, section }: SectionListRenderItemInfo<HomeRecord, Section>) => (
    <RecordRow
      record={item}
      isFirst={index === 0}
      isLast={index === section.data.length - 1}
      activeTag={tag}
      onPress={copyRecord}
      onLongPress={onLongPress}
      onTagPress={onTagPress}
      onAction={onRecordAction}
    />
  ), [copyRecord, onLongPress, onRecordAction, onTagPress, tag]);

  const handleEndReached = useCallback(() => {
    if (hiddenCount > 0) setExtraPages((n) => n + 1);
  }, [hiddenCount]);

  const listFooter = useMemo(() => <View style={{ paddingBottom: listBottom }} />, [listBottom]);

  const listContent = (
    <SectionList
      style={{ backgroundColor: colors.background }}
      sections={sections}
      keyExtractor={keyExtractor}
      contentInsetAdjustmentBehavior="automatic"
      stickySectionHeadersEnabled={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      removeClippedSubviews={Platform.OS === 'android'}
      initialNumToRender={16}
      maxToRenderPerBatch={12}
      windowSize={7}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderSectionHeader={renderSectionHeader}
      renderSectionFooter={renderSectionFooter}
      renderItem={renderItem}
      onEndReachedThreshold={0.5}
      onEndReached={handleEndReached}
      ListFooterComponent={listFooter}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedText} />}
    />
  );

  // On iOS the list must be the screen's first child (no wrapping View) so the
  // system large title collapses as it scrolls. On Android we render our own
  // modern large-title header and capsule search bar cleanly above the list.
  return (
    <>
      {Platform.OS === 'android' ? (
        <View style={[styles.androidRoot, { backgroundColor: colors.background }]}>
          <AndroidHomeHeader
            showFilter={showFilter}
            filter={filter}
            onFilterChange={(f) => {
              triggerHaptic('selection');
              setFilter(f);
            }}
          />
          {listContent}
        </View>
      ) : (
        listContent
      )}
      <View style={[styles.floatRow, { bottom: floatBottom }]} pointerEvents="box-none">
        {pending ? (
          <PasteBar
            text={pending}
            style={styles.pasteBar}
            uploading={uploading}
            onUpload={() => void uploadTexts([pending])}
            onOpen={() => openUpload(pending)}
          />
        ) : null}
        <AddButton onPress={() => openUpload()} />
      </View>
      <Toast
        message={toast.message}
        anim={toast.anim}
        bottom={floatBottom + FLOAT_ROW_HEIGHT + 12}
        action={toast.action}
        onAction={toast.hide}
      />
    </>
  );
}

const styles = StyleSheet.create({
  androidRoot: { flex: 1 },
  androidHeader: {
    paddingHorizontal: Space.page,
    paddingBottom: 12,
    gap: 12,
  },
  androidTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  androidTitle: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  androidSearchBox: {
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  androidSearchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  floatRow: {
    position: 'absolute',
    left: Space.page,
    right: Space.page,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: FLOATING_GAP,
  },
  pasteBar: { flex: 1 },
  statusAlone: { paddingHorizontal: Space.page * 2, paddingTop: 4, paddingBottom: 8 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.page * 2,
    paddingBottom: 6,
  },
  tagFilter: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginLeft: Space.page + 4, marginBottom: 10 },
  tagFilterText: { fontSize: FontSize.secondary },
  sectionTitle: { fontSize: FontSize.secondary },
  sectionGap: { height: 22 },
  card: { marginHorizontal: Space.page, marginBottom: 16, borderRadius: Radius.list, padding: 16, gap: 4 },
  cardTitle: { fontSize: FontSize.body, fontWeight: '600' },
  cardText: { fontSize: 14, lineHeight: 20 },
  cardHint: { fontSize: FontSize.min, marginTop: 4 },
  cardButton: { alignSelf: 'flex-start', marginTop: 10, height: 34, paddingHorizontal: 16, borderRadius: Radius.pill, justifyContent: 'center' },
  cardButtonText: { fontSize: 15, fontWeight: '600' },
  pressed: { transform: [{ scale: 0.97 }] },
  empty: { paddingVertical: 32, alignItems: 'center' },
  emptyText: { fontSize: 14 },
});

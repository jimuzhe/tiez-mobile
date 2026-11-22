import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useBottomTabBarHeight } from 'react-native-bottom-tabs';
import * as Clipboard from 'expo-clipboard';
import * as MediaLibrary from 'expo-media-library';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { FontSize, Radius, Space } from '../theme/tokens';
import { useHomeSync } from '../hooks/useHomeSync';
import { filterRecords, imageFileExtensionFromUri, isImageUri, splitPinned, type HomeRecord, type RecordFilter } from '../lib/records';
import SyncStatusLine from '../components/home/SyncStatusLine';
import TypeFilterMenu from '../components/home/TypeFilterMenu';
import PasteBar from '../components/home/PasteBar';
import AddButton, { ADD_BUTTON_SIZE, FLOATING_GAP } from '../components/home/AddButton';
import RecordRow from '../components/home/RecordRow';
import RecordDetailSheet from '../components/home/RecordDetailSheet';
import { Toast, useToast } from '../components/Toast';

type Section = { key: 'pinned' | 'recent'; title: string; data: HomeRecord[] };

export default function HomeScreen({ navigation }: any) {
  const { colors } = useTheme();
  const { triggerHaptic } = useHaptics();
  const tabBarHeight = useBottomTabBarHeight() ?? 0;
  const sync = useHomeSync();
  const toast = useToast();

  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [detail, setDetail] = useState<HomeRecord | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [extraPages, setExtraPages] = useState(0);
  const [, setClock] = useState(0);

  // Keep "x 分钟前" labels current.
  useEffect(() => {
    const timer = setInterval(() => setClock((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void sync.onFocus();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sync.onFocus])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await sync.refresh();
    } catch (error) {
      Alert.alert('拉取失败', error instanceof Error ? error.message : '拉取失败');
    } finally {
      setRefreshing(false);
    }
  }, [sync.refresh]);

  const uploadTexts = useCallback(async (texts: string[]) => {
    setUploading(true);
    try {
      await sync.upload(texts);
      triggerHaptic('success');
      toast.show(texts.length > 1 ? `已上传 ${texts.length} 条` : '已上传');
      return true;
    } catch (error) {
      Alert.alert('上传失败', error instanceof Error ? error.message : '上传失败');
      return false;
    } finally {
      setUploading(false);
    }
  }, [sync.upload, toast.show, triggerHaptic]);

  const copyRecord = useCallback(async (record: HomeRecord) => {
    try {
      if (record.kind === 'image') {
        const matched = record.content.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
        if (!matched) {
          setDetail(record);
          return;
        }
        await Clipboard.setImageAsync(matched[1]);
      } else {
        await Clipboard.setStringAsync(record.content);
        sync.setClipboardText(record.content.trim());
      }
      triggerHaptic('success');
      toast.show('已复制');
    } catch (error) {
      Alert.alert('复制失败', error instanceof Error ? error.message : '复制失败');
    }
  }, [sync.setClipboardText, toast.show, triggerHaptic]);

  const saveImage = useCallback(async (record: HomeRecord) => {
    const imageUri = record.content;
    if (!isImageUri(imageUri)) {
      Alert.alert('暂不可保存', '这张图片还没有同步完整，暂时无法保存到相册。');
      return;
    }
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('权限不足', '需要相册权限才能保存图片。');
        return;
      }
      let assetUri = imageUri;
      const dir = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory ?? '';
      const fileUri = `${dir}tiez-sync-image-${Date.now()}.${imageFileExtensionFromUri(imageUri)}`;
      if (imageUri.startsWith('data:image/')) {
        const matched = imageUri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!matched) throw new Error('图片数据格式不正确');
        await LegacyFileSystem.writeAsStringAsync(fileUri, matched[2], { encoding: LegacyFileSystem.EncodingType.Base64 });
        assetUri = fileUri;
      } else if (imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
        assetUri = (await LegacyFileSystem.downloadAsync(imageUri, fileUri)).uri;
      }
      await MediaLibrary.saveToLibraryAsync(assetUri);
      triggerHaptic('success');
      toast.show('已保存到相册');
    } catch (error) {
      Alert.alert('保存失败', error instanceof Error ? error.message : '保存图片失败');
    }
  }, [toast.show, triggerHaptic]);

  const onLongPress = useCallback((record: HomeRecord) => {
    triggerHaptic('selection');
    setDetail(record);
  }, [triggerHaptic]);

  const onTagPress = useCallback((next: string) => {
    triggerHaptic('selection');
    setTag((current) => (current === next ? null : next));
  }, [triggerHaptic]);

  const onPressStatus = useCallback(() => {
    const status = sync.status;
    if (status.state === 'unconfigured') navigation.navigate('Settings');
    else if (status.state === 'error') {
      Alert.alert('同步失败', status.message, [
        { text: '关闭', style: 'cancel' },
        { text: '重试', onPress: () => void onRefresh() },
      ]);
    } else if (status.state === 'ok') void onRefresh();
  }, [navigation, onRefresh, sync.status]);

  // Android tile, app shortcuts and tiez:// links.
  const deepLinkRef = useRef<(url: string) => void>(() => {});
  deepLinkRef.current = async (url: string) => {
    if (url.includes('scanner')) {
      triggerHaptic();
      navigation.navigate('Scanner');
      return;
    }
    if (url.includes('sync-pull')) {
      triggerHaptic();
      navigation.navigate('Home');
      try {
        const settings = await sync.loadSettings();
        const entries = await sync.pull(settings, true);
        // Same as before: put the newest text record straight onto the clipboard.
        const first = entries[0];
        if (first && ['text', 'code', 'url'].includes(first.content_type)) {
          await Clipboard.setStringAsync(first.content);
          sync.setClipboardText(first.content.trim());
          Alert.alert('同步成功', `已自动复制最新内容：\n${first.content.substring(0, 50)}${first.content.length > 50 ? '...' : ''}`);
        }
      } catch (err: any) {
        Alert.alert('获取失败', err?.message ?? '获取失败');
      }
      return;
    }
    if (url.includes('sync-push') || url.includes('sync-now')) {
      navigation.navigate('Home');
      const clip = await sync.readClipboard();
      if (clip) {
        triggerHaptic();
        sync.upload([clip]).catch((err) => Alert.alert('快捷同步失败', err?.message ?? '同步失败'));
      }
    }
  };

  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => deepLinkRef.current(url));
    Linking.getInitialURL().then((url) => {
      if (url) deepLinkRef.current(url);
    });
    return () => sub.remove();
  }, []);

  const pageSize = sync.settings && sync.settings.recentLimit > 0 ? sync.settings.recentLimit : 10;
  const isFiltering = Boolean(query.trim() || tag || filter !== 'all');

  useEffect(() => setExtraPages(0), [query, tag, filter]);

  const { sections, hiddenCount } = useMemo(() => {
    const { pinned, recent } = splitPinned(filterRecords(sync.records, { filter, query, tag }));
    const limit = isFiltering ? recent.length : pageSize * (extraPages + 1);
    const out: Section[] = [];
    if (pinned.length) out.push({ key: 'pinned', title: '已固定', data: pinned });
    if (recent.length) out.push({ key: 'recent', title: '最近', data: recent.slice(0, limit) });
    return { sections: out, hiddenCount: Math.max(0, recent.length - limit) };
  }, [extraPages, filter, isFiltering, pageSize, query, sync.records, tag]);

  const unconfigured = sync.status.state === 'unconfigured';
  const firstLoad = sync.status.state === 'syncing' && sync.records.length === 0;
  const pending = sync.pendingClipboard;

  // iOS content runs under the translucent tab bar; Android lays it out above.
  // Same gap above the tab bar as between the ＋ and the bar.
  const floatBottom = (Platform.OS === 'ios' ? tabBarHeight : 0) + FLOATING_GAP;
  const FLOAT_ROW_HEIGHT = ADD_BUTTON_SIZE; // ＋ and the 刚复制 capsule share this height
  // On iOS the list's automatic content inset already clears the tab bar,
  // so only the floating row needs extra room.
  const listBottom = 8 + FLOAT_ROW_HEIGHT + 24;

  const openUpload = useCallback((text?: string) => {
    navigation.navigate('Upload', text ? { text } : undefined);
  }, [navigation]);

  // System large title and the search bar in the navigation bar. ＋ lives at
  // the bottom-right (see the floating row below).
  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: {
        placeholder: '搜索',
        hideWhenScrolling: false,
        autoCapitalize: 'none',
        cancelButtonText: '取消',
        textColor: colors.text,
        tintColor: colors.text,
        headerIconColor: colors.mutedText,
        hintTextColor: colors.mutedText,
        onChangeText: (e: { nativeEvent: { text: string } }) => setQuery(e.nativeEvent.text),
        onCancelButtonPress: () => setQuery(''),
        onClose: () => setQuery(''),
      },
    });
  }, [colors, navigation]);

  // 「全部 ▾」 lives in the navigation bar's right slot, so the row above the
  // large title is used instead of adding a row under the search bar.
  const showFilter = sync.records.length > 0 || isFiltering;
  useLayoutEffect(() => {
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
  }, [filter, navigation, showFilter, triggerHaptic]);

  const statusLine = <SyncStatusLine status={sync.status} onPress={onPressStatus} />;

  const header = (
    <View>
      {/* With no sections to sit beside, the status gets its own short line. */}
      {sections.length === 0 && !unconfigured ? <View style={styles.statusAlone}>{statusLine}</View> : null}
      {tag ? (
        <Pressable onPress={() => setTag(null)} accessibilityRole="button" style={styles.tagFilter}>
          <Text style={[styles.tagFilterText, { color: colors.secondaryText }]}>只看 #{tag}</Text>
          <Feather name="x" size={14} color={colors.mutedText} />
        </Pressable>
      ) : null}
      {sync.e2eWarning ? (
        <Pressable onPress={sync.dismissE2eWarning} style={[styles.card, { backgroundColor: colors.panel }]}>
          <Text style={[styles.cardText, { color: colors.text }]}>
            有设备的同步数据没有加密或密钥不同，已跳过。请让所有设备使用同一把端到端密钥。
          </Text>
          <Text style={[styles.cardHint, { color: colors.mutedText }]}>轻点关闭</Text>
        </Pressable>
      ) : null}
      {unconfigured ? (
        <View style={[styles.card, { backgroundColor: colors.panel }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>还没有开启 WebDAV 同步</Text>
          <Text style={[styles.cardText, { color: colors.secondaryText }]}>
            在设置里填写 WebDAV 后，这里会显示电脑上复制过的内容。
          </Text>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            style={({ pressed }) => [styles.cardButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}
          >
            <Text style={[styles.cardButtonText, { color: colors.onAccent }]}>去设置</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const empty = firstLoad ? (
    <View style={styles.empty}><ActivityIndicator color={colors.mutedText} /></View>
  ) : (
    <View style={styles.empty}>
      <Text style={[styles.emptyText, { color: colors.mutedText }]}>
        {isFiltering ? '没有找到匹配的记录' : unconfigured ? '' : '还没有记录，下拉刷新试试'}
      </Text>
    </View>
  );

  // The list must be the screen's first child (no wrapping View) so the
  // system large title collapses as it scrolls.
  return (
    <>
      <SectionList
        style={{ backgroundColor: colors.background }}
        sections={sections}
        keyExtractor={(item) => item.id}
        contentInsetAdjustmentBehavior="automatic"
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>{section.title}</Text>
            {/* Sync status shares the first section's header line. */}
            {section.key === sections[0]?.key ? statusLine : null}
          </View>
        )}
        renderSectionFooter={() => <View style={styles.sectionGap} />}
        renderItem={({ item, index, section }) => (
          <RecordRow
            record={item}
            isFirst={index === 0}
            isLast={index === section.data.length - 1}
            activeTag={tag}
            onPress={copyRecord}
            onLongPress={onLongPress}
            onTagPress={onTagPress}
          />
        )}
        ListFooterComponent={
          <View style={{ paddingBottom: listBottom }}>
            {hiddenCount > 0 ? (
              <Pressable onPress={() => setExtraPages((n) => n + 1)} hitSlop={8} style={styles.more}>
                <Text style={[styles.moreText, { color: colors.secondaryText }]}>显示更多</Text>
              </Pressable>
            ) : null}
          </View>
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedText} />}
      />
      {/* ＋ and 刚复制 share one row above the tab bar so they never overlap.
          The iOS 26 tab bar is centred by the system and can't be moved, and
          a 56pt circle beside it would collide on narrow phones. */}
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
      <Toast message={toast.message} anim={toast.anim} bottom={floatBottom + FLOAT_ROW_HEIGHT + 12} />
      <RecordDetailSheet
        record={detail}
        onClose={() => setDetail(null)}
        onCopy={(record) => {
          setDetail(null);
          void copyRecord(record);
        }}
        onSaveImage={(record) => void saveImage(record)}
      />
    </>
  );
}

const styles = StyleSheet.create({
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
  more: { alignSelf: 'center', paddingVertical: 8 },
  moreText: { fontSize: 14, fontWeight: '500' },
});

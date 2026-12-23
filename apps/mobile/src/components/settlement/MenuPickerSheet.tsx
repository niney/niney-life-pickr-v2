import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  SETTLEMENT_MENU_BOARD_NOTE,
  SETTLEMENT_MENU_BOARD_TITLE,
  searchSettlementMenus,
  settlementMenuSub,
  useTheme,
  type SettlementMenuOption,
  type Theme,
} from '@repo/shared';

interface Props {
  open: boolean;
  menus: SettlementMenuOption[];
  // 메뉴를 아직 받아오는 중 — 빈 목록을 "등록된 메뉴가 없습니다" 로 읽히지 않게 구분한다.
  loading?: boolean;
  onPick: (menu: SettlementMenuOption) => void;
  onClose: () => void;
}

// 식당의 등록 메뉴와 메뉴판 사진에서 찾은 메뉴 중에서 검색해 항목을 추가하는 풀스크린
// 시트. 차수의 placeId 의 식당 메뉴 목록을 Step3 가 전달한다.
export const MenuPickerSheet = ({ open, menus, loading = false, onPick, onClose }: Props) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) setQ('');
  }, [open]);

  const filtered = useMemo(() => searchSettlementMenus(menus, q), [menus, q]);
  // 사진 메뉴는 등록 메뉴 뒤에 이어진다 — 첫 줄 앞에 어디서 온 것인지 밝힌다.
  const firstFromPhoto = filtered.find((m) => m.menuBoard)?.key;

  return (
    <Modal
      visible={open}
      onRequestClose={onClose}
      animationType="slide"
      presentationStyle="formSheet"
    >
      <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.bg }]}>
        <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
          <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
            메뉴에서 추가
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="닫기"
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeButton,
              {
                backgroundColor: pressed
                  ? theme.colors.surfaceAlt
                  : 'transparent',
              },
            ]}
          >
            <Text style={{ color: theme.colors.text, fontSize: 18 }}>✕</Text>
          </Pressable>
        </View>

        <View style={styles.searchWrap}>
          <TextInput
            value={q}
            placeholder="메뉴 검색"
            placeholderTextColor={theme.colors.textMuted}
            onChangeText={setQ}
            style={styles.search}
            autoFocus
          />
        </View>

        {loading ? (
          <View style={[styles.statusBox, styles.loadingBox]}>
            <ActivityIndicator size="small" color={theme.colors.textMuted} />
            <Text style={{ color: theme.colors.textMuted, fontSize: 13 }}>
              메뉴 불러오는 중…
            </Text>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.statusBox}>
            <Text
              style={{ color: theme.colors.textMuted, fontSize: 13, textAlign: 'center' }}
            >
              {menus.length === 0
                ? '등록된 메뉴가 없습니다.'
                : '검색 결과가 없습니다.'}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(m) => m.key}
            keyboardShouldPersistTaps="handled"
            // 열자마자 키보드가 올라와 목록 끝(술·음료가 몰리는 자리)을 가린다 — 끌면 내린다.
            keyboardDismissMode="on-drag"
            ItemSeparatorComponent={() => (
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: theme.colors.border,
                }}
              />
            )}
            renderItem={({ item: m }) => {
              const sub = settlementMenuSub(m);
              return (
                <View>
                  {m.key === firstFromPhoto && (
                    <View style={[styles.note, { backgroundColor: theme.colors.surfaceAlt }]}>
                      <Text style={[styles.noteTitle, { color: theme.colors.text }]}>
                        {SETTLEMENT_MENU_BOARD_TITLE}
                      </Text>
                      <Text style={[styles.noteText, { color: theme.colors.textMuted }]}>
                        {SETTLEMENT_MENU_BOARD_NOTE}
                      </Text>
                    </View>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      onPick(m);
                      onClose();
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      {
                        backgroundColor: pressed
                          ? theme.colors.surfaceAlt
                          : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.rowText}>
                      <Text
                        style={[styles.rowName, { color: theme.colors.text }]}
                        numberOfLines={1}
                      >
                        {m.name}
                      </Text>
                      {sub && (
                        <Text
                          style={[styles.rowSub, { color: theme.colors.textMuted }]}
                          numberOfLines={1}
                        >
                          {sub}
                        </Text>
                      )}
                    </View>
                    {m.priceLabel && (
                      <Text style={[styles.rowPrice, { color: theme.colors.textMuted }]}>
                        {m.priceLabel}
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    container: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerTitle: { fontSize: 15, fontWeight: '600' },
    closeButton: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    searchWrap: { padding: 12 },
    search: {
      fontSize: 15,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      color: theme.colors.text,
      backgroundColor: theme.colors.surface,
    },
    statusBox: { padding: 24, alignItems: 'center' },
    loadingBox: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    rowText: { flex: 1, gap: 2 },
    rowName: { fontSize: 14, fontWeight: '500' },
    rowSub: { fontSize: 12 },
    rowPrice: { fontSize: 12, fontVariant: ['tabular-nums'] },
    note: { paddingHorizontal: 16, paddingVertical: 10, gap: 2 },
    noteTitle: { fontSize: 13, fontWeight: '600' },
    noteText: { fontSize: 12, lineHeight: 17 },
  });

import { Fragment, useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ApiError, useMealDraftStore, useMealPlaceMenus, useTheme, type Theme } from '@repo/shared';
import { hapticSelection } from '~/lib/haptics';
import { MealMenuBoardNote, MealPlaceMenuRow } from './MealPlaceMenuRow';
import { mealFont, mealRadius } from './mealTokens';

// 그 집 메뉴에서 넣기(앱) — 기록에 등록 식당이 정해지면 '먹은 음식' 맨 위에 그 집 메뉴가 뜬다. 누르면 항목이 되고
// (이름은 통계가 묶는 표준명, 그 집 메뉴명·가격은 항목에 따로 남는다) 다시 누르면 빠진다. 빈 줄 채우기·같은 음식 줄에
// 잇기·세트 풀기는 스토어(toggleMenuItem)가 한다. 이름만 적은 식당·메뉴 없는 식당이면 아무것도 그리지 않는다.
//
// 목록이 길다(식당당 중앙값 13개, 100개 넘는 집도 있다). 입력 화면은 ScrollView 라 안에 세로 목록을 겹치지 않고
// (웹의 높이 고정 목록은 휴대폰에서 손가락이 그 위에 있으면 페이지 대신 목록이 움직였다) 앞의 몇 줄만 보이고
// 나머지는 음식 찾기 시트에서 본다 — 여러 개를 이어 누르고 [완료]로 닫는 것, 찾기 칸, 넣은 개수는 그 시트가 이미 한다.
// 고르는 묶음이 있는 메뉴(코스의 "짜장면 / 짬뽕")도 시트에서 고른다 — 고르는 칸이 커서 여기서 펼치면 화면을 다 쓴다.

/** 입력 화면에 바로 보이는 메뉴 수. */
const PREVIEW_COUNT = 4;

export const MealPlaceMenus = ({
  onOpenAll,
  onOpenMenu,
}: {
  /** "메뉴 N개 모두 보기" — 음식 찾기 시트를 메뉴 전부가 보이게 연다. */
  onOpenAll: () => void;
  /** 고르는 묶음이 있는 메뉴를 눌렀다 — 음식 찾기 시트를 그 메뉴의 고르는 칸이 열린 채로 연다. */
  onOpenMenu: (menuName: string) => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const placeId = useMealDraftStore((s) => s.placeId);
  const placeName = useMealDraftStore((s) => s.placeName);
  const items = useMealDraftStore((s) => s.items);
  const toggleMenuItem = useMealDraftStore((s) => s.toggleMenuItem);
  const menus = useMealPlaceMenus(placeId);

  if (!placeId) return null;
  if (menus.isLoading) {
    return (
      <View style={styles.status}>
        <ActivityIndicator size="small" color={theme.colors.textMuted} />
        <Text style={styles.statusText}>{placeName} 메뉴를 불러오는 중…</Text>
      </View>
    );
  }
  // 식당이 지워졌으면(404) 메뉴 없는 식당처럼 조용히 둔다. 그 밖의 실패는 알린다 — 알리지 않으면 메뉴 없는 집과
  // 구별되지 않는다(재시도도 꺼져 있다). 받아 둔 목록이 있으면(다시 받기만 실패) 그 목록을 그대로 쓴다.
  if (menus.isError && !menus.data) {
    if (menus.error instanceof ApiError && menus.error.statusCode === 404) return null;
    return (
      <View style={styles.status}>
        <Text style={[styles.statusText, styles.statusFill]}>{placeName} 메뉴를 불러오지 못했어요.</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void menus.refetch()}
          disabled={menus.isFetching}
          hitSlop={8}
        >
          <Text style={styles.link}>{menus.isFetching ? '다시 받는 중…' : '다시 시도'}</Text>
        </Pressable>
      </View>
    );
  }
  const list = menus.data?.menus ?? [];
  if (list.length === 0) return null;

  const chosen = new Set(items.flatMap((item) => (item.menuName ? [item.menuName] : [])));
  const shown = list.slice(0, PREVIEW_COUNT);
  const firstFromPhoto = shown.find((menu) => menu.fromMenuBoard);
  // 구성마다 양이 '조금'으로 들어가는 메뉴(코스)가 있는 집.
  const hasCourse = list.some((menu) => menu.foods.some((food) => food.portion === 'small'));

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>
        {menus.data?.placeName ?? placeName} 메뉴 <Text style={styles.labelCount}>{list.length}개</Text>
        {menus.data?.pending ? <Text style={styles.labelCount}> · 구성과 열량을 찾는 중…</Text> : null}
      </Text>
      <View style={styles.card}>
        {shown.map((menu, index) => {
          const on = chosen.has(menu.menuName);
          // 넣기 전에 골라야 하는 메뉴 — 시트에서 고른다. 이미 넣은 메뉴는 다시 누르면 빠진다.
          const mustChoose = !on && (menu.choices?.length ?? 0) > 0;
          return (
            <Fragment key={menu.menuName}>
              {menu === firstFromPhoto ? <MealMenuBoardNote /> : null}
              <MealPlaceMenuRow
                menu={menu}
                on={on}
                mustChoose={mustChoose}
                first={index === 0}
                onPress={() => {
                  hapticSelection();
                  if (mustChoose) onOpenMenu(menu.menuName);
                  else toggleMenuItem(menu);
                }}
              />
            </Fragment>
          );
        })}
        {list.length > shown.length ? (
          <Pressable
            accessibilityRole="button"
            onPress={onOpenAll}
            style={({ pressed }) => [
              styles.more,
              pressed ? { backgroundColor: theme.colors.surfaceAlt } : null,
            ]}
          >
            <Text style={styles.moreText}>메뉴 {list.length}개 모두 보기</Text>
            <MaterialCommunityIcons name="chevron-right" size={18} color={theme.colors.primary} />
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.hint}>
        누르면 먹은 음식에 들어가요. 열량은 1인분 기준이라, 나눠 먹었으면 양을 맞춰 주세요.
        {hasCourse ? ' 코스는 음식마다 조금씩 먹은 것으로 들어가요.' : ''}
      </Text>
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    statusText: { fontSize: mealFont.footnote, color: theme.colors.textMuted },
    statusFill: { flex: 1 },
    link: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.primary },
    label: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.textMuted },
    labelCount: { fontWeight: '400' },
    card: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.control,
      overflow: 'hidden',
    },
    more: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
    },
    moreText: { fontSize: mealFont.callout, fontWeight: '600', color: theme.colors.primary },
    hint: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
  });

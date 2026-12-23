import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  linkRecognizedToPlaceMenus,
  useMealDraftStore,
  useTheme,
  type MealMenuLinkResult,
  type Theme,
} from '@repo/shared';
import { MEAL_NEARBY_AUTO_WINDOW_MS, type LatLng } from '@repo/utils';
import { useMealNearbyPlacesNative } from '~/hooks/useMealNearbyPlacesNative';
import { Note } from '~/components/common/Cards';
import { MealNearbyRow } from './MealNearbyRow';
import { MealPlaceSearch, type MealPlacePick } from './MealPlaceSearch';
import { Chip, MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 어디서 먹었나요(앱) — 등록된 식당을 찾아 고르거나, 없으면 이름만 적는다. 식당을 먼저 알아야 그 집 메뉴에서 고를 수
// 있고 사진 인식도 그 집 메뉴를 힌트로 쓰니 입력 화면 맨 위에 둔다(예전엔 맨 아래 '식당 / 장소'였다). 고르면
// '먹은 음식'에 그 집 메뉴가 뜬다(MealPlaceMenus).
//
// 검색칸 아래에는 근처 식당 후보(MealNearbyRow — 사진 찍은 곳이나 지금 위치)가 칩으로 뜬다. 누르면 그 식당이다.
//
// 식당을 고르면 사진에서 이미 찾아 둔 음식을 그 집 메뉴에 잇는다(linkRecognizedToPlaceMenus) — 하나도 안 맞으면
// 그 집 메뉴를 힌트로 사진을 다시 인식할 수 있게 한다(이때만 인식 한도를 쓴다. 골랐다고 자동으로 다시 인식하지 않는다).
// 식당·메뉴 상태는 setPlace 로만 바꾼다 — 앞 식당의 메뉴 연결을 풀고 식사 방식을 외식으로 두는 일을 스토어가 한다.

export const MealPlaceSection = ({
  locked,
  recognizeAgain,
  addOnOpen,
  isNew,
  photoLocation,
}: {
  /** 올리기·인식·저장 중 — 찾기·바꾸기·지우기를 잠근다. */
  locked: boolean;
  /** 사진이 있고 지금 다시 인식할 수 있으면 넘긴다 — 찾아 둔 음식이 이 집 메뉴와 하나도 안 맞을 때 쓴다. */
  recognizeAgain?: () => void;
  /** 열 때 쓰던 기록에 얹을 식당(맛집 상세의 '여기서 먹었어요') — 고른 것과 같이 사진 속 음식도 그 집 메뉴에 잇는다. */
  addOnOpen?: MealPlacePick;
  /** 새 기록인지 — 고치는 중이면 지금 위치는 먹은 곳이 아니라 열자마자 찾지 않는다. */
  isNew: boolean;
  /** 넣은 사진을 찍은 곳(EXIF) — 있으면 지금 위치를 묻지 않고 그 근처를 내놓는다. */
  photoLocation: LatLng | null;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const queryClient = useQueryClient();
  const placeName = useMealDraftStore((s) => s.placeName);
  const setPlace = useMealDraftStore((s) => s.setPlace);
  // 고른 식당을 바꾸는 중 — 검색칸을 다시 연다(고르지 않고 닫으면 원래 식당 그대로).
  const [changing, setChanging] = useState(false);
  // 방금 고른 식당의 메뉴에 사진 속 음식을 이은 결과(알림용).
  const [link, setLink] = useState<MealMenuLinkResult | null>(null);
  // 잇는 사이 식당을 또 바꾸면 앞 요청의 결과는 버린다.
  const linkSeq = useRef(0);

  // 고른 식당을 draft 에 두고, 등록 식당이면 사진 속 음식을 그 집 메뉴에 잇는다.
  const applyPlace = (place: MealPlacePick) => {
    setPlace(place);
    linkSeq.current += 1;
    if (!place.placeId) return;
    const seq = linkSeq.current;
    void linkRecognizedToPlaceMenus(queryClient).then((result) => {
      if (linkSeq.current === seq) setLink(result);
    });
  };

  // 지금 먹은 새 기록(식당 없음)만 열자마자 근처를 찾아본다 — 지난 끼니를 적는 중이면 지금 있는 곳은 먹은 곳이 아니다.
  const [nearbyOnOpen] = useState(() => {
    const current = useMealDraftStore.getState();
    return (
      isNew &&
      !addOnOpen &&
      current.placeName === null &&
      Math.abs(Date.now() - new Date(current.eatenAt).getTime()) <= MEAL_NEARBY_AUTO_WINDOW_MS
    );
  });
  const nearby = useMealNearbyPlacesNative({ photoLocation, auto: nearbyOnOpen });

  const pick = (place: MealPlacePick) => {
    setChanging(false);
    setLink(null);
    applyPlace(place);
  };

  useEffect(() => {
    if (addOnOpen) applyPlace(addOnOpen);
    // 열 때 한 번만 — 뒤에 식당을 지우거나 바꾸면 그대로 둔다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = placeName !== null && !changing;

  return (
    <MealSection>
      <MealSectionTitle
        title="어디서 먹었나요"
        sub={chosen ? null : '선택 — 식당을 고르면 그 집 메뉴가 떠요'}
      />
      {chosen ? (
        <View style={styles.chosenRow}>
          <View style={styles.chosenBox}>
            <MaterialCommunityIcons name="silverware-fork-knife" size={18} color={theme.colors.primary} />
            <Text style={styles.chosenName} numberOfLines={1}>
              {placeName}
            </Text>
          </View>
          <Chip
            label="바꾸기"
            accessibilityLabel={`${placeName} 바꾸기`}
            disabled={locked}
            onPress={() => setChanging(true)}
          />
          <Chip
            label="지우기"
            accessibilityLabel={`${placeName} 지우기`}
            disabled={locked}
            // 식당을 지우면 그 집 메뉴 연결도 함께 풀린다(음식은 남는다).
            onPress={() => {
              linkSeq.current += 1;
              setPlace(null);
              setLink(null);
            }}
          />
        </View>
      ) : (
        <View style={styles.find}>
          <MealPlaceSearch
            autoFocus={changing}
            locked={locked}
            onPick={pick}
            onCancel={changing ? () => setChanging(false) : undefined}
          />
          <MealNearbyRow nearby={nearby} locked={locked} onPick={pick} />
        </View>
      )}
      {chosen && link && link.linked > 0 ? (
        <Text style={styles.linked} accessibilityRole="text">
          사진에서 찾은 음식 {link.linked}개를 이 집 메뉴에 이었어요. 확인해 주세요.
        </Text>
      ) : null}
      {chosen && link && link.linked === 0 && link.unmatched > 0 && recognizeAgain ? (
        <Note
          tone="warn"
          trailing={
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setLink(null);
                recognizeAgain();
              }}
              hitSlop={6}
            >
              <Text style={styles.noteAction}>이 집 메뉴로 다시 인식</Text>
            </Pressable>
          }
        >
          사진에서 찾은 음식이 이 집 메뉴와 맞지 않아요.
        </Note>
      ) : null}
    </MealSection>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    find: { gap: 10 },
    chosenRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    chosenBox: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: mealRadius.control,
      backgroundColor: theme.colors.surfaceAlt,
    },
    chosenName: { flex: 1, fontSize: mealFont.body, fontWeight: '600', color: theme.colors.text },
    linked: { fontSize: mealFont.footnote, lineHeight: 18, color: theme.colors.textMuted },
    noteAction: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.primary },
  });

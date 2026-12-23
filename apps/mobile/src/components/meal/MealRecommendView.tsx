import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  MEAL_ALLERGEN_LABEL,
  type MealRecommendationSideType,
  type MealRecommendationType,
  type MealSlotType,
  type MealTypeType,
} from '@repo/api-contract';
import {
  ApiError,
  recommendationHistoryFoods,
  recommendationProgressLabel,
  recommendationWhenLabel,
  useAirLocation,
  startMealDraftFromRecommendation,
  useCreateMealRecommendation,
  useDeleteAllMealRecommendations,
  useDeleteMealRecommendation,
  useMealRecommendationContext,
  useMealRecommendationEvent,
  useMealRecommendationFeedback,
  useMealRecommendations,
  useTheme,
  type Theme,
} from '@repo/shared';
import {
  FOOD_DISH_TYPE_LABEL,
  MEAL_SLOTS,
  MEAL_SLOT_LABEL,
  MEAL_TYPES,
  MEAL_TYPE_LABEL,
  guessMealSlot,
  mealDateLabel,
  toLocalDateKey,
} from '@repo/utils';
import { Note, StateBlock } from '~/components/common/Cards';
import { FoodRestaurantMatches } from './FoodRestaurantMatches';
import { Chip, ChipRow, FieldLabel, MealButton, MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius, useMealFabInsets } from './mealTokens';

// 다음 끼니 추천 — 끼니·상황을 고르고 받는다. 서버가 같은 날·끼니·프로필이면 캐시를 돌려주므로
// "추천받기"는 싸고, "다시 추천"만 LLM 을 새로 부른다(일일 한도도 그때만 센다).
//
// "먹은 메뉴 기록"은 추천을 그대로 기록으로 넘긴다 — draft 에 음식을 넣고 입력 화면으로 보낸다.

// 추천 카드의 곁들임 한 줄 — "곁들이면 좋아요 · 파프리카(비타민 C) · 당근(비타민 A)".
const sidesText = (sides: ReadonlyArray<MealRecommendationSideType>): string =>
  `곁들이면 좋아요 · ${sides.map((s) => `${s.name}(${s.nutrients.join('·')})`).join(' · ')}`;

export const MealRecommendView = ({
  initialSlot,
  onOpenAnalysis,
}: {
  initialSlot?: MealSlotType;
  // 곁들임 줄의 '영양 보기' — 분석은 같은 화면(app/meal/index.tsx)의 탭이라 그 화면이 탭을 바꿔 준다
  // (router.push('/meal?tab=…') 는 같은 화면을 한 겹 더 쌓는다).
  onOpenAnalysis?: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const router = useRouter();
  const { contentBottom } = useMealFabInsets();

  const [slot, setSlot] = useState<MealSlotType>(() => initialSlot ?? guessMealSlot(new Date()));
  const [mealType, setMealType] = useState<MealTypeType | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [current, setCurrent] = useState<MealRecommendationType | null>(null);
  // '최근 추천' 목록에서 예전 추천을 골라 보는 중인지 — 새로 받거나 '최신 추천으로'를 누르면 풀린다(웹과 같다).
  const [browsing, setBrowsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 지운 추천 id — 목록·직전 추천이 다시 받아지기 전에 지운 추천이 잠깐 되살아나지 않게 가린다(웹과 같다).
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(() => new Set());
  const scrollRef = useRef<ScrollView>(null);
  // 추천 카드의 스크롤 위치 — 목록에서 고르면 바뀐 카드로 올려 보여 준다.
  const cardY = useRef(0);

  const ctx = useMealRecommendationContext();
  const history = useMealRecommendations(5);
  const airLocation = useAirLocation();
  const create = useCreateMealRecommendation();
  const recommendationEvent = useMealRecommendationEvent();
  const feedback = useMealRecommendationFeedback();
  const removeOne = useDeleteMealRecommendation();
  const removeAll = useDeleteAllMealRecommendations();
  const shownEventIds = useRef(new Set<string>());

  const notRemoved = (
    r: MealRecommendationType | null | undefined,
  ): MealRecommendationType | null => (r && !removedIds.has(r.id) ? r : null);
  const historyItems = (history.data?.items ?? []).filter((r) => !removedIds.has(r.id));
  const shown = notRemoved(current) ?? notRemoved(ctx.data?.latest);
  // 이 추천에서 이어진 기록. current 는 고른 때의 사본이라 기록하고 돌아와도 그대로다(탭이 살아 있다) — 다시 받은 목록에서
  // 같은 추천을 찾아 읽고, 목록 밖의 옛 추천이면 사본을 쓴다. 기록을 지우면 서버가 연결을 풀어 다시 기록할 수 있다.
  const shownFresh = shown
    ? ([ctx.data?.latest, ...historyItems].find((r) => r?.id === shown.id) ?? shown)
    : null;
  const eatenEntryId = shownFresh?.feedback?.eatenEntryId ?? null;
  const today = toLocalDateKey(new Date());
  const warnings = [
    shown?.notice ?? null,
    (ctx.data?.preference.allergens.length ?? 0) > 0
      ? '알레르기 필터는 알려진 정보만 확인해요. 추천 결과와 무관하게 원재료·교차접촉을 다시 확인해 주세요.'
      : null,
  ].filter((w): w is string => !!w);
  // 최근 추천(최신순)의 맨 앞 = 가장 최근에 받은 추천.
  const newest = historyItems[0] ?? null;
  const viewingPast = browsing && shown !== null && newest !== null && shown.id !== newest.id;
  const configuredSlots = ctx.data?.preference.slots.length
    ? ctx.data.preference.slots
    : MEAL_SLOTS;
  const configuredMealTypes = ctx.data?.preference.mealTypes.length
    ? ctx.data.preference.mealTypes
    : MEAL_TYPES;
  const effectiveSlot = configuredSlots.includes(slot) ? slot : configuredSlots[0]!;
  const effectiveMealType =
    mealType === undefined ? (ctx.data?.preference.mealTypes[0] ?? null) : mealType;

  useEffect(() => {
    // 노출은 새로 받은(또는 화면 진입 때 보인) 추천만 — 목록에서 예전 추천을 다시 여는 건 새 노출이 아니다.
    if (!shown || viewingPast || shownEventIds.current.has(shown.id)) return;
    shownEventIds.current.add(shown.id);
    recommendationEvent.mutate(
      { id: shown.id, input: { kind: 'shown', platform: 'mobile' } },
      { onError: () => shownEventIds.current.delete(shown.id) },
    );
    // 이벤트 기록 자체가 shown 객체를 바꾸지는 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown?.id, viewingPast]);

  // 목록에서 고르면 위의 추천 카드가 바뀐다 — 바뀐 걸 보이게 카드로 스크롤한다(목록은 그대로 둔다).
  const openFromHistory = (rec: MealRecommendationType) => {
    setCurrent(rec);
    setBrowsing(rec.id !== newest?.id);
    scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current - 8), animated: true });
  };

  const backToLatest = () => {
    if (!newest) return;
    setCurrent(newest);
    setBrowsing(false);
  };

  // 지우면 반응(👍👎·선택)도 함께 지워져 되돌릴 수 없다 — 확인을 거친다. 보고 있던 추천을 지우면 카드는 남은 것 중
  // 가장 최근 추천으로 돌아간다(웹과 같다).
  const removed = (ids: readonly string[], includesShown: boolean) => {
    setRemovedIds((prev) => new Set([...prev, ...ids]));
    if (includesShown) {
      setCurrent(null);
      setBrowsing(false);
    }
  };
  const deleteFailed = (e: unknown) =>
    Alert.alert(
      '삭제하지 못했어요',
      e instanceof ApiError ? e.message : '잠시 뒤 다시 시도해 주세요.',
    );

  const confirmDeleteOne = (rec: MealRecommendationType) =>
    Alert.alert(
      '추천 삭제',
      '이 추천을 삭제할까요? 남긴 평가·선택도 함께 지워져 다음 추천에 반영되지 않아요. 이 추천으로 남긴 식단 기록은 그대로예요. 되돌릴 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () =>
            removeOne.mutate(rec.id, {
              onSuccess: () => removed([rec.id], rec.id === shown?.id),
              onError: deleteFailed,
            }),
        },
      ],
    );

  const confirmDeleteAll = () =>
    Alert.alert(
      '최근 추천 모두 삭제',
      '받은 추천을 모두 삭제할까요? 추천에 남긴 평가·선택도 함께 지워져 다음 추천에 반영되지 않아요. 식단 기록은 그대로예요. 되돌릴 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            const ids = [...historyItems.map((r) => r.id), ...(shown ? [shown.id] : [])];
            removeAll.mutate(undefined, {
              onSuccess: () => removed(ids, true),
              onError: deleteFailed,
            });
          },
        },
      ],
    );

  const request = (force: boolean) => {
    setError(null);
    create.mutate(
      {
        targetDate: toLocalDateKey(new Date()),
        targetSlot: effectiveSlot,
        mealType: effectiveMealType,
        note: note.trim() ? note.trim() : null,
        lat: airLocation.location?.lat ?? null,
        lng: airLocation.location?.lng ?? null,
        force,
      },
      {
        onSuccess: (rec) => {
          setCurrent(rec);
          setBrowsing(false);
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : '추천을 받지 못했어요.'),
      },
    );
  };

  // 추천을 기록으로 — draft 를 그 음식으로 시작하고 입력 화면으로 보낸다.
  const eatThis = (rec: MealRecommendationType, name: string) => {
    startMealDraftFromRecommendation(rec, name, effectiveMealType);
    router.push('/meal/new' as never);
  };

  const chooseCandidate = (rec: MealRecommendationType, name: string, rank: number) => {
    const item = rec.items[rank];
    recommendationEvent.mutate(
      {
        id: rec.id,
        input: {
          kind: 'candidate_picked',
          candidateName: name,
          candidateFoodId: item?.foodId ?? null,
          candidateRank: rank,
          platform: 'mobile',
        },
      },
      {
        onSuccess: () =>
          setCurrent({
            ...rec,
            feedback: {
              pickedName: name,
              rating: rec.feedback?.rating ?? null,
              eatenEntryId: rec.feedback?.eatenEntryId ?? null,
            },
          }),
      },
    );
  };

  // 추천 조합 평가 — 고른 것을 다시 누르면 푼다(웹과 같다). 평가 이벤트에는 '풀기'가 없어 그때만 피드백 값을 비운다.
  const rateSet = (rec: MealRecommendationType, rating: -1 | 1) => {
    if (rec.feedback?.rating === rating) {
      feedback.mutate({ id: rec.id, input: { rating: null } }, { onSuccess: setCurrent });
      return;
    }
    recommendationEvent.mutate(
      { id: rec.id, input: { kind: 'set_rated', rating, platform: 'mobile' } },
      {
        onSuccess: () =>
          setCurrent({
            ...rec,
            feedback: {
              pickedName: rec.feedback?.pickedName ?? null,
              rating,
              eatenEntryId: rec.feedback?.eatenEntryId ?? null,
            },
          }),
      },
    );
  };

  const rateCandidate = (
    rec: MealRecommendationType,
    name: string,
    rank: number,
    rating: -1 | 1,
  ) => {
    const item = rec.items[rank];
    recommendationEvent.mutate(
      {
        id: rec.id,
        input: {
          kind: 'candidate_rated',
          candidateName: name,
          candidateFoodId: item?.foodId ?? null,
          candidateRank: rank,
          rating,
          platform: 'mobile',
        },
      },
      {
        onSuccess: () =>
          setCurrent({
            ...rec,
            candidateRatings: [
              ...rec.candidateRatings.filter((candidate) => candidate.name !== name),
              { name, rating },
            ],
          }),
      },
    );
  };

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.content, { paddingBottom: contentBottom }]}
      keyboardShouldPersistTaps="handled"
    >
      <MealSection>
        <MealSectionTitle title="다음 끼니 추천" sub="기록을 보고 겹치지 않게 골라 드려요" />

        <FieldLabel>끼니</FieldLabel>
        <ChipRow>
          {configuredSlots.map((s) => (
            <Chip
              key={s}
              label={MEAL_SLOT_LABEL[s]}
              selected={effectiveSlot === s}
              onPress={() => setSlot(s)}
            />
          ))}
        </ChipRow>

        <FieldLabel>상황</FieldLabel>
        <ChipRow>
          {configuredMealTypes.map((t) => (
            <Chip
              key={t}
              label={MEAL_TYPE_LABEL[t]}
              selected={effectiveMealType === t}
              onPress={() => setMealType(effectiveMealType === t ? null : t)}
            />
          ))}
        </ChipRow>

        <Text style={styles.locationHint}>
          {airLocation.location
            ? `저장된 위치(${airLocation.location.label ?? '내 위치'})의 실시간 날씨를 반영해요.`
            : '날씨에서 내 위치를 저장하면 실시간 날씨도 반영해요.'}
        </Text>

        <FieldLabel>한 마디 (선택)</FieldLabel>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="예: 가볍게 / 국물 있는 걸로"
          placeholderTextColor={theme.colors.textMuted}
          style={styles.note}
          maxLength={120}
        />

        <View style={styles.actionRow}>
          <MealButton
            label="추천받기"
            onPress={() => request(false)}
            loading={create.isPending}
            style={styles.actionButton}
          />
          {/* 지난 추천을 보는 중엔 숨긴다 — 그 추천을 다시 만드는 게 아니라 위에서 고른 끼니로 새로 받기 때문. */}
          {shown && !viewingPast ? (
            <MealButton
              label="다시 추천"
              variant="secondary"
              icon="refresh"
              onPress={() => request(true)}
              disabled={create.isPending}
              style={styles.actionButton}
            />
          ) : null}
        </View>

        {error ? <Note tone="warn">{error}</Note> : null}
        {ctx.data && ctx.data.entryCount === 0 ? (
          <Note tone="muted">기록이 아직 없어요. 몇 끼만 남기면 추천이 훨씬 정확해져요.</Note>
        ) : null}
      </MealSection>

      {shown ? (
        <View onLayout={(e) => (cardY.current = e.nativeEvent.layout.y)}>
          <MealSection>
            {viewingPast ? (
              <View style={[styles.pastBanner, { backgroundColor: theme.colors.surfaceAlt }]}>
                <Text style={styles.pastBannerText} numberOfLines={1}>
                  <Text style={{ fontWeight: '700' }}>지난 추천</Text> ·{' '}
                  {recommendationWhenLabel(shown, today)}
                </Text>
                <Chip label="최신 추천으로" onPress={backToLatest} />
              </View>
            ) : null}
            <MealSectionTitle
              title={`${mealDateLabel(shown.targetDate, today)} ${MEAL_SLOT_LABEL[shown.targetSlot]} 추천`}
              sub={shown.summary || null}
            />
            {/* 끼니로 못 채운 부족 영양소의 곁들임(서버가 정한 것) — 예전 서버 응답(sides 없음)도 견딘다.
                '영양 보기'는 분석 탭의 영양소 점검으로 — 웹은 줄 끝 링크지만 앱은 누르기 쉽게 줄 전체를 누르게 한다. */}
            {(shown.sides ?? []).length > 0 ? (
              onOpenAnalysis ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${sidesText(shown.sides)}. 영양 보기`}
                  accessibilityHint="분석 탭의 영양소 점검을 엽니다"
                  onPress={onOpenAnalysis}
                  style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                >
                  <Note tone="muted" trailing={<Text style={styles.sidesLink}>영양 보기 ›</Text>}>
                    {sidesText(shown.sides)}
                  </Note>
                </Pressable>
              ) : (
                <Note tone="muted">{sidesText(shown.sides)}</Note>
              )
            ) : null}
            {/* 추천 하나는 기록 하나로만 이어진다(서버가 두 번째 연결을 거부) — 이어졌으면 기록으로 보낸다(웹과 같다). */}
            {eatenEntryId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="이 추천은 식단 기록으로 이어졌어요. 기록 보기"
                onPress={() => router.push(`/meal/${eatenEntryId}` as never)}
                style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
              >
                <Note tone="muted" trailing={<Text style={styles.sidesLink}>기록 보기 ›</Text>}>
                  이 추천은 식단 기록으로 이어졌어요.
                </Note>
              </Pressable>
            ) : null}
            {/* 서버 안내와 알레르기 주의를 한 띠에 — 주황 띠 두 개가 위아래로 겹쳐 있었다. */}
            {warnings.length > 0 ? (
              <Note tone="warn">
                {warnings.length === 1 ? warnings[0] : warnings.map((w) => `· ${w}`).join('\n')}
              </Note>
            ) : null}
            {shown.status === 'fallback' ? (
              <Note tone="muted">AI 없이 기록 점수만으로 골랐어요.</Note>
            ) : null}

            {shown.items.length === 0 ? (
              <StateBlock kind="empty" message="추천할 음식을 찾지 못했어요." />
            ) : (
              <View>
                {shown.items.map((item, rank) => (
                  <View key={item.name} style={[styles.candidate, rank > 0 ? styles.candidateDivider : null]}>
                    <View style={styles.itemHead}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      {item.dishType ? (
                        <Text style={styles.itemMeta}>{FOOD_DISH_TYPE_LABEL[item.dishType]}</Text>
                      ) : null}
                      <Text style={styles.itemMeta}>
                        {item.lastEatenDate ? `마지막 ${mealDateLabel(item.lastEatenDate, today)}` : '안 먹어봄'}
                      </Text>
                    </View>
                    <Text style={styles.itemReason}>{item.reason}</Text>
                    {item.ingredients.length > 0 ? (
                      <Text style={styles.itemIngredients}>
                        주재료 {item.ingredients.join(', ')}
                      </Text>
                    ) : null}
                    {item.allergenWarnings.length > 0 ? (
                      <Text style={[styles.itemIngredients, { color: theme.colors.danger }]}>
                        알레르기 가능 정보{' '}
                        {item.allergenWarnings
                          .map((value) => MEAL_ALLERGEN_LABEL[value])
                          .join(', ')}
                      </Text>
                    ) : item.allergenAssessment === 'unknown' &&
                      (ctx.data?.preference.allergens.length ?? 0) > 0 ? (
                      <Text style={[styles.itemIngredients, { color: theme.colors.danger }]}>
                        알레르기 원재료 정보 부족
                      </Text>
                    ) : null}
                    {item.nutritionBasis === 'donor_estimate' ? (
                      <Text style={styles.itemIngredients}>
                        영양은 {item.nutritionFrom ?? '유사 음식'} 기준 추정
                      </Text>
                    ) : item.nutritionBasis === 'missing' ? (
                      <Text style={styles.itemIngredients}>영양 근거 없음</Text>
                    ) : null}
                    {item.tags.length > 0 ? (
                      <ChipRow>
                        {item.tags.map((t) => (
                          <Chip key={t} label={t} />
                        ))}
                      </ChipRow>
                    ) : null}
                    <View style={styles.decisionActions}>
                      <MealButton
                        label={shown.feedback?.pickedName === item.name ? '선택했어요' : '이 메뉴 선택'}
                        variant={shown.feedback?.pickedName === item.name ? 'secondary' : 'primary'}
                        icon={shown.feedback?.pickedName === item.name ? 'check-circle' : 'check-circle-outline'}
                        selected={shown.feedback?.pickedName === item.name}
                        onPress={() => chooseCandidate(shown, item.name, rank)}
                        style={styles.actionButton}
                      />
                      {eatenEntryId ? null : (
                        <MealButton
                          label="먹은 메뉴 기록"
                          variant="secondary"
                          icon="notebook-plus-outline"
                          accessibilityLabel={`${item.name} 먹은 메뉴로 기록`}
                          onPress={() => eatThis(shown, item.name)}
                          style={styles.actionButton}
                        />
                      )}
                    </View>

                    <FoodRestaurantMatches
                      foodId={item.foodId}
                      foodName={item.name}
                      lat={airLocation.location?.lat ?? null}
                      lng={airLocation.location?.lng ?? null}
                      onOpened={() =>
                        recommendationEvent.mutate({
                          id: shown.id,
                          input: {
                            kind: 'restaurant_opened',
                            candidateName: item.name,
                            candidateFoodId: item.foodId,
                            candidateRank: rank,
                            platform: 'mobile',
                          },
                        })
                      }
                    />

                    <View style={styles.candidateFeedbackRow}>
                      <Text
                        style={[styles.candidateFeedbackLabel, { color: theme.colors.textMuted }]}
                      >
                        이 메뉴 추천
                      </Text>
                      <Chip
                        icon="thumb-up-outline"
                        accessibilityLabel={`${item.name} 추천 좋아요`}
                        selected={
                          shown.candidateRatings.find((candidate) => candidate.name === item.name)
                            ?.rating === 1
                        }
                        onPress={() => rateCandidate(shown, item.name, rank, 1)}
                      />
                      <Chip
                        icon="thumb-down-outline"
                        accessibilityLabel={`${item.name} 추천 별로예요`}
                        selected={
                          shown.candidateRatings.find((candidate) => candidate.name === item.name)
                            ?.rating === -1
                        }
                        onPress={() => rateCandidate(shown, item.name, rank, -1)}
                      />
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.feedbackRow}>
              <Text style={styles.feedbackLabel}>추천 조합 전체는 어땠나요?</Text>
              <Chip
                icon="thumb-up-outline"
                accessibilityLabel="추천 조합 좋아요"
                selected={shown.feedback?.rating === 1}
                onPress={() => rateSet(shown, 1)}
              />
              <Chip
                icon="thumb-down-outline"
                accessibilityLabel="추천 조합 별로예요"
                selected={shown.feedback?.rating === -1}
                onPress={() => rateSet(shown, -1)}
              />
            </View>
          </MealSection>
        </View>
      ) : ctx.isLoading ? (
        <StateBlock kind="loading" />
      ) : null}

      {/* 목록은 늘 최신순 그대로 — 보고 있는 추천을 목록에서 빼면 누를 때마다 줄이 빠지고 끼어들어 헷갈렸다
          (2026-10-04). 보고 있는 줄만 강조한다. 지우기가 생겨 한 개여도 보인다(마지막 추천도 지울 수 있게). */}
      {historyItems.length > 0 ? (
        <MealSection>
          <MealSectionTitle
            title="최근 추천"
            sub="눌러서 다시 열면 그 추천으로 기록을 이어갈 수 있어요"
            right={
              <Pressable
                accessibilityRole="button"
                onPress={confirmDeleteAll}
                disabled={removeAll.isPending}
                hitSlop={8}
              >
                <Text style={styles.deleteAllText}>모두 삭제</Text>
              </Pressable>
            }
          />
          <View style={styles.historyList}>
            {historyItems.map((item) => {
              const active = item.id === shown?.id;
              const when = recommendationWhenLabel(item, today);
              return (
                <View key={item.id} style={styles.historyLine}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => openFromHistory(item)}
                    style={[
                      styles.historyRow,
                      active ? { backgroundColor: theme.colors.surfaceAlt } : null,
                    ]}
                  >
                    <Text style={styles.historyText} numberOfLines={1}>
                      <Text style={{ color: theme.colors.textMuted }}>{when}</Text>
                      {' · '}
                      {recommendationHistoryFoods(item)}
                    </Text>
                    <Text
                      style={[
                        styles.itemMeta,
                        active ? { color: theme.colors.primary, fontWeight: '700' } : null,
                      ]}
                    >
                      {active ? '보는 중' : (recommendationProgressLabel(item) ?? '보기')}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${when} 추천 삭제`}
                    onPress={() => confirmDeleteOne(item)}
                    disabled={removeOne.isPending}
                    hitSlop={6}
                    style={styles.historyDelete}
                  >
                    <MaterialCommunityIcons
                      name="trash-can-outline"
                      size={16}
                      color={theme.colors.textMuted}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </MealSection>
      ) : null}
    </ScrollView>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    content: { padding: 16, gap: 12 },
    note: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.small,
      paddingHorizontal: 10,
      paddingVertical: 8,
      color: theme.colors.text,
      fontSize: mealFont.callout,
    },
    locationHint: { fontSize: mealFont.caption, color: theme.colors.textMuted, lineHeight: 16 },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    actionButton: { flex: 1 },
    // 후보는 테두리 상자 대신 구분선으로 나눈다(흰 섹션 안의 상자 안 상자를 걷었다).
    candidate: { gap: 8, paddingVertical: 14 },
    candidateDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    itemHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    itemName: { fontSize: mealFont.headline, fontWeight: '700', color: theme.colors.text },
    itemMeta: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    itemReason: { fontSize: mealFont.footnote, color: theme.colors.textMuted, lineHeight: 19 },
    itemIngredients: { marginTop: 4, fontSize: mealFont.caption, color: theme.colors.textMuted },
    decisionActions: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
    candidateFeedbackRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 2 },
    candidateFeedbackLabel: { flex: 1, fontSize: mealFont.caption, lineHeight: 17 },
    feedbackRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
    feedbackLabel: { fontSize: mealFont.caption, color: theme.colors.textMuted, flex: 1 },
    historyList: { gap: 4 },
    historyLine: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    historyRow: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 7,
      paddingHorizontal: 8,
      borderRadius: mealRadius.small,
    },
    historyText: { flex: 1, color: theme.colors.text, fontSize: mealFont.footnote },
    historyDelete: { padding: 6 },
    deleteAllText: { fontSize: mealFont.caption, color: theme.colors.textMuted, fontWeight: '600' },
    pastBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderRadius: mealRadius.small,
      paddingHorizontal: 10,
      paddingVertical: 6,
      marginBottom: 4,
    },
    pastBannerText: { flex: 1, fontSize: mealFont.caption, color: theme.colors.text },
    sidesLink: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.primary, fontWeight: '600' },
  });

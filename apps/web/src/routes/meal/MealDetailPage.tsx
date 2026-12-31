import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, Pencil, Trash2 } from 'lucide-react';
import type { MealEntrySourceType, MealEntryType } from '@repo/api-contract';
import {
  ApiError,
  isMealDraftLeftover,
  mealDraftInitForRepeat,
  mealDraftInitFromEntry,
  mealEntryQuery,
  mealItemNameKey,
  useDeleteMealEntry,
  useMealDraftStore,
  useMealEntry,
} from '@repo/shared';
import {
  MEAL_DAILY_VALUE_NOTE,
  mealDailyValuePercent,
  FOOD_CUISINE_LABEL,
  FOOD_DISH_TYPE_LABEL,
  FOOD_MAIN_INGREDIENT_LABEL,
  MEAL_PORTION_LABEL,
  MEAL_SLOT_LABEL,
  MEAL_TYPE_LABEL,
  formatMenuPrice,
  mealDateLabel,
  mealItemLabels,
  mealMacroGapNote,
  mealNoExtrasText,
  summarizeMealNutrition,
  toLocalDateKey,
} from '@repo/utils';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { MealPhotoImg } from './MealPhotoImg';
import { MealPhotoLightbox } from './MealPhotoLightbox';
import { MealSurface, type MealSurfaceNav } from './MealSurface';
import { RecipeStoryLink } from './MealStoryLink';
import { useMealDraftReady } from './useMealDraftReady';
import { useOpenMealEntry } from './mealEntryStart';
import { mealPanelStateOf, useMealFrame, useMealLeave, useMealOpen } from './mealPanel';
import { MEAL_PATH } from './mealPaths';

// 식단 상세(웹) — 한 끼의 음식·영양·사진을 보고 수정·같은 메뉴로 새 기록·삭제로 넘어간다.
// 수정은 앱 상세와 같은 shared 도우미로 draft 를 채운 뒤, 같은 메뉴로 새 기록은 채울 값을 새 기록의 입구(mealEntryStart)로
// 입력에 보낸다 — 쓰다 둔 새 기록이 있으면 둘 다 말없이 덮지 않는다(2026-12-26).
// 2026-11-08 리뉴얼: 데스크톱은 목록 옆 패널(비모달 — 옆 목록 눌러 바꾸기·↑↓ 이전·다음), 좁은 화면은 자체 상단바 + 아래
// 동작 줄. 이 끼니의 영양은 포장 식품 '영양정보' 표의 말투로 — % 는 식품 표시의 1일 영양성분 기준치 대비다.

const SOURCE_LABEL: Record<MealEntrySourceType, string> = {
  photo: '사진 기록',
  manual: '직접 기록',
  recommendation: '추천에서 기록',
};

const FALLBACK = { to: MEAL_PATH.records, label: '기록' };

const timeText = (iso: string): string => {
  const d = new Date(iso);
  return `${`${d.getHours()}`.padStart(2, '0')}:${`${d.getMinutes()}`.padStart(2, '0')}`;
};

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

export const MealDetailPage = () => {
  const { id = '' } = useParams();
  const location = useLocation();
  const frame = useMealFrame();
  const open = useMealOpen();
  const startEntry = useOpenMealEntry();
  const leave = useMealLeave(MEAL_PATH.records);
  // 목록·달력·홈이 이미 받은 기록이면 그것부터 그린다 — 열 때와 ↑↓ 로 넘길 때마다 '불러오는 중'을 거쳐 상세 조회를 기다렸다.
  // 그렇게 먼저 그린 동안(isPlaceholderData) 수정·같은 메뉴로 새 기록을 누르면 상세가 오기를 기다려 그 값으로 초안을 만든다(아래 withFresh).
  const entry = useMealEntry(id, { fromLists: true });
  const queryClient = useQueryClient();
  const remove = useDeleteMealEntry();
  const draftReady = useMealDraftReady();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // 패널의 이전·다음 — 연 목록의 순서(기록 상태에 실려 온다). 줄을 바꿔도 기록 한 칸이다(뒤로 = 닫기).
  const siblings = frame.type === 'panel' ? (mealPanelStateOf(location)?.mealSiblings ?? []) : [];
  const at = siblings.indexOf(id);
  const goTo = (target: string | undefined) =>
    target ? () => open(MEAL_PATH.entry(target), { siblings, swap: true }) : null;
  const nav: MealSurfaceNav | undefined =
    at >= 0 && siblings.length > 1
      ? { onPrev: goTo(siblings[at - 1]), onNext: goTo(siblings[at + 1]) }
      : undefined;

  if (entry.isLoading || entry.error || !entry.data) {
    const notFound = entry.error instanceof ApiError && entry.error.statusCode === 404;
    return (
      <MealSurface title="기록" fallback={FALLBACK} nav={nav} entryId={id}>
        {entry.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 불러오는 중…
          </div>
        ) : (
          <div className="space-y-3 py-10 text-center">
            <p className="text-sm text-destructive">
              {notFound ? '기록을 찾을 수 없어요.' : '기록을 불러오지 못했어요.'}
            </p>
            {notFound ? null : (
              <button type="button" className="meal-btn-line" onClick={() => void entry.refetch()}>
                재시도
              </button>
            )}
          </div>
        )}
      </MealSurface>
    );
  }

  const data = entry.data;
  const today = toLocalDateKey(new Date());
  const itemLabels = mealItemLabels(data.items);
  // 같이 먹은 것에 '없음'이라고 답한 것 — 고치려면 수정에서 다시 누른다.
  const noExtras = mealNoExtrasText(data.noExtras);
  const Heading = frame.type === 'panel' ? 'h3' : 'h2';

  // 초안은 상세에서 받은 값으로 만든다 — 목록에서 가져와 먼저 그린 값은 낡았을 수 있다(다른 기기에서 고친 뒤 등). 받는 중이면 그
  // 요청을 같이 기다린다(같은 조회 설정이라 한 번만 받는다). 못 받으면 아무것도 하지 않는다 — 화면이 오류를 띄운다.
  const withFresh = (run: (fresh: MealEntryType) => void) => {
    if (!entry.isPlaceholderData) {
      run(data);
      return;
    }
    void queryClient.fetchQuery(mealEntryQuery(data.id)).then(run, () => undefined);
  };

  // 쓰다 둔 새 기록이 있으면 말없이 덮지 않는다 — 수정 화면이 지우고 고칠지 묻는다(draft 는 한 번에 하나다).
  const startEdit = () =>
    withFresh((fresh) => {
      if (!isMealDraftLeftover(useMealDraftStore.getState())) {
        useMealDraftStore.getState().start(mealDraftInitFromEntry(fresh));
      }
      open(MEAL_PATH.edit(fresh.id));
    });

  // 같은 메뉴로 새 기록 — 원래 끼니를 따라(오후에 적은 점심이 시계 구간으로 '간식'이 되지 않게) 입력 화면이 그 끼니의 평소 시각으로
  // 연다. 쓰다 둔 기록이 있으면 덮지 않고 입력 화면이 알린다(새로 쓰기).
  const repeatEntry = () =>
    withFresh((fresh) => startEntry({ init: mealDraftInitForRepeat(fresh, new Date()), slot: fresh.slot }));

  const confirmDelete = () => {
    setRemoveError(null);
    remove.mutate(data.id, {
      onSuccess: () => {
        // 이 기록을 고치다 남긴 draft 가 있으면 함께 버린다 — 지워진 기록을 되살리는 저장을 막는다.
        const draft = useMealDraftStore.getState();
        if (draft.entryId === data.id) draft.clear();
        setConfirmOpen(false);
        leave();
      },
      onError: (e) => {
        setConfirmOpen(false);
        setRemoveError(
          e instanceof ApiError ? e.message : '삭제하지 못했어요. 다시 시도해 주세요.',
        );
      },
    });
  };

  const meta = [
    `${data.eatenDate} ${timeText(data.eatenAt)}`,
    data.mealType ? MEAL_TYPE_LABEL[data.mealType] : null,
    SOURCE_LABEL[data.source],
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <MealSurface
      title={`${mealDateLabel(data.eatenDate, today)} ${MEAL_SLOT_LABEL[data.slot]}`}
      meta={meta}
      fallback={FALLBACK}
      nav={nav}
      entryId={data.id}
      overlay={
        <ConfirmDialog
          open={confirmOpen}
          title="기록 삭제"
          description={
            data.photos.length > 0
              ? '이 기록과 사진을 삭제할까요? 되돌릴 수 없어요.'
              : '이 기록을 삭제할까요? 되돌릴 수 없어요.'
          }
          confirmLabel="삭제"
          variant="destructive"
          pending={remove.isPending}
          onConfirm={confirmDelete}
          onClose={() => setConfirmOpen(false)}
        />
      }
      footer={
        <>
          {removeError ? (
            <p role="alert" className="meal-foot-error">
              {removeError}
            </p>
          ) : null}
          {/* 수정이 기본 동작 — "다시 기록"을 수정으로 읽고 눌러 새 기록이 생긴 일이 있어(2026-10-02) 새로 만드는
              버튼은 이름에 '새 기록'을 넣고 보조 버튼으로 둔다. */}
          <button type="button" className="meal-btn" onClick={startEdit} disabled={!draftReady}>
            <Pencil className="size-4" aria-hidden />
            수정
          </button>
          <button
            type="button"
            className="meal-btn-line"
            onClick={repeatEntry}
            disabled={!draftReady}
          >
            <Copy className="size-4" aria-hidden />
            같은 메뉴로 새 기록
          </button>
          <button
            type="button"
            className="meal-btn-quiet meal-over ml-auto"
            onClick={() => setConfirmOpen(true)}
          >
            <Trash2 className="size-4" aria-hidden />
            삭제
          </button>
        </>
      }
    >
      <div className="meal-detail">
        <div className="meal-detail-main">
          {data.photos.length > 0 ? (
            <PhotoGrid tokens={data.photos.map((photo) => photo.token)} />
          ) : data.photoPurgedAt ? (
            <p className="text-xs text-muted-foreground">
              보존 설정에 따라 사진은 {data.photoPurgedAt.slice(0, 10)}에 정리됐어요.
            </p>
          ) : null}
          <section className="meal-sec" aria-labelledby="meal-detail-foods">
            <div className="meal-sec-head">
              <Heading id="meal-detail-foods" className="meal-sec-title">
                먹은 음식
              </Heading>
              <span className="text-sm font-semibold text-muted-foreground">
                {data.items.length}개
              </span>
            </div>
            <ul>
              {data.items.map((item, i) => (
                <FoodRow key={item.id} item={item} label={itemLabels[i] ?? item.name} />
              ))}
            </ul>
            {noExtras ? <p className="mt-2 text-xs text-muted-foreground">{noExtras}</p> : null}
          </section>
        </div>

        <div className="meal-detail-side">
          <EntryLabel items={data.items} />
          {data.placeName ? (
            <section className="meal-sec">
              <Heading className="meal-sec-title mb-2">기록한 식당</Heading>
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate font-bold">{data.placeName}</p>
                {data.placeId ? (
                  <Link to={`/restaurants-v2/${data.placeId}`} className="meal-btn-line shrink-0">
                    상세 보기
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}
          {data.memo ? (
            <section className="meal-sec">
              <Heading className="meal-sec-title mb-2">메모</Heading>
              <p className="whitespace-pre-wrap">{data.memo}</p>
            </section>
          ) : null}
          <div className="space-y-1 text-xs text-muted-foreground">
            {data.recognition?.model ? <p>사진 인식: {data.recognition.model}</p> : null}
            <p>
              같은 메뉴로 새 기록은 음식·양·장소만 오늘 같은 끼니의 새 기록으로 복사해요(사진·메모 제외).
              이 기록은 그대로 남아요.
            </p>
          </div>
        </div>
      </div>
    </MealSurface>
  );
};

type MealItem = MealEntryType['items'][number];

// label 은 화면에서 부르는 이름 — 식당 메뉴에서 넣었으면 그 집 메뉴명이고, 그때 기록 이름(통계가 묶는 표준명)과 가격을
// 아랫줄 앞에 둔다. 세트를 풀어 넣은 줄은 구성요소 이름으로 부르고 어느 메뉴였는지를 아랫줄에 둔다.
const FoodRow = ({ item, label }: { item: MealItem; label: string }) => {
  const sub = [
    item.menuName && label !== item.name && mealItemNameKey(label) !== mealItemNameKey(item.name)
      ? item.name
      : null,
    item.menuName && label === item.name && item.menuName !== item.name ? item.menuName : null,
    // 새 칸이 없는 응답(웹이 API 보다 먼저 배포된 사이)에서도 터지지 않게 느슨하게 본다.
    item.menuPrice != null ? formatMenuPrice(item.menuPrice) : null,
    item.dishType ? FOOD_DISH_TYPE_LABEL[item.dishType] : null,
    item.mainIngredient ? FOOD_MAIN_INGREDIENT_LABEL[item.mainIngredient] : null,
    item.cuisine ? FOOD_CUISINE_LABEL[item.cuisine] : null,
    item.portion ? MEAL_PORTION_LABEL[item.portion] : null,
    item.servings !== null ? `${item.servings}인분(직접 입력)` : null,
  ].filter(Boolean);
  return (
    <li className="meal-food-row">
      <div className="min-w-0">
        <p className="meal-food-name">
          {item.isMain ? null : <span className="meal-food-tag">곁들임</span>}
          {label}
        </p>
        {sub.length > 0 ? <p className="meal-food-sub">{sub.join(' · ')}</p> : null}
        {/* 건강식단 레시피에서 실제로 뺀 재료·바꾼 재료 */}
        {item.recipe ? <p className="meal-food-recipe">{item.recipe.summary}</p> : null}
        {item.nutritionBasis === 'donor_estimate' || item.nutritionBasis === 'typical_portion' ? (
          <p className="meal-food-note">{item.nutritionFrom ?? '유사 음식'} 기준 추정</p>
        ) : item.nutritionBasis === 'missing' ? (
          <p className="meal-food-note">공개된 영양 근거 없음</p>
        ) : item.nutritionFrom ? (
          <p className="meal-food-note">{item.nutritionFrom}</p>
        ) : null}
        <RecipeStoryLink foodId={item.foodId} />
      </div>
      <span className="meal-food-kcal">{item.kcal !== null ? `${fmt(item.kcal)}kcal` : '—'}</span>
    </li>
  );
};

// 이 끼니의 영양정보 — 값이 있는 항목만 더한 합계다(카탈로그 커버리지가 100% 가 아니다). 몇 개가 반영됐는지 같이 보여 준다.
const EntryLabel = ({ items }: { items: MealItem[] }) => {
  const sum = summarizeMealNutrition(items);
  if (sum.kcal === null) {
    return (
      <section className="meal-label" aria-label="영양정보">
        <div className="meal-label-head">
          <p className="meal-label-title">영양정보</p>
        </div>
        <p className="p-4 text-sm text-muted-foreground">
          공개된 영양 정보가 있는 음식이 없어 합계를 내지 못했어요.
        </p>
      </section>
    );
  }
  // 열량만 아는 음식(이름 추정)이 섞이면 단백질·나트륨은 null — 칸은 '—' 로 두고 이유를 아래에 밝힌다.
  const rows = [
    { key: 'protein', label: '단백질', amount: sum.proteinG, unit: 'g', dv: 'proteinG' },
    { key: 'sodium', label: '나트륨', amount: sum.sodiumMg, unit: 'mg', dv: 'sodiumMg' },
  ] as const;
  const gapNote = mealMacroGapNote(sum);
  return (
    <section className="meal-label" aria-label="영양정보">
      <div className="meal-label-head">
        <p className="meal-label-title">영양정보</p>
        <p className="meal-label-total">
          이 끼니 합계
          <br />
          <b>약 {sum.kcal.toLocaleString('ko-KR')}kcal</b>
        </p>
      </div>
      <div className="meal-label-colhead">
        <span>
          음식 {sum.total}개 중 {sum.counted}개
        </span>
        <span>1일 영양성분 기준치에 대한 비율</span>
      </div>
      {rows.map((row) => (
        <div key={row.key} className="meal-label-row">
          <span>
            <span className="meal-label-name">{row.label}</span>
            <span className="meal-label-amt">
              {row.amount !== null ? `${row.amount.toLocaleString('ko-KR')}${row.unit}` : '—'}
            </span>
          </span>
          <span className="meal-label-pct">
            {row.amount !== null ? `${mealDailyValuePercent(row.dv, row.amount)}%` : '—'}
          </span>
        </div>
      ))}
      <div className="meal-label-fine space-y-1 pt-2">
        {sum.counted < sum.total ? (
          <p>
            {sum.total}개 중 {sum.counted}개만 반영 — 나머지는 공개된 영양 정보가 없어요.
          </p>
        ) : null}
        {gapNote ? <p>{gapNote}</p> : null}
        <p>{MEAL_DAILY_VALUE_NOTE}</p>
      </div>
    </section>
  );
};

// 사진 칸 — 썸네일을 먼저 그리고 원본으로 바꾼다(칸이 580px 안팎이라 320px 썸네일은 흐리다). 누르면 그 장부터 크게 보고
// 좌우로 넘긴다.
const PhotoGrid = ({ tokens }: { tokens: string[] }) => {
  const [viewing, setViewing] = useState<number | null>(null);
  return (
    <div className="meal-photos" data-count={Math.min(tokens.length, 5)}>
      {tokens.map((token, i) => (
        <button
          key={token}
          type="button"
          onClick={() => setViewing(i)}
          aria-label={`사진 ${i + 1} 크게 보기`}
          className="block cursor-zoom-in"
        >
          <MealPhotoImg token={token} variant="full" className="aspect-square w-full" />
        </button>
      ))}
      {viewing !== null ? (
        <MealPhotoLightbox
          tokens={tokens}
          index={viewing}
          onChangeIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </div>
  );
};

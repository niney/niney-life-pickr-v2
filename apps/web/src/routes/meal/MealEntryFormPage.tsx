import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { Loader2, Plus } from 'lucide-react';
import { MEAL_MAX_ITEMS_PER_ENTRY, type MealSlotType } from '@repo/api-contract';
import {
  ApiError,
  draftItemToInput,
  emptyMealItem,
  getMealDraftIdentity,
  isMealDraftChanged,
  isMealDraftIdentityCurrent,
  isMealDraftLeftover,
  mealDraftInitFromEntry,
  mealDraftNeedsFresh,
  mealDraftNoExtras,
  mealDraftOpening,
  mealEatenAtFor,
  mealItemNameKey,
  mealLeftoverText,
  mealUsualTimes,
  runMealDraftSaveSingleFlight,
  startMealEntryDraft,
  useCreateMealEntry,
  useCurrentUser,
  useFrequentMealItems,
  useMealDraftStore,
  useMealEntries,
  useMealEntry,
  useMealSkips,
  useMealTimePresets,
  useUpdateMealEntry,
  type MealDraftDefaults,
  type MealDraftItem,
  type MealEntryHandoff,
} from '@repo/shared';
import {
  MEAL_NEARBY_AUTO_WINDOW_MS,
  MEAL_SLOTS,
  MEAL_SLOT_LABEL,
  MEAL_TYPES,
  MEAL_TYPE_LABEL,
  guessMealSlot,
  mealDateLabel,
  parseLocalDateKey,
  parseTimeOfDay,
  toLocalDateKey,
} from '@repo/utils';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { useMediaQuery } from '~/lib/useMediaQuery';
import { cn } from '~/lib/utils';
import { MealExtras } from './MealExtras';
import { MealFoodSheet, type MealFoodSheetMode } from './MealFoodSheet';
import { MealItemInputRow } from './MealItemInputRow';
import { MealPhotoSection } from './MealPhotoSection';
import { MealPlaceMenus } from './MealPlaceMenus';
import { MealPlaceSection } from './MealPlaceSection';
import { MealRecentMeals } from './MealRecentMeals';
import { MealSurface } from './MealSurface';
import { useMealDraftReady } from './useMealDraftReady';
import { useMealNearbyPlaces } from './useMealNearbyPlaces';
import { useMealPhotoIntake } from './useMealPhotoIntake';
import { useMealFrame, useMealLeave, useMealOpen } from './mealPanel';
import { receiveMealPhotos } from './mealPhotoHandoff';
import { mealEntryHandoffOf, mealEntryState } from './mealEntryStart';
import { MEAL_PATH } from './mealPaths';

// 식단 입력(웹) — 새 기록 / 기존 기록 수정. 사진을 넣으면 음식을 인식해 채우고(useMealPhotoIntake), 손으로
// 적어도 된다. 사진·인식 규칙은 앱과 같다.
//
// 앱과 같은 mealDraftStore 를 쓴다(웹은 sessionStorage, 탭 수명). 그래서 새로고침해도 쓰던 기록이 남는다. 상세의 "수정"은
// draft 를 채운 뒤 넘어오고, 새 기록의 입구(홈 끼니 칸·추천의 먹은 메뉴·같은 메뉴로 새 기록 등)는 남은 draft 를 판정해 화면
// 기록에 실어 넘긴다(mealEntryStart) — 이 화면이 그대로 새로 열거나, 쓰다 둔 것을 열고 알린다. 새로고침 직후에는 draft 복원이
// 끝날 때까지(useMealDraftReady) 화면을 열지 않는다.
//
// 2026-11-08 리뉴얼: 데스크톱은 모달 패널(약 880px — 왼쪽 사진·음식, 오른쪽 언제·어떻게, 아래 저장 줄), 좁은 화면은
// 자체 상단바 + 아래 고정 저장 줄. 닫기(✕·Esc·바깥·←·저장 옆 '닫기')는 새 기록이면 쓰던 것을 남겨 두고(다음에 이어 쓴다), 수정이면
// 고친 내용이 있을 때 버릴지 묻는다(다시 '수정'을 누르면 서버 기록으로 새로 채워 고친 것이 사라진다). 저장 옆 단추는 2026-12-26 전에
// '취소'라 묻지 않고 초안을 지웠다 — 같은 닫기가 된 뒤 이름도 '닫기'로(쓰던 것이 지워질 것처럼 읽히지 않게).
//
// 넓은 화면(768px~)은 음식 찾기 시트를 열지 않아 시트에만 있던 것을 입력 화면에 둔다(2026-12-26) — 최근 끼니 통째로(MealRecentMeals),
// 이름 자동완성의 내 기록(지난번 양까지)·후보 열량(MealItemInputRow), 빠른 추가 칩의 열량. 조회·넣는 규칙은 시트와 같은 @repo/shared.

// 'HH:MM' — eatenAt(ISO)은 UTC 지만 입력·표시는 로컬.
const timeValue = (iso: string): string => {
  const d = new Date(iso);
  return `${`${d.getHours()}`.padStart(2, '0')}:${`${d.getMinutes()}`.padStart(2, '0')}`;
};

const NEW_FALLBACK = { to: MEAL_PATH.home, label: '식단 홈' };

const fmtKcal = (n: number): string => Math.round(n).toLocaleString('ko-KR');

// 화면이 정해 둔 시각(새로 열 때·끼니를 바꿀 때·평소 시각 칩) — draft 의 시:분이 아직 이것이면 사람이 손대지 않은 것이라, 끼니를
// 바꿀 때 그 끼니의 평소 시각으로 함께 옮긴다. 시각 칸·'지금'·사진의 촬영 시각은 사람이 정한 것이라 옮기지 않는다. 수정은 저장된
// 시각이라 적지 않는다. 화면 밖(모듈)에 둬 화면 폭이 바뀌어 다시 그려도 남는다. draft 는 한 번에 하나라 하나만 기억한다.
let autoTime: { sessionId: string; minutes: number } | null = null;
const minutesOf = (iso: string): number => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};
const rememberAutoTime = (): void => {
  const d = useMealDraftStore.getState();
  autoTime = { sessionId: d.draftSessionId, minutes: minutesOf(d.eatenAt) };
};
const isAutoTime = (d: { draftSessionId: string; eatenAt: string }): boolean =>
  autoTime !== null && autoTime.sessionId === d.draftSessionId && autoTime.minutes === minutesOf(d.eatenAt);

// 새로 열 때 기본 끼니·시각의 재료(오늘 적은 끼니·평소 시각)를 기다리는 가장 긴 시간 — 서버가 늦으면 그때까지 받은 것으로(하나도
// 없으면 시계 구간으로) 연다. 홈에서 들어오면 이미 받아 둔 조회라 기다리지 않는다.
const DEFAULTS_WAIT_MS = 1500;

const settled = (query: { status: string }): boolean => query.status !== 'pending';

export const MealNewPage = () => (
  <MealDraftGate fallback={NEW_FALLBACK}>
    <NewMealDraft />
  </MealDraftGate>
);

export const MealEditPage = () => {
  const { id = '' } = useParams();
  return (
    <MealDraftGate fallback={{ to: MEAL_PATH.entry(id), label: '기록으로' }}>
      <EditMealDraft id={id} />
    </MealDraftGate>
  );
};

type Fallback = { to: string; label: string };

const MealDraftGate = ({ fallback, children }: { fallback: Fallback; children: ReactNode }) => {
  const me = useCurrentUser();
  const ready = useMealDraftReady();
  if (ready) return <>{children}</>;
  return (
    <MealSurface title="식단 기록" fallback={fallback}>
      {me.isError ? (
        <ErrorBox message="로그인 정보를 확인하지 못했어요." onRetry={() => void me.refetch()} />
      ) : (
        <Loading />
      )}
    </MealSurface>
  );
};

const NewMealDraft = () => {
  const location = useLocation();
  const today = toLocalDateKey(new Date());
  // 기본 끼니·시각의 재료 — 오늘 적은 끼니·'안 먹음'과 끼니별 평소 시각. 홈과 같은 조회라 홈에서 들어오면 다시 받지 않는다.
  const todayEntries = useMealEntries({ from: today, to: today, limit: 30 });
  const todaySkips = useMealSkips(today, today);
  const presets = useMealTimePresets();
  const sessionId = useMealDraftStore((s) => s.draftSessionId);
  const notInProgress = useMealDraftStore((s) => s.entryId !== null || s.eatenDate === '');
  // 열 때 한 번 — 입구가 넘긴 판정(값을 바꾸기 전에 내렸다, mealEntryStart). 주소로 바로 열거나 '+'로 열었으면 지금 draft 로 같은
  // 규칙을 쓴다. 새로 열지(fresh), 아니면 쓰다 둔 것을 열며 무엇이라고 알릴지(notice)를 정해 둔다.
  const [opened] = useState(() => {
    const d = useMealDraftStore.getState();
    const now = Date.now();
    const handed = mealEntryHandoffOf(location.state);
    const handoff: MealEntryHandoff = handed ?? {
      ask: {},
      opening: mealDraftOpening(d, now),
      sessionId: d.draftSessionId,
    };
    // 입구가 '새로'로 판정한 그 draft 가 그대로면 새로 연다 — 새로 연 뒤(세대가 바뀐 뒤) 다시 그려도 또 열지 않는다.
    const fresh = handed
      ? d.entryId !== null ||
        d.eatenDate === '' ||
        (handed.opening === 'fresh' && handed.sessionId === d.draftSessionId)
      : mealDraftNeedsFresh(d, now);
    return {
      handoff,
      fresh,
      // 새로 열기 전의 draft 세대 — 새로 열면 바뀐다(그때까지 '불러오는 중').
      startSession: d.draftSessionId,
      notice: fresh ? null : mealLeftoverText(d, handoff.opening, handoff.ask, toLocalDateKey(new Date(now))),
    };
  });
  const waiting = opened.fresh && sessionId === opened.startSession;

  const defaults = (): MealDraftDefaults => ({
    now: new Date(),
    filled: todayEntries.data
      ? [
          ...todayEntries.data.items.map((entry) => entry.slot),
          ...(todaySkips.data?.skips ?? []).filter((skip) => skip.date === today).map((skip) => skip.slot),
        ]
      : undefined,
    usual: mealUsualTimes(presets.data),
  });
  const ready = settled(todayEntries) && settled(todaySkips) && settled(presets);
  // 기다리다 시간이 다 되면 그때까지 받은 것으로 연다 — 타이머가 최신 재료를 읽게 한다.
  const latestDefaults = useRef(defaults);
  useEffect(() => {
    latestDefaults.current = defaults;
  });
  const started = useRef(false);

  // 새로 열기 — draft 가 외부 저장소라 effect 다. 재료가 오면 바로, 늦으면 DEFAULTS_WAIT_MS 뒤에.
  useEffect(() => {
    if (!waiting || started.current) return undefined;
    const begin = () => {
      if (started.current) return;
      started.current = true;
      startMealEntryDraft(opened.handoff.ask, latestDefaults.current());
      rememberAutoTime();
    };
    if (ready) {
      begin();
      return undefined;
    }
    const timer = window.setTimeout(begin, DEFAULTS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, ready, opened]);

  if (waiting || notInProgress) {
    return (
      <MealSurface title="식단 기록" fallback={NEW_FALLBACK}>
        <Loading />
      </MealSurface>
    );
  }
  // 알림은 판정한 그 draft 를 보는 동안만 — '새로 쓰기'로 갈아 끼우면 세대가 바뀌어 사라진다.
  const showNotice = opened.notice !== null && opened.handoff.sessionId === sessionId;
  return (
    <MealEntryForm
      // 새로 쓰면 처음부터 그린다 — 앞 기록의 사진 위치·안내가 남지 않게.
      key={sessionId}
      entryId={null}
      notice={
        showNotice ? (
          <p className="meal-note">
            {opened.notice}
            <button
              type="button"
              className="meal-note-action"
              onClick={() => {
                // 쓰다 둔 것을 비우고 입구가 들고 온 것(끼니·날짜·음식·식당·고른 메뉴)으로 새로 연다.
                startMealEntryDraft(opened.handoff.ask, defaults());
                rememberAutoTime();
              }}
            >
              새로 쓰기
            </button>
          </p>
        ) : null
      }
    />
  );
};

const EditMealDraft = ({ id }: { id: string }) => {
  const entry = useMealEntry(id);
  const draftEntryId = useMealDraftStore((s) => s.entryId);
  const open = useMealOpen();
  const initialized = useRef(false);
  // 쓰다 둔 새 기록이 있으면 말없이 덮지 않는다(draft 는 한 번에 하나다) — 지우고 고칠지, 쓰던 것을 열지 고르게 한다. 열 때 한 번
  // 본다(상세의 '수정'·영양 탭의 '먹은 것 넣기'·주소로 연 수정이 모두 여기로 온다).
  const [leftover] = useState(() => {
    const d = useMealDraftStore.getState();
    if (d.entryId === id || !isMealDraftLeftover(d)) return null;
    const foods = d.items.map((item) => item.name.trim()).filter(Boolean);
    return {
      sessionId: d.draftSessionId,
      what: [
        `${mealDateLabel(d.eatenDate, toLocalDateKey(new Date()))} ${MEAL_SLOT_LABEL[d.slot]} 기록`,
        foods.length > 0 ? `(${foods.slice(0, 2).join(', ')}${foods.length > 2 ? ` 외 ${foods.length - 2}` : ''})` : '',
      ].join(''),
    };
  });

  // 상세의 "수정"은 draft 를 채운 뒤 들어온다. 주소로 바로 열었을 때만 서버 기록으로 채우고,
  // 같은 기록을 고치던 draft 가 탭에 남아 있으면(새로고침) 그대로 이어 쓴다.
  useEffect(() => {
    if (!entry.data || initialized.current || leftover) return;
    initialized.current = true;
    if (useMealDraftStore.getState().entryId !== entry.data.id) {
      useMealDraftStore.getState().start(mealDraftInitFromEntry(entry.data));
    }
  }, [entry.data, leftover]);

  if (draftEntryId === id) return <MealEntryForm entryId={id} />;
  const loaded = entry.data;
  return (
    <MealSurface
      title="식단 수정"
      fallback={{ to: MEAL_PATH.entry(id), label: '기록으로' }}
      entryId={id}
    >
      {entry.error ? (
        <ErrorBox
          message={
            entry.error instanceof ApiError && entry.error.statusCode === 404
              ? '기록을 찾을 수 없어요.'
              : '기록을 불러오지 못했어요.'
          }
          onRetry={() => void entry.refetch()}
        />
      ) : leftover && loaded ? (
        <section className="meal-note meal-note-block my-4" data-tone="warn" aria-label="쓰다 둔 기록">
          <p className="font-bold">쓰다 둔 {leftover.what}이 있어요.</p>
          <p className="text-sm text-muted-foreground">이 기록을 고치면 쓰다 둔 기록은 지워져요.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="meal-btn-line"
              // 쓰던 기록으로 이 자리를 바꾼다(뒤로 = 들어온 곳). 그대로 여는 것이니 이어 쓰기 알림은 붙이지 않는다.
              onClick={() =>
                open(MEAL_PATH.new, {
                  replace: true,
                  state: { ...mealEntryState({ ask: {}, opening: 'handed', sessionId: leftover.sessionId }) },
                })
              }
            >
              쓰던 기록 열기
            </button>
            <button
              type="button"
              className="meal-btn"
              onClick={() => useMealDraftStore.getState().start(mealDraftInitFromEntry(loaded))}
            >
              지우고 고치기
            </button>
          </div>
        </section>
      ) : (
        <Loading />
      )}
    </MealSurface>
  );
};

const MealEntryForm = ({ entryId, notice }: { entryId: string | null; notice?: ReactNode }) => {
  const frame = useMealFrame();
  const open = useMealOpen();
  // 초안은 이 화면이 그리는 칸만 골라 구독한다 — 통째로 구독하면 메모·음식 이름 한 글자마다 폼 전체(음식 줄·식당 메뉴 수십
  // 개)가 다시 그려졌다. 날짜·끼니·방식·메모는 아래 칸 컴포넌트가 각자 구독하고, 바꾸는 함수는 getState() 로 부른다.
  const items = useMealDraftStore((s) => s.items);
  const slot = useMealDraftStore((s) => s.slot);
  const originRecommendationId = useMealDraftStore((s) => s.originRecommendationId);
  const hasPhotos = useMealDraftStore((s) => s.photos.length > 0);
  const original = useMealEntry(entryId);
  const create = useCreateMealEntry();
  const update = useUpdateMealEntry();
  const photoIntake = useMealPhotoIntake();
  // 근처 식당 후보 — 사진 찍은 곳이 먼저, 없으면 지금 위치. 지금 먹은 새 기록(식당 없음)만 열자마자 찾아본다 —
  // 지난 끼니를 적거나 고치는 중이면 지금 위치는 먹은 곳이 아니다.
  const [nearbyOnOpen] = useState(
    () =>
      entryId === null &&
      useMealDraftStore.getState().placeName === null &&
      Math.abs(Date.now() - new Date(useMealDraftStore.getState().eatenAt).getTime()) <= MEAL_NEARBY_AUTO_WINDOW_MS,
  );
  const nearby = useMealNearbyPlaces({ photoLocation: photoIntake.photoLocation, auto: nearbyOnOpen });
  const [error, setError] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  // "음식 추가"로 막 만든 줄에만 포커스를 준다(처음 열 때는 자동 포커스하지 않는다).
  const [focusItemId, setFocusItemId] = useState<string | null>(null);
  // 휴대폰은 음식을 '음식 찾기' 시트에서 넣는다(입력칸 아래 자동완성은 키보드에 가린다).
  const compact = useMediaQuery('(max-width: 47.99rem)', false);
  const [sheet, setSheet] = useState<MealFoodSheetMode | null>(null);

  // 식단 어디서든 끌어다 놓거나 붙여넣은 사진(MealPhotoDrop)을 이 기록에 넣는다 — 맡아 둔 사진이 있으면 열자마자.
  // 받는 창구는 문서 밖(모듈) 상태라 effect, 최신 넣기 함수는 ref 로 읽어 다시 달지 않는다.
  const addPhotosRef = useRef(photoIntake.addFiles);
  useEffect(() => {
    addPhotosRef.current = photoIntake.addFiles;
  });
  useEffect(() => receiveMealPhotos((files) => void addPhotosRef.current(files)), []);

  const saving = create.isPending || update.isPending;
  // 사진을 올리거나 인식하는 동안은 저장을 막는다(앱과 같이) — 끝나야 사진·인식 결과가 함께 저장된다.
  const canSave = items.some((item) => item.name.trim().length > 0) && !saving && !photoIntake.busy;
  const fallbackPath = entryId ? MEAL_PATH.entry(entryId) : MEAL_PATH.home;
  const fallback = { to: fallbackPath, label: entryId ? '기록으로' : '식단 홈' };
  // 들어온 화면(목록·추천·상세)으로 돌아간다. 주소로 바로 열었으면 돌아갈 곳이 없어 기본 경로로.
  const leave = useMealLeave(fallbackPath);
  const Heading = frame.type === 'panel' ? 'h3' : 'h2';

  // 닫기(✕·Esc·바깥·←·저장 옆 닫기) — 고치던 기록에 저장 안 한 내용이 있으면 묻는다. 사진을 올리거나 인식하는 중도 고치는 중이다(닫은 뒤에
  // 끝나면 저장 안 한 사진이 그 draft 에 붙는다 — 버리면 방금 올린 사진을 지운다). 새 기록은 남겨 두고 닫는다(올리던 사진도 그 기록에).
  const requestClose = () => {
    if (
      entryId &&
      (photoIntake.busy ||
        (original.data && isMealDraftChanged(useMealDraftStore.getState(), original.data)))
    ) {
      setDiscardOpen(true);
      return;
    }
    leave();
  };

  const addItem = () => {
    useMealDraftStore.getState().addItem(emptyMealItem());
    setFocusItemId(useMealDraftStore.getState().items.at(-1)?.clientId ?? null);
  };

  const save = () => {
    const identity = getMealDraftIdentity();
    void runMealDraftSaveSingleFlight(identity, async () => {
      setError(null);
      const current = useMealDraftStore.getState();
      const items = current.items.filter((item) => item.name.trim().length > 0);
      if (items.length === 0) {
        setError('음식을 하나 이상 적어 주세요.');
        return;
      }
      const payload = {
        eatenAt: new Date(current.eatenAt).toISOString(),
        eatenDate: current.eatenDate || toLocalDateKey(new Date(current.eatenAt)),
        slot: current.slot,
        mealType: current.mealType,
        placeId: current.placeId,
        placeName: current.placeName,
        memo: current.memo.trim() ? current.memo.trim() : null,
        items: items.map(draftItemToInput),
        noExtras: mealDraftNoExtras(current),
        // 수정도 사진 전체를 보낸다 — 서버는 받은 목록으로 갈아끼우고 빠진 사진을 지운다(draft 가 기존 사진을 들고 연다).
        photoTokens: current.photos.map((photo) => photo.token),
      };
      try {
        let createdId: string | null = null;
        if (entryId) {
          await update.mutateAsync({
            id: entryId,
            input: payload,
            expectedPrincipalId: identity.principalId,
          });
        } else {
          const created = await create.mutateAsync({
            input: {
              ...payload,
              source: current.originRecommendationId
                ? 'recommendation'
                : current.recognition || current.photos.length > 0
                  ? 'photo'
                  : 'manual',
              originRecommendationId: current.originRecommendationId,
              recognition: current.recognition,
            },
            expectedPrincipalId: identity.principalId,
          });
          createdId = created.id;
        }
        if (!isMealDraftIdentityCurrent(identity)) return;
        if (!useMealDraftStore.getState().clear(identity.sessionId)) return;
        // 새 기록은 방금 만든 기록의 상세로(입력 자리를 바꿔 뒤로 가면 들어온 화면 — 패널이면 같은 배경 위 상세 패널).
        // 들어온 화면으로 돌아가면 "같은 메뉴로 새 기록"을 상세에서 눌렀을 때 원래 기록이 그대로 보여 저장이 안 된
        // 것처럼 보였다.
        if (createdId) open(MEAL_PATH.entry(createdId), { replace: true });
        else leave();
      } catch (e) {
        if (isMealDraftIdentityCurrent(identity)) {
          setError(e instanceof ApiError ? e.message : '저장에 실패했어요.');
        }
      }
    });
  };

  return (
    <MealSurface
      title={entryId ? '식단 수정' : '식단 기록'}
      meta={
        entryId
          ? '음식·시각·메모·사진을 고칠 수 있어요.'
          : '사진을 넣으면 음식을 찾아 채워요. 직접 적어도 돼요.'
      }
      fallback={fallback}
      onClose={requestClose}
      entryId={entryId ?? undefined}
      overlay={
        <ConfirmDialog
          open={discardOpen}
          title="고친 내용 버리기"
          description="저장하지 않고 닫으면 고친 내용이 사라져요."
          confirmLabel="버리고 닫기"
          cancelLabel="계속 고치기"
          variant="destructive"
          onConfirm={() => {
            setDiscardOpen(false);
            useMealDraftStore.getState().clear();
            leave();
          }}
          onClose={() => setDiscardOpen(false)}
        />
      }
      footer={
        <>
          {error ? (
            <p role="alert" className="meal-foot-error">
              {error}
            </p>
          ) : null}
          {/* ✕·Esc 와 같은 닫기 — 새 기록은 남겨 두고, 고친 수정은 버릴지 묻는다. 이름도 '닫기'(예전 '취소'는 묻지 않고 초안을 지웠다). */}
          <button
            type="button"
            className="meal-btn-line ml-auto"
            disabled={saving}
            onClick={requestClose}
          >
            닫기
          </button>
          <button type="button" className="meal-btn" onClick={save} disabled={!canSave}>
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {saving ? '저장 중…' : '저장'}
          </button>
        </>
      }
    >
      <div className="meal-form">
        <div className="meal-form-main">
          {notice}
          {originRecommendationId ? (
            <p className="meal-note">
              추천에서 고른 메뉴예요. 저장하면 그 추천을 실제로 먹은 것으로 이어요.
            </p>
          ) : null}

          {/* 식당을 먼저 — 등록 식당이면 아래 '먹은 음식'에 그 집 메뉴가 뜬다. */}
          <MealPlaceSection
            heading={Heading}
            nearby={nearby}
            recognizeAgain={hasPhotos && !photoIntake.busy ? () => void photoIntake.recognizeAgain() : undefined}
          />

          <MealPhotoSection intake={photoIntake} heading={Heading} />

          <section className="meal-sec" aria-labelledby="meal-form-foods">
            <div className="meal-sec-head">
              <Heading id="meal-form-foods" className="meal-sec-title">
                먹은 음식
              </Heading>
            </div>
            <p className="-mt-2 mb-3 text-xs text-muted-foreground">
              {compact
                ? '음식 찾기에서 내 기록·음식 목록으로 고르거나, 친 이름 그대로 넣을 수 있어요.'
                : '이름을 치면 내 기록(지난번 양까지)·음식 목록에서 골라 분류·영양을 붙일 수 있어요. 목록에 없으면 그대로 적어도 돼요.'}
            </p>
            <div className="space-y-2.5">
              <MealPlaceMenus />
              <QuickAddChips slot={slot} showKcal={!compact} />
              {/* 휴대폰은 음식 찾기 시트에 있다. */}
              {compact ? null : <MealRecentMeals />}
              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground">음식을 추가해 주세요.</p>
              ) : (
                items.map((item) => (
                  <DraftItemRow
                    key={item.clientId}
                    item={item}
                    autoFocus={item.clientId === focusItemId}
                    compact={compact}
                    openSheet={setSheet}
                  />
                ))
              )}
              {items.length < MEAL_MAX_ITEMS_PER_ENTRY ? (
                <button
                  type="button"
                  className="meal-btn-line"
                  onClick={compact ? () => setSheet({ kind: 'add' }) : addItem}
                >
                  <Plus className="size-4" aria-hidden />
                  음식 추가
                </button>
              ) : null}
            </div>
            {/* 휴대폰은 음식을 넣은 자리 바로 아래에서 묻는다 — 저장 줄이 화면 아래에 늘 있어 맨 끝에 두면 못 보고 저장한다. */}
            {compact ? <MealExtras /> : null}
            {sheet ? (
              <MealFoodSheet mode={sheet} slot={slot} onClose={() => setSheet(null)} />
            ) : null}
          </section>
        </div>

        <div className="meal-form-side">
          <MealWhenSection heading={Heading} />

          {/* 두 단에서는 오른쪽 단에서 묻는다 — 왼쪽에 음식 줄이 늘어도 칩이 밀리지 않는다. 단 맨 끝에 두면 아래 저장 줄에
              가려 못 보고 저장하고, 맨 위에 두면 날짜를 고르는 중에 날짜 칸이 밀린다. */}
          {compact ? null : <MealExtras />}

          <MealHowSection heading={Heading} />
        </div>
      </div>
    </MealSurface>
  );
};

type SectionHeading = 'h2' | 'h3';

// 음식 한 줄 — 바뀐 줄만 다시 그리게 memo 로 감싼다(updateItem 은 안 바뀐 줄 객체를 그대로 둔다). 넘기는 값은 원시값과 늘 같은
// 함수(setState·스토어 함수)뿐이라, 다른 줄을 고치거나 메모를 쳐도 이 줄은 다시 그려지지 않는다.
const DraftItemRow = memo(function DraftItemRow({
  item,
  autoFocus,
  compact,
  openSheet,
}: {
  item: MealDraftItem;
  autoFocus: boolean;
  compact: boolean;
  openSheet: (mode: MealFoodSheetMode) => void;
}) {
  const updateItem = useMealDraftStore((s) => s.updateItem);
  const removeItem = useMealDraftStore((s) => s.removeItem);
  return (
    <MealItemInputRow
      item={item}
      autoFocus={autoFocus}
      onChange={(patch) => updateItem(item.clientId, patch)}
      onRemove={() => removeItem(item.clientId)}
      // 빈 줄은 이어서 여러 개 넣는 '찾기', 이름 있는 줄은 그 줄만 바꾸는 '바꾸기'.
      onOpenSearch={
        compact
          ? () => openSheet(item.name.trim() ? { kind: 'replace', clientId: item.clientId } : { kind: 'add' })
          : undefined
      }
    />
  );
});

// 언제 먹었나요 — 날짜·시각·끼니. 이 칸의 값만 구독한다(날짜를 바꿔도 음식 줄은 다시 그리지 않는다).
const MealWhenSection = ({ heading: Heading }: { heading: SectionHeading }) => {
  const eatenAt = useMealDraftStore((s) => s.eatenAt);
  const eatenDate = useMealDraftStore((s) => s.eatenDate);
  const currentSlot = useMealDraftStore((s) => s.slot);
  const setField = useMealDraftStore((s) => s.setField);
  const timePresets = useMealTimePresets();
  const today = toLocalDateKey(new Date());

  // 끼니 칩 — 시각을 손대지 않았으면(화면이 정한 그대로) 그 끼니의 평소 시각으로 함께 옮긴다(날짜는 그대로, 지금 끼니면 지금).
  // 오후 3시에 연 기록을 점심 → 저녁으로 바꾸면 시각도 저녁으로 — 예전엔 끼니만 바뀌어 '저녁 12:30'이 됐다.
  const pickSlot = (slot: MealSlotType) => {
    const d = useMealDraftStore.getState();
    if (isAutoTime(d)) {
      setField('eatenAt', mealEatenAtFor(slot, new Date(), d.eatenDate, mealUsualTimes(timePresets.data)).toISOString());
      setField('slot', slot);
      rememberAutoTime();
      return;
    }
    setField('slot', slot);
  };

  const setEatenAt = (d: Date) => {
    setField('eatenAt', d.toISOString());
    setField('eatenDate', toLocalDateKey(d));
  };

  // 날짜를 바꿔도 시:분은 그대로, 시:분을 바꿔도 날짜는 그대로 둔다.
  const changeDate = (key: string) => {
    const day = parseLocalDateKey(key);
    if (!day) return;
    const d = new Date(eatenAt);
    d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setEatenAt(d);
  };

  const changeTime = (hhmm: string) => {
    const minutes = parseTimeOfDay(hhmm);
    if (minutes === null) return;
    const d = new Date(eatenAt);
    d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    setEatenAt(d);
  };

  return (
    <section className="meal-sec" aria-labelledby="meal-form-when">
      <Heading id="meal-form-when" className="meal-sec-title mb-3">
        언제 먹었나요
      </Heading>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={eatenDate}
            max={today}
            onChange={(event) => changeDate(event.target.value)}
            aria-label="먹은 날짜"
            className="meal-input"
          />
          <input
            type="time"
            value={timeValue(eatenAt)}
            onChange={(event) => changeTime(event.target.value)}
            aria-label="먹은 시각"
            className="meal-input"
          />
          <Chip
            label="지금"
            onClick={() => {
              const now = new Date();
              setEatenAt(now);
              setField('slot', guessMealSlot(now));
            }}
          />
        </div>
        {(timePresets.data?.presets.length ?? 0) > 0 ? (
          <Field label="끼니별 평소 시각">
            {timePresets.data!.presets.map((preset) => (
              <Chip
                key={preset.slot}
                label={`${MEAL_SLOT_LABEL[preset.slot]} ${preset.time}`}
                // 시각과 끼니를 함께 정하고 날짜는 건드리지 않는다. 그 끼니의 평소 시각이라 끼니 칩을 바꾸면 함께 옮긴다.
                onClick={() => {
                  changeTime(preset.time);
                  setField('slot', preset.slot);
                  rememberAutoTime();
                }}
              />
            ))}
          </Field>
        ) : null}
        <Field label="끼니">
          {MEAL_SLOTS.map((slot) => (
            <Chip
              key={slot}
              label={MEAL_SLOT_LABEL[slot]}
              selected={currentSlot === slot}
              onClick={() => pickSlot(slot)}
            />
          ))}
        </Field>
      </div>
    </section>
  );
};

// 어떻게 먹었나요 — 식사 방식·메모. 메모 한 글자는 이 칸만 다시 그린다.
const MealHowSection = ({ heading: Heading }: { heading: SectionHeading }) => {
  const mealType = useMealDraftStore((s) => s.mealType);
  const memoText = useMealDraftStore((s) => s.memo);
  const setField = useMealDraftStore((s) => s.setField);
  return (
    <section className="meal-sec" aria-labelledby="meal-form-how">
      <Heading id="meal-form-how" className="meal-sec-title mb-3">
        어떻게 먹었나요
      </Heading>
      <div className="space-y-4">
        <Field label="식사 방식">
          {MEAL_TYPES.map((type) => (
            <Chip
              key={type}
              label={MEAL_TYPE_LABEL[type]}
              selected={mealType === type}
              onClick={() => setField('mealType', mealType === type ? null : type)}
            />
          ))}
        </Field>
        <div className="space-y-1.5">
          <label htmlFor="meal-memo" className="meal-field-label">
            메모
          </label>
          <textarea
            id="meal-memo"
            value={memoText}
            onChange={(event) => setField('memo', event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="선택 — 같이 먹은 사람, 기분 등"
            className="meal-input w-full"
          />
        </div>
      </div>
    </section>
  );
};

// 빠른 추가 — 자주 먹는 음식(고른 끼니 우선)과 기본 목록. 누르면 넣고, 이미 있으면 뺀다.
// 반찬은 반찬으로 들어간다(주식으로 넣으면 통상 1인분으로 커져 멸치볶음이 690kcal 가 된다).
// 넓은 화면은 넣으면 붙을 열량도 — 시트의 '자주 먹은 음식'과 같은 값(서버가 준 kcal — 내 기록은 지난번 그 양, 기본 목록은 반찬
// 1인분)이고 모르면 비운다. 휴대폰 칩은 그대로(시트가 열량을 보인다).
const QuickAddChips = ({ slot, showKcal }: { slot: MealSlotType; showKcal: boolean }) => {
  const frequent = useFrequentMealItems(slot);
  const items = useMealDraftStore((s) => s.items);
  const toggleQuickItem = useMealDraftStore((s) => s.toggleQuickItem);
  const list = frequent.data?.items ?? [];
  if (list.length === 0) return null;
  const chosen = new Set(items.map((item) => mealItemNameKey(item.name)));
  return (
    <div className="space-y-1.5 pb-1">
      <p className="meal-field-label">빠르게 추가</p>
      <div className="flex flex-wrap gap-1.5">
        {list.map((quick) => (
          <button
            key={quick.name}
            type="button"
            aria-pressed={chosen.has(mealItemNameKey(quick.name))}
            title={quick.count > 0 ? `최근 90일 ${quick.count}번` : '기본 목록'}
            onClick={() => toggleQuickItem(quick)}
            className="meal-opt"
          >
            {quick.name}
            {showKcal && quick.kcal != null ? <span className="meal-opt-kcal">{fmtKcal(quick.kcal)}kcal</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
};

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="space-y-1.5">
    <p className="meal-field-label">{label}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
);

// selected 를 주지 않으면 켜고 끄는 선택지가 아니라 한 번 누르는 동작 버튼이다(지금·평소 시각).
const Chip = ({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-pressed={selected}
    onClick={onClick}
    className={cn('meal-opt', selected === undefined && 'meal-opt-action')}
  >
    {label}
  </button>
);

const Loading = () => (
  <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
    <Loader2 className="size-4 animate-spin" /> 불러오는 중…
  </div>
);

const ErrorBox = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="space-y-3 py-10 text-center">
    <p className="text-sm text-destructive">{message}</p>
    <button type="button" className="meal-btn-line" onClick={onRetry}>
      재시도
    </button>
  </div>
);

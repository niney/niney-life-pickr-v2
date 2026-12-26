import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MealSkipSlotType, MealSlotType } from '@repo/api-contract';
import {
  MEAL_SKIP_ALL_LABEL,
  MEAL_SKIP_CLEAR_ERROR,
  MEAL_SKIP_HINT,
  MEAL_SKIP_MARK_ERROR,
  mealDaySkipState,
  mealDaysBefore,
  mealOpenSkipSlots,
  mealSlotsLabel,
  useMealDaySkipActions,
  useMealSkipReview,
  useMealSkips,
  useOneMealDays,
} from '@repo/shared';
import { MEAL_SLOT_LABEL, mealDateTitle, toLocalDateKey } from '@repo/utils';
import { useOpenMealEntry } from './mealEntryStart';
import { MEAL_PATH } from './mealPaths';

// 끼니 '안 먹음'(2026-11-08) — 빈 칸이 '안 적음'인지 '안 먹음'인지 가린다. 판정·문구는 @repo/shared meal/skips.ts, 한 끼만 적힌 날
// 찾기와 체크 목록 상태는 hooks/useMealSkipDays.ts(2026-12-23 앱과 같이 쓰려고 옮겼다) — 여기는 웹 화면만.
// 묻는 곳을 '평균에서 빠지는 날'로 좁히고, 하나를 표시한 뒤에도 남은 끼니를 계속 묻는다.
// 한 번에 처리(2026-11-09 — 설정 대신): 하루짜리(홈 어제 묻기·기록 목록)는 남은 끼니가 둘 이상이면 [남은 끼니 모두 안 먹음], 여러
// 날은 영양 탭 '빠진 날 정리'의 체크 목록 — 빈 끼니를 모두 체크해 두고 아닌 것만 풀어 한 번에 표시한다(되돌리기는 방금 표시한 칸만).
// 홈은 지난 2주에 그런 날이 둘 이상이면 그 목록으로 가는 한 줄을 띄운다.

/** 영양 탭 '빠진 날 정리'를 펼친 채 여는 주소(홈의 '한 번에 정리'). */
export const MEAL_SKIP_REVIEW_PATH = `${MEAL_PATH.nutrition}?skips=open`;

/**
 * 그날 기록이 없는 아침·점심·저녁 줄 — 비어 있으면 [기록하기] [안 먹음], 표시했으면 '안 먹음' [취소], 빈 끼니가 둘 이상이면 아래에
 * [남은 끼니 모두 안 먹음]. 홈 어제 묻기가 쓴다. onChanged 는 표시·취소가 끝난 뒤 — 그날이 평균에 들어도 바로 고칠 수 있게
 * 자리를 남기는 데 쓴다.
 */
const SkipSlotRows = ({
  date,
  skipped,
  missing,
  onRecord,
  onChanged,
}: {
  date: string;
  skipped: readonly MealSkipSlotType[];
  missing: readonly MealSkipSlotType[];
  onRecord: (slot: MealSkipSlotType) => void;
  onChanged: () => void;
}) => {
  const actions = useMealDaySkipActions(date, onChanged);
  const { busy } = actions;
  const open = mealOpenSkipSlots({ skipped, missing });
  return (
    <>
      <ul className="meal-skip-slots">
        {open.map((slot) =>
          skipped.includes(slot) ? (
            <li key={slot}>
              <span className="meal-skip-slot">{MEAL_SLOT_LABEL[slot]}</span>
              <span className="text-muted-foreground">안 먹음</span>
              <button
                type="button"
                className="meal-btn-quiet"
                disabled={busy}
                aria-label={`${MEAL_SLOT_LABEL[slot]} 안 먹음 취소`}
                onClick={() => actions.clear(slot)}
              >
                취소
              </button>
            </li>
          ) : (
            <li key={slot}>
              <span className="meal-skip-slot">{MEAL_SLOT_LABEL[slot]}</span>
              <button type="button" className="meal-opt meal-opt-sm" onClick={() => onRecord(slot)}>
                기록하기
              </button>
              <button
                type="button"
                className="meal-opt meal-opt-sm"
                disabled={busy}
                onClick={() => actions.mark(slot)}
              >
                안 먹음
              </button>
            </li>
          ),
        )}
      </ul>
      {missing.length >= 2 ? (
        <div className="mt-1.5">
          <button
            type="button"
            className="meal-opt meal-opt-sm"
            disabled={busy}
            onClick={() => actions.markAll(missing)}
          >
            {MEAL_SKIP_ALL_LABEL}
          </button>
        </div>
      ) : null}
      {actions.markFailed ? <p className="text-sm meal-over">{MEAL_SKIP_MARK_ERROR}</p> : null}
      {actions.clearFailed ? <p className="text-sm meal-over">{MEAL_SKIP_CLEAR_ERROR}</p> : null}
    </>
  );
};

/**
 * 홈 — 어제가 한 끼만 적혀 평균에서 빠지면 기록이 없는 아침·점심·저녁마다 [기록하기] [안 먹음], 이미 표시한 끼니는 [취소].
 * 하나를 표시해도 남은 끼니가 있으면 계속 묻고, 다 채워 평균에 들면 그 사실과 취소 단추를 남긴다(이 화면에서 바꾼 경우만 —
 * 실수를 바로 고칠 곳. 다시 열면 평균에 든 날이라 묻지 않는다).
 */
export const MealSkipNudge = ({
  date,
  meals,
  recorded,
  onRecord,
}: {
  /** 어제 'YYYY-MM-DD'. */
  date: string;
  /** 그날 기록한 끼니 수. */
  meals: number;
  /** 그날 기록한 끼니 칸. */
  recorded: readonly MealSlotType[];
  onRecord: (slot: MealSkipSlotType) => void;
}) => {
  const skips = useMealSkips(date, date, meals > 0);
  const [touched, setTouched] = useState(false);
  if (meals === 0 || !skips.data) return null;
  const { skipped, missing, counted } = mealDaySkipState(
    recorded,
    skips.data.skips.filter((s) => s.date === date).map((s) => s.slot),
    meals,
  );
  if (counted && !touched) return null;
  return (
    <section
      className="meal-note meal-note-block meal-skip-nudge"
      data-tone={counted ? 'ok' : 'warn'}
      aria-label="어제 빈 끼니"
    >
      {counted ? (
        <p className="font-bold">어제도 영양 평균에 들어가요.</p>
      ) : (
        <>
          <p className="font-bold">어제는 {mealSlotsLabel(recorded)}만 적혀 있어 영양 평균에서 빠져요.</p>
          <p className="text-sm text-muted-foreground">{MEAL_SKIP_HINT}</p>
        </>
      )}
      <SkipSlotRows
        date={date}
        skipped={skipped}
        missing={missing}
        onRecord={onRecord}
        onChanged={() => setTouched(true)}
      />
    </section>
  );
};

/**
 * 홈 — 지난 2주(오늘 빼고)에 한 끼만 적혀 평균에서 빠진 날이 둘 이상이면 영양 탭 '빠진 날 정리'(체크 목록, 펼친 채)로 가는 한 줄.
 * 하루뿐이면 위의 어제 묻기·기록 목록으로 충분해 띄우지 않는다.
 */
export const MealMissedDaysLink = () => {
  const today = toLocalDateKey(new Date());
  const days = useOneMealDays(mealDaysBefore(today, 13), mealDaysBefore(today, 1), 2);
  const pending = days?.filter((d) => !d.counted).length ?? 0;
  if (pending < 2) return null;
  return (
    <p className="meal-note meal-skip-nudge text-sm" data-tone="warn">
      <span>지난 2주에 한 끼만 적혀 영양 평균에서 빠진 날이 {pending}일 있어요.</span>
      <Link to={MEAL_SKIP_REVIEW_PATH} className="meal-note-action">
        한 번에 정리
      </Link>
    </p>
  );
};

/**
 * 영양 탭 — 점검 기간 중 한 끼만 적혀 평균에서 빠진 지난날을 모아 체크 목록으로 한 번에 정리한다(2026-11-09). 빈 끼니를 모두
 * 체크해 두고, 먹은 끼니·기억나지 않는 날은 체크를 풀어 [선택한 K칸을 '안 먹음'으로 표시] 한 번 — 고르는 것이 곧 확인이라 확인창은
 * 없고, 표시한 뒤 [되돌리기](방금 표시한 칸만). 먹은 끼니는 [기록하기]로 그날 그 끼니 기록을 연다. 오늘은 아직 지나지 않은 끼니가
 * 있어 뺀다. 이 자리에서 고친 날은 평균에 들어도 남긴다(표시는 [취소]로 고칠 수 있게). 홈 링크(?skips=open)로 오면 펼친 채 연다.
 */
export const MealSkipReview = ({
  from,
  to,
  onRecord,
  defaultExpanded = false,
}: {
  /** 점검 기간 — 서버 응답의 from~to. */
  from: string;
  to: string;
  onRecord: (date: string, slot: MealSkipSlotType) => void;
  defaultExpanded?: boolean;
}) => {
  const review = useMealSkipReview({ from, to });
  const [expanded, setExpanded] = useState(defaultExpanded);
  const bodyId = useId();
  if (!review) return null;
  const { today, list, pendingDays, selected, lastAdded, busy } = review;

  return (
    <section className="meal-skip-review" aria-label="평균에서 빠진 날">
      <div className="meal-skip-review-head">
        <p className="text-sm">
          {pendingDays > 0 ? (
            <>
              한 끼만 적혀 평균에서 빠진 날 <b>{pendingDays}일</b>
            </>
          ) : (
            '빠진 날을 모두 정리했어요.'
          )}
        </p>
        <button
          type="button"
          className="meal-btn-line"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? '접기' : '정리하기'}
        </button>
      </div>
      {expanded ? (
        <div id={bodyId} className="meal-skip-review-body">
          {pendingDays > 0 ? (
            <div className="meal-skip-review-tools">
              <p className="text-xs text-muted-foreground">
                먹은 끼니는 체크를 풀고 기록해 주세요. 기억나지 않는 날은 그날 체크를 모두 풀어 두세요.
              </p>
              <button type="button" className="meal-btn-quiet" onClick={review.toggleAll}>
                {review.allSelected ? '모두 해제' : '모두 선택'}
              </button>
            </div>
          ) : null}
          <ul className="meal-skip-review-days">
            {list.map((d) => (
              <li key={d.date}>
                <fieldset className="meal-skip-day">
                  <legend className="text-sm">
                    <b>{mealDateTitle(d.date, today)}</b>{' '}
                    <span className="text-muted-foreground">
                      · {d.counted ? '평균에 들어가요' : `${mealSlotsLabel(d.recorded)}만 적힘`}
                    </span>
                  </legend>
                  <ul className="meal-skip-slots">
                    {mealOpenSkipSlots(d).map((slot) =>
                      d.skipped.includes(slot) ? (
                        <li key={slot}>
                          <span className="meal-skip-slot">{MEAL_SLOT_LABEL[slot]}</span>
                          <span className="text-muted-foreground">안 먹음</span>
                          <button
                            type="button"
                            className="meal-btn-quiet"
                            disabled={busy}
                            aria-label={`${MEAL_SLOT_LABEL[slot]} 안 먹음 취소`}
                            onClick={() => review.clear({ date: d.date, slot })}
                          >
                            취소
                          </button>
                        </li>
                      ) : (
                        <li key={slot}>
                          <label className="meal-skip-check">
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              checked={review.isChecked({ date: d.date, slot })}
                              onChange={() => review.toggle({ date: d.date, slot })}
                            />
                            {MEAL_SLOT_LABEL[slot]} 안 먹음
                          </label>
                          <button
                            type="button"
                            className="meal-btn-quiet"
                            aria-label={`${MEAL_SLOT_LABEL[slot]} 기록하기`}
                            onClick={() => onRecord(d.date, slot)}
                          >
                            기록하기
                          </button>
                        </li>
                      ),
                    )}
                  </ul>
                </fieldset>
              </li>
            ))}
          </ul>
          {pendingDays > 0 ? (
            <div>
              <button
                type="button"
                className="meal-btn"
                disabled={busy || selected.length === 0}
                onClick={review.submit}
              >
                선택한 {selected.length}칸을 ‘안 먹음’으로 표시 ({review.selectedDays}일)
              </button>
            </div>
          ) : null}
          {lastAdded ? (
            <p className="meal-note text-sm" data-tone="ok">
              <span>
                {new Set(lastAdded.map((s) => s.date)).size}일의 빈 끼니 {lastAdded.length}칸을 ‘안 먹음’으로 표시했어요.
              </span>
              <button type="button" className="meal-note-action" disabled={busy} onClick={review.undo}>
                되돌리기
              </button>
            </p>
          ) : null}
          {review.failed ? <p className="text-sm meal-over">{MEAL_SKIP_MARK_ERROR}</p> : null}
        </div>
      ) : null}
    </section>
  );
};

/**
 * 기록 목록의 날짜 묶음 아래 — 그날의 '안 먹음'(취소할 수 있게)과, 지난날이 한 끼만 적혀 평균에서 빠지면 남은 끼니마다 '안 먹음'
 * (하나를 표시해도 남은 끼니가 있으면 계속 묻는다, 둘 이상이면 [남은 끼니 모두 안 먹음]). 오늘은 아직 지나지 않은 끼니가 있어 묻지
 * 않는다. 2026-12-26: 먹고 안 적은 끼니도 있으니 [이 날 기록하기](남은 끼니 중 첫 끼니로)를 함께 둔다 — 예전엔 '안 먹음'뿐이었다.
 */
export const MealDaySkips = ({
  date,
  past,
  meals,
  recorded,
  skips,
}: {
  date: string;
  /** 오늘보다 앞선 날인지 — 묻기는 지난날만. */
  past: boolean;
  meals: number;
  recorded: readonly MealSlotType[];
  /** 그날의 '안 먹음' 끼니. */
  skips: readonly MealSkipSlotType[];
}) => {
  const actions = useMealDaySkipActions(date);
  const startEntry = useOpenMealEntry();
  const { skipped, missing, counted } = mealDaySkipState(recorded, skips, meals);
  const ask = past && !counted && missing.length > 0;
  if (skipped.length === 0 && !ask) return null;
  const { busy } = actions;
  return (
    <div className="meal-day-skips">
      {skipped.map((slot) => (
        <p key={slot} className="meal-day-skip">
          <span className="font-bold">{MEAL_SLOT_LABEL[slot]}</span>
          <span className="text-muted-foreground">안 먹음</span>
          <button
            type="button"
            className="meal-btn-quiet"
            disabled={busy}
            aria-label={`${MEAL_SLOT_LABEL[slot]} 안 먹음 취소`}
            onClick={() => actions.clear(slot)}
          >
            취소
          </button>
        </p>
      ))}
      {ask ? (
        <div className="meal-day-skip-ask">
          <p className="text-sm text-muted-foreground">한 끼만 적혀 영양 평균에서 빠져요. {MEAL_SKIP_HINT}</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="meal-opt meal-opt-sm meal-opt-action"
              onClick={() => startEntry({ date, slot: missing[0] })}
            >
              이 날 기록하기
            </button>
            {missing.length >= 2 ? (
              <button
                type="button"
                className="meal-opt meal-opt-sm"
                disabled={busy}
                onClick={() => actions.markAll(missing)}
              >
                {MEAL_SKIP_ALL_LABEL}
              </button>
            ) : null}
            {missing.map((slot) => (
              <button
                key={slot}
                type="button"
                className="meal-opt meal-opt-sm"
                disabled={busy}
                onClick={() => actions.mark(slot)}
              >
                {MEAL_SLOT_LABEL[slot]} 안 먹음
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};

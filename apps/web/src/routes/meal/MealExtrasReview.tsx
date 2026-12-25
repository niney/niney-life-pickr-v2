import { useId, useState } from 'react';
import {
  MEAL_EXTRAS_REVIEW_ADD_LABEL,
  MEAL_EXTRAS_REVIEW_ALL_DONE,
  MEAL_EXTRAS_REVIEW_ERROR,
  MEAL_EXTRAS_REVIEW_HEAD,
  MEAL_EXTRAS_REVIEW_HINT,
  MEAL_EXTRAS_REVIEW_OPEN_LABEL,
  mealExtrasDoneText,
  mealExtrasRowsOf,
  mealExtrasSubmitLabel,
  useMealExtrasReview,
} from '@repo/shared';
import { mealDateTitle } from '@repo/utils';

// 지난 기록에 한꺼번에 답하기(2026-12-25) — 판정·문구는 @repo/shared meal/extrasReview.ts, 체크 목록 상태는
// hooks/useMealExtrasReview.ts(앱과 같이 쓴다). 여기는 웹 화면만. 생김새는 같은 탭의 '빠진 날 정리'(MealSkipReview)와 같다.

/**
 * 영양 탭 — 기록이 적어 부족을 단정하지 않을 때(sparse), 점검 기간 중 반찬·우유·과일을 다 모르는 지난날을 모아 '없음'을 한 번에
 * 남긴다. 모든 칸을 체크해 두고, 먹은 것은 체크를 풀어 '먹은 것 넣기'로 그 기록을 열어 넣는다(onAdd). 보낸 뒤 [되돌리기]는 방금
 * 남긴 답만 뺀다. 답해서 판정이 풀려도(sparse 가 꺼져도) 방금 보낸 답이 있으면 남는다. 통계 한눈에서 펼친 채 들어오면
 * (defaultExpanded) 이 기간의 판정이 미뤄지지 않았어도 보인다 — 통계는 기간이 달라(1달·3달) 거기서는 아직 '기록상 부족'일 수 있다.
 */
export const MealExtrasReview = ({
  days,
  sparse,
  onAdd,
  defaultExpanded = false,
}: {
  /** 점검 기간(7·14·28일). */
  days: number;
  /** 기록이 적어 부족을 단정하지 않는가(analysis.energy.sparse) — 아니면 답해도 판정이 그대로라 묻지 않는다. */
  sparse: boolean;
  /** '먹은 것 넣기' — 그 기록의 수정 화면을 연다. */
  onAdd: (entryId: string) => void;
  defaultExpanded?: boolean;
}) => {
  const review = useMealExtrasReview({ days, enabled: sparse || defaultExpanded });
  const [expanded, setExpanded] = useState(defaultExpanded);
  const bodyId = useId();
  if (!review) return null;
  const { today, list, pendingDays, selected, done, busy } = review;

  return (
    <section className="meal-skip-review" aria-label="지난 기록에 한꺼번에 답하기">
      <div className="meal-skip-review-head">
        <p className="text-sm">
          {pendingDays > 0 ? (
            <>
              {MEAL_EXTRAS_REVIEW_HEAD} <b>{pendingDays}일</b>
            </>
          ) : (
            MEAL_EXTRAS_REVIEW_ALL_DONE
          )}
        </p>
        {pendingDays > 0 ? (
          <button
            type="button"
            className="meal-btn-line"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '접기' : MEAL_EXTRAS_REVIEW_OPEN_LABEL}
          </button>
        ) : null}
      </div>
      {expanded && pendingDays > 0 ? (
        <div id={bodyId} className="meal-skip-review-body">
          <div className="meal-skip-review-tools">
            <p className="text-xs text-muted-foreground">{MEAL_EXTRAS_REVIEW_HINT}</p>
            <button type="button" className="meal-btn-quiet" onClick={review.toggleAll}>
              {review.allSelected ? '모두 해제' : '모두 선택'}
            </button>
          </div>
          <ul className="meal-skip-review-days">
            {list.map((day) => (
              <li key={day.date}>
                <fieldset className="meal-skip-day">
                  <legend className="text-sm">
                    <b>{mealDateTitle(day.date, today)}</b>
                  </legend>
                  <ul className="meal-skip-slots">
                    {mealExtrasRowsOf(day.checks).map((row) => (
                      <li key={row.key}>
                        {row.checks.map((check) => (
                          <label key={check.key} className="meal-skip-check">
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              checked={review.isChecked(check)}
                              onChange={() => review.toggle(check)}
                            />
                            {check.label}
                          </label>
                        ))}
                        {row.checks[0]?.detail ? <span className="meal-extras-names">{row.checks[0].detail}</span> : null}
                        <button
                          type="button"
                          className="meal-btn-quiet"
                          aria-label={`${row.subject} — ${MEAL_EXTRAS_REVIEW_ADD_LABEL}`}
                          onClick={() => onAdd(row.entryId)}
                        >
                          {MEAL_EXTRAS_REVIEW_ADD_LABEL}
                        </button>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              </li>
            ))}
          </ul>
          <div>
            <button
              type="button"
              className="meal-btn"
              disabled={busy || selected.length === 0}
              onClick={review.submit}
            >
              {mealExtrasSubmitLabel(selected.length, review.selectedDays)}
            </button>
          </div>
        </div>
      ) : null}
      {done ? (
        <p className="meal-note text-sm" data-tone="ok">
          <span>{mealExtrasDoneText(done, review.progress)}</span>
          <button type="button" className="meal-note-action" disabled={busy} onClick={review.undo}>
            되돌리기
          </button>
        </p>
      ) : null}
      {review.failed ? <p className="text-sm meal-over">{MEAL_EXTRAS_REVIEW_ERROR}</p> : null}
    </section>
  );
};

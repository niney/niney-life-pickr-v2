import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { MealDietAxisKeyType, MealStatsNutrientsResultType } from '@repo/api-contract';
import {
  MEAL_DIET_JUDGE_NOTE,
  MEAL_DIET_NO_NUTRIENT_NOTE,
  MEAL_DIET_NO_SUMMARY,
  MEAL_DIET_TENTATIVE_NOTE,
  focusStory,
  mealDietMetaText,
  mealDietVerdictLabel,
  useMealStories,
} from '@repo/shared';
import { mealExtrasProgressText } from '@repo/utils';
import { cn } from '~/lib/utils';
import { DIET_VERDICT_TONE } from './mealDiet';
import { MEAL_STORY_PATH, mealNutritionPath } from './mealPaths';

// 통계 한눈에(2026-11-27) — 영양소 스물한 줄을 읽기 전에 "그래서 내 식단이 어떤가"를 한 표로. 다섯 축(짠맛·기름·채소과일·
// 칼슘·단백질)마다 판정 + 영양으로 본 근거 + 먹은 것으로 본 근거(끼니 단위 횟수), 위에 한 줄 결론, 아래에 먼저 해볼 것 하나.
// 판정은 서버가 먹은 양 대비로 낸다(하루 양 ÷ 기준은 기록한 끼니 수를 따라가서 — 계약 MealDietSummary 머리말).
// 이 표는 지금 상태의 설명이다 — 지난 기간과 견주는 칸은 두지 않는다(식단 성향은 느리게 변하고, 주 10끼 안팎의 영양 추정치는
// 한 끼에 출렁인다). 줄을 누르면 아래 영양소 묶음이 열린다.

export const MealDietGlance = ({
  data,
  loading,
  rangeLabel,
  days,
  onPickAxis,
}: {
  /** 통계의 영양소 응답(고른 기간) — 오기 전이면 undefined. */
  data: MealStatsNutrientsResultType | undefined;
  loading: boolean;
  rangeLabel: string;
  /** 고른 기간(일) — '지난 기록에 한꺼번에 답하기'가 영양 탭을 이 기간에 가깝게 연다. */
  days: number;
  /** 줄을 눌렀을 때 — 그 축의 영양소 묶음을 열고 그리로 간다. */
  onPickAxis: (key: MealDietAxisKeyType) => void;
}) => {
  const titleId = useId();
  const stories = useMealStories();
  const head = (meta: string | null) => (
    <div className="meal-glance-head">
      <h2 id={titleId} className="meal-glance-title">
        한눈에<span>{rangeLabel}</span>
      </h2>
      {meta ? <p className="meal-glance-meta">{meta}</p> : null}
    </div>
  );

  if (!data) {
    return (
      <section className="meal-glance" aria-labelledby={titleId}>
        {head(null)}
        <p className="p-4 text-sm text-muted-foreground">{loading ? '불러오는 중…' : '요약을 불러오지 못했어요.'}</p>
      </section>
    );
  }

  const { summary } = data;
  const meta = mealDietMetaText(data);

  // 기록이 모자라 판정하지 않은 기간 — 축을 모두 '판단 보류'로 늘어놓지 않고 까닭만 말한다.
  if (data.status !== 'ok' || summary.headline === null) {
    return (
      <section className="meal-glance" aria-labelledby={titleId}>
        {head(meta)}
        <p className="p-4 text-sm">{data.insufficientReason ?? MEAL_DIET_NO_SUMMARY}</p>
      </section>
    );
  }

  const story = focusStory(stories.data?.items ?? [], summary.focus);
  return (
    <section className="meal-glance" aria-labelledby={titleId}>
      {head(meta)}
      <p className="meal-glance-headline">{summary.headline}</p>
      <div className="meal-glance-colhead" aria-hidden>
        <span />
        <span>판정</span>
        <span>영양으로 보면</span>
        <span>먹은 것으로 보면</span>
        <span />
      </div>
      <ul className="meal-glance-rows">
        {summary.axes.map((axis) => {
          const verdict = mealDietVerdictLabel(axis);
          return (
            <li key={axis.key}>
              <button
                type="button"
                className="meal-glance-row"
                aria-label={`${axis.label} ${verdict} — 영양소 자세히 보기`}
                onClick={() => onPickAxis(axis.key)}
              >
                <span className="meal-glance-name">
                  <b>{axis.label}</b>
                  <span>
                    <span className={cn('meal-flag', DIET_VERDICT_TONE[axis.verdict])} data-dashed={axis.tentative || undefined}>
                      {verdict}
                    </span>
                  </span>
                </span>
                <span className="meal-glance-note">{axis.nutrientNote ?? MEAL_DIET_NO_NUTRIENT_NOTE}</span>
                <span className="meal-glance-food">{axis.foodNote ?? '—'}</span>
                <ChevronRight className="meal-glance-go size-4" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="meal-glance-foot">
        {summary.focus ? (
          <div className="meal-glance-focus">
            <b>먼저 하나만</b>
            <span>{summary.focus.text}</span>
            {story ? (
              <Link to={MEAL_STORY_PATH.story(story.slug)} className="w-fit text-xs font-bold underline underline-offset-4">
                건강식단 — {story.title}
                {story.status === 'draft' ? ' (초안)' : ''}
              </Link>
            ) : null}
          </div>
        ) : null}
        {/* 단정하지 않은 모자람 — 왜 그런지와, 무엇을 하면 분명해지는지(영양 탭의 안내와 같은 글). 지난 기록은 영양 탭에서
            한꺼번에 답한다(2026-12-25) — 영양 탭을 고른 기간에 가깝게 연다(1주 → 7일, 1달·3달 → 28일). */}
        {summary.axes.some((axis) => axis.tentative) ? (
          <p className="meal-glance-fine">
            <b className="text-foreground">기록상 부족</b> {MEAL_DIET_TENTATIVE_NOTE}{' '}
            {mealExtrasProgressText(data.extrasKnownDays, data.analyzedDays)}{' '}
            <Link
              to={mealNutritionPath(days, { extras: true })}
              className="font-bold text-foreground underline underline-offset-4"
            >
              지난 기록에 한꺼번에 답하기
            </Link>
          </p>
        ) : null}
        {summary.lowByAmount.length > 0 ? (
          <p className="meal-glance-fine">
            <b className="text-foreground">양이 적어 함께 낮은 것</b> {summary.lowByAmount.join('·')} — 끼니가 늘면 따라와요.
          </p>
        ) : null}
        <p className="meal-glance-fine">{MEAL_DIET_JUDGE_NOTE}</p>
      </div>
    </section>
  );
};

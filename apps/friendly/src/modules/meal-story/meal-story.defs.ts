import { createHash } from 'node:crypto';
import type { MealStoryLookType, MealStoryNutrientType, MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { KDRI_AGE_GROUPS, nutrientReference, type KdriAgeGroup, type KdriNutrient } from '../meal-nutrition/kdri.js';
import { NUTRIENT_DEFS } from '../meal-nutrition/meal-nutrition.defs.js';
import type { MealStoryCautionKey, MealStoryKdriKey } from './meal-story.script.js';

// 건강식단 스토리의 표 — 영양 값 이름·단위·반올림, 서버가 스스로 붙이는 출처, 섭취기준 해석.

export const MEAL_STORY_NUTRIENTS: Readonly<Record<MealStoryNutrientType, { label: string; unit: 'kcal' | 'g' | 'mg' }>> = {
  kcal: { label: '열량', unit: 'kcal' },
  carbG: { label: '탄수화물', unit: 'g' },
  proteinG: { label: '단백질', unit: 'g' },
  fatG: { label: '지방', unit: 'g' },
  sugarG: { label: '당류', unit: 'g' },
  fiberG: { label: '식이섬유', unit: 'g' },
  sodiumMg: { label: '나트륨', unit: 'mg' },
  potassiumMg: { label: '칼륨', unit: 'mg' },
  calciumMg: { label: '칼슘', unit: 'mg' },
  vitaminCMg: { label: '비타민 C', unit: 'mg' },
};

/**
 * 레시피 전체 보기의 영양 표 차례 — 늘 보이는 줄. 그 편의 영양정보 장면이 여기 없는 영양소(칼슘)를 가리키면 그 줄을 뒤에 붙인다
 * (resolve). 모든 편에 줄을 늘리지 않는 까닭: 값을 모르는 재료(가공식품 묶음)가 있는 편은 그 줄이 '일부만 셌어요'가 된다.
 */
export const MEAL_STORY_RECIPE_NUTRIENTS: readonly MealStoryNutrientType[] = [
  'kcal',
  'carbG',
  'sugarG',
  'proteinG',
  'fatG',
  'fiberG',
  'sodiumMg',
  'potassiumMg',
];

/**
 * 그림체마다 영상이 그릴 수 있는 장면. 칠판 메뉴판·노선도·밥상은 레시피 장면(재료·만드는 법·영양정보)이 없고, 따라가기
 * (journey)는 노선도만, 한 상(spread)은 밥상만 그린다(길 위의 정류장·상 위의 그릇을 놓는 장면이라 다른 그림체에는 그 틀이 없다).
 * 웹 motion/chalk/chalkLayout.ts(chalkDraws)·motion/route/routeLayout.ts(routeDraws)·motion/table/tableLayout.ts(tableDraws)의
 * 목록과 같아야 한다 — 웹은 못 그리는 장면을 다른 그림체로 대신 그려 섞여 보인다(따라가기는 어느 그림체에서나 노선도로, 한 상은
 * 밥상으로, 그 밖은 종이 오리기로).
 */
export const MEAL_STORY_LOOK_SCENES: Readonly<Record<MealStoryLookType, readonly MealStorySceneType['type'][]>> = {
  paper: ['cover', 'stat', 'bars', 'lineup', 'list', 'ingredients', 'step', 'nutrition', 'outro'],
  chalk: ['cover', 'stat', 'bars', 'lineup', 'list', 'outro'],
  route: ['cover', 'stat', 'journey', 'list', 'outro'],
  table: ['cover', 'stat', 'spread', 'list', 'outro'],
  // 도트 블록 — 칸 채우기(board)는 이 그림체만 그린다(웹 motion/pixel/pixelLayout.ts 의 pixelDraws 와 같은 목록).
  pixel: ['cover', 'stat', 'board', 'list', 'outro'],
  // 바다 — 영상이 아니라 스크롤해 내려가는 화면(웹 MealStorySea). 표지는 수면, 목록·마무리는 바닥에 놓이고 깊이 내려가기(dive)는
  // 이 그림체만 그린다. 큰 숫자 장면이 없다: 기준은 바다의 선, 내 평균은 잠수함이다.
  sea: ['cover', 'dive', 'list', 'outro'],
  scale: ['cover', 'balance', 'stat', 'list', 'outro'],
  // 냉장고 — 이것도 영상이 아니라 장면을 차례로 내려 읽는 화면(웹 MealStoryFridge). 바꿔 보기(swap)는 이 그림체만 그리고, 레시피
  // 편이라 견주기·레시피 장면도 같은 화면에 놓인다(따라가기·한 상·칸 채우기·깊이 내려가기는 그 그림체의 것이라 못 쓴다).
  fridge: ['cover', 'stat', 'bars', 'lineup', 'swap', 'list', 'ingredients', 'step', 'nutrition', 'outro'],
};

// 그림 표지의 그림을 바꾸면(tools/meal-motion 의 Poster) 이 숫자를 올린다 — 모든 편의 그림 표지를 다시 만들게 된다.
const POSTER_VERSION = 1;

/**
 * 그림 표지 파일 이름 — 그림에 들어가는 것(그림체·주제색·머리말·제목·소품)의 해시를 이름에 넣는다. 제목을 고치고 그림 표지를
 * 다시 만들지 않으면 원고의 이름과 달라져 점검이 잡는다. 내보내기(export:meal-story)가 이 이름으로 만들 자리를 알려 준다.
 */
export const mealStoryPosterName = (story: Pick<MealStoryType, 'look' | 'topic' | 'scenes'>): string => {
  const cover = story.scenes.find((s) => s.type === 'cover');
  const icons = story.scenes.flatMap((s) =>
    s.type === 'ingredients' || s.type === 'list' ? s.items.map((i) => i.icon) : s.type === 'lineup' ? s.rows.map((r) => r.icon) : s.type === 'step' ? [s.icon] : [],
  );
  const drawn: unknown[] = [POSTER_VERSION, story.look, story.topic?.nutrient ?? null, cover?.type === 'cover' ? [cover.kicker, cover.title] : null, icons];
  // 노선도의 그림 표지는 첫 따라가기 장면의 길(정류장 이름·쌓인 값·기준)을 작게 그린다 — 그 값이 바뀌면 다시 만든다.
  // 따라가기가 없는 편은 아무것도 더하지 않는다(앞서 만든 그림 표지의 이름이 바뀌지 않게).
  const journey = story.scenes.find((s) => s.type === 'journey');
  if (journey?.type === 'journey') drawn.push([journey.limit.figure.value, journey.stops.map((st) => [st.label, st.total])]);
  // 밥상의 그림 표지는 첫 한 상 장면의 그릇(모습·값)을 그린다 — 같은 까닭으로 한 상이 있는 편에만 더한다.
  const spread = story.scenes.find((s) => s.type === 'spread');
  if (spread?.type === 'spread') drawn.push(spread.dishes.map((d) => [d.kind, d.figure.value]));
  // 도트 블록의 그림 표지는 첫 칸 채우기 장면의 블록(항목마다의 칸 수)을 쌓아 그린다.
  const board = story.scenes.find((s) => s.type === 'board');
  if (board?.type === 'board') drawn.push([board.cells, board.items.map((it) => it.cells)]);
  // 바다의 그림 표지는 깊이 내려가기 장면의 음식 몇을 제 깊이(기준 대비 %)에, 기준선을 그 값과 함께 그린다.
  const dive = story.scenes.find((s) => s.type === 'dive');
  if (dive?.type === 'dive') drawn.push([dive.limit.label, dive.limit.figure.value, dive.items.map((it) => [it.creature, it.percent])]);
  // 냉장고의 그림 표지는 바꿔 보기의 앞 세 자리를 '레시피 재료 ⇄ 대신 넣을 첫째 것' 자석으로 그린다(웹 fridgeLayout 의 posterSwaps 와 같게).
  const swap = story.scenes.find((s) => s.type === 'swap');
  if (swap?.type === 'swap') drawn.push(swap.slots.slice(0, 3).map((s) => s.options.slice(0, 2).map((o) => [o.item, o.label])));
  const balance = story.scenes.find((s) => s.type === 'balance');
  // 표지의 접시 두 개는 음식 그림과 균형점의 g에 따라 담긴 양이 달라진다.
  if (balance?.type === 'balance') drawn.push([balance.reference, balance.options[0]].map((f) => [f?.icon, f?.matchG]));
  return `poster-${createHash('sha1').update(JSON.stringify(drawn)).digest('hex').slice(0, 8)}.jpg`;
};

/** 단위대로 반올림 — mg·kcal·% 는 정수, g 은 10 미만이면 소수 한 자리. */
export const roundForUnit = (value: number, unit: string): number => {
  if (unit === 'g') return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return Math.round(value);
};

export const formatAmount = (value: number, unit: string): string =>
  `${roundForUnit(value, unit).toLocaleString('ko-KR')}${unit}`;

/** 원고가 sources 에 적지 않아도 서버가 값에 붙이는 출처. */
export const MEAL_STORY_BUILTIN_SOURCES: Readonly<Record<string, string>> = {
  'kdri-2020': '2020 한국인 영양소 섭취기준(보건복지부·한국영양학회)',
  'mfds-raw': '식약처 전국통합식품영양성분정보(원재료성식품) 표준데이터 — 공공데이터포털 15100065',
  'mfds-processed': '식약처 전국통합식품영양성분정보(가공식품) 표준데이터 — 공공데이터포털 15100066',
  'mfds-processed-full': '식약처 식품영양성분 데이터베이스 가공식품 전체판 — 제품에 표시된 값을 모은 것(식품안전나라 내려받기)',
  // 외식(분석함량)과 가정식(분석 함량) 행을 함께 쓴다 — 어느 쪽인지는 식품마다의 출처 글(점검 출력)에 있다.
  'mfds-dish': '식약처 전국통합식품영양성분정보(음식) 표준데이터 — 식당·집 음식을 분석한 한 그릇, 공공데이터포털 15100070',
  // 환산 비율의 근거일 뿐 — 기준값은 섭취기준(kdri-2020)을 쓴다(WHO 의 권고량을 기준으로 섞지 않는다).
  'who-sodium-2012': '나트륨을 소금으로 환산(소금 5g = 나트륨 2g, 소금 1g = 나트륨 400mg) — WHO 나트륨 섭취 지침(2012)',
};

/**
 * 나트륨 → 소금 — 소금(염화나트륨)의 약 40%가 나트륨이라 나트륨 × 2.5 로 어림한다(WHO 지침이 나트륨 2g = 소금 5g 으로 쓴다).
 * 화면이 숫자를 지어내지 않게 서버가 환산하고 출처를 붙인다. per = 소금 1g 에 든 나트륨 mg(나누기라 2,300 ÷ 400 처럼 딱 떨어진다).
 */
export const SODIUM_TO_SALT = { label: '소금', unit: 'g', per: 400, source: 'who-sodium-2012' } as const;

/**
 * '약 N분의 1' — 작은 값이 큰 값의 몇 분의 1 인지. N 은 2 이상의 정수로 어림하고, 실제 비와 15% 넘게 벗어나면 말하지 않는다
 * (2.5배를 '3분의 1'이라 하지 않는다).
 */
export const fractionOf = (small: number, large: number): number | null => {
  if (!(small > 0) || !(large > 0) || large < small) return null;
  const ratio = large / small;
  const n = Math.round(ratio);
  return n >= 2 && Math.abs(ratio - n) / ratio <= 0.15 ? n : null;
};

const KDRI_KIND: Readonly<Record<Exclude<MealStoryKdriKey, 'sugar'>, { kind: 'cdrr' | 'ai' | 'rni'; basis: string; unit: 'mg' | 'g' }>> = {
  // 나트륨은 '이보다 적게'(만성질환위험감소섭취량), 칼륨·식이섬유는 '이만큼'(충분섭취량), 칼슘은 권장섭취량. basis 의 '성인' 자리에
  // 성별이 들어간다.
  sodium: { kind: 'cdrr', basis: '성인 하루 기준(이보다 적게)', unit: 'mg' },
  potassium: { kind: 'ai', basis: '성인 하루 충분섭취량', unit: 'mg' },
  fiber: { kind: 'ai', basis: '성인 하루 충분섭취량', unit: 'g' },
  calcium: { kind: 'rni', basis: '성인 하루 권장섭취량', unit: 'mg' },
  // 비타민 C 는 성인 남녀·나이가 모두 같다(100mg) — 덧말이 없다.
  vitaminC: { kind: 'rni', basis: '성인 하루 권장섭취량', unit: 'mg' },
  // 단백질은 남녀가 다르다(19~29세 남 65g·여 55g) — 식이섬유처럼 성별을 골라 숫자 둘로 보인다.
  protein: { kind: 'rni', basis: '성인 하루 권장섭취량', unit: 'g' },
};

/**
 * 당류 — 2020 섭취기준은 그램이 아니라 에너지 비율이다: 총당류는 총 에너지의 10~20%, 그 가운데 식품을 만들 때 넣는 당(첨가당)은
 * 10% 이내. 숫자로 보이려고 식품 표시가 쓰는 하루 2,000kcal 로 환산한다(2,000 × 10% ÷ 4kcal/g = 50g) — 기준 글에 그 가정을
 * 밝힌다. 성별·나이로 가르지 않는다(에너지를 더 쓰는 사람은 그만큼 많다).
 */
const ADDED_SUGAR = { energyKcal: 2000, share: 0.1, kcalPerG: 4 } as const;
const addedSugarFigure = (): { value: number; unit: string; basis: string; detail: string } => ({
  value: (ADDED_SUGAR.energyKcal * ADDED_SUGAR.share) / ADDED_SUGAR.kcalPerG,
  unit: 'g',
  basis: '넣은 당(첨가당) 하루 기준(이보다 적게)',
  detail: `하루 ${ADDED_SUGAR.energyKcal.toLocaleString('ko-KR')}kcal 일 때 · 에너지의 ${ADDED_SUGAR.share * 100}% 이내`,
});

const SEX_LABEL = { male: '남자', female: '여자' } as const;

const AGE_LABEL: Readonly<Record<KdriAgeGroup, string>> = {
  '12-14': '12~14세',
  '15-18': '15~18세',
  '19-29': '19~29세',
  '30-49': '30~49세',
  '50-64': '50~64세',
  '65-74': '65~74세',
  '75+': '75세 이상',
};

const ADULT_GROUPS: readonly KdriAgeGroup[] = KDRI_AGE_GROUPS.filter((g) => g !== '12-14' && g !== '15-18');

/** 나이 구간의 시작 나이('50-64' → 50, '75+' → 75). */
const startAge = (g: KdriAgeGroup): string => g.replace(/[-+].*$/, '');
/** 나이 구간의 끝 나이('50-64' → 64). 끝이 없는 구간('75+')은 null. */
const endAge = (g: KdriAgeGroup): string | null => (g.includes('-') ? g.slice(g.indexOf('-') + 1) : null);

/**
 * 성인 나이 구간 가운데 기본(19~29세)과 값이 다른 것 — 값이 같은 이어진 구간은 하나로 묶는다('65~74세 700mg · 75세 이상
 * 700mg' 이 아니라 '65세 이상 700mg'). 덧말 한 줄이 짧아야 영상 쪽지에 들어간다.
 */
const ageNotes = (valueAt: (g: KdriAgeGroup) => number | undefined, base: number | null, unit: string): string[] => {
  const runs: { from: KdriAgeGroup; to: KdriAgeGroup; value: number }[] = [];
  let open = false;
  for (const g of ADULT_GROUPS) {
    const v = g === '19-29' ? undefined : valueAt(g);
    if (v === undefined || v === base) {
      open = false;
      continue;
    }
    const last = runs[runs.length - 1];
    if (open && last && last.value === v) last.to = g;
    else runs.push({ from: g, to: g, value: v });
    open = true;
  }
  return runs.map((r) => {
    const end = endAge(r.to);
    const label = r.from === r.to ? AGE_LABEL[r.from] : end === null ? `${startAge(r.from)}세 이상` : `${startAge(r.from)}~${end}세`;
    return `${label} ${formatAmount(r.value, unit)}`;
  });
};

/**
 * 섭취기준 하나 — 성인(19~29세) 값과, 성인 안에서 값이 다른 나이·성별을 덧말로. 성별이 다르면 낮은 쪽이 아니라
 * 둘을 함께 밝힌다(19~29세 남녀가 다르면 basis 를 '성인 남자 …'로 쓰고 덧말에 여자 값).
 * sex 를 주면 그 성별의 값만 — 남녀 값이 크게 다른 기준(식이섬유 30g·20g)을 숫자 둘로 나란히 보일 때 쓴다. basis 가
 * '성인 여자 …'가 되고 덧말은 그 성별 안의 나이 차이만 담는다.
 */
export const kdriFigure = (
  nutrient: MealStoryKdriKey,
  sex?: 'male' | 'female',
): { value: number | null; unit: string; basis: string; detail: string | null } => {
  if (nutrient === 'sugar') return addedSugarFigure();
  const { kind, basis, unit } = KDRI_KIND[nutrient];
  const at = (s: 'male' | 'female', g: KdriAgeGroup) => nutrientReference(nutrient as KdriNutrient, s, g)[kind];
  if (sex) {
    const own = at(sex, '19-29') ?? null;
    const ages = ageNotes((g) => at(sex, g), own, unit);
    return {
      value: own,
      unit,
      basis: basis.replace('성인', `성인 ${SEX_LABEL[sex]}`),
      detail: ages.length > 0 ? ages.join(' · ') : null,
    };
  }
  const base = at('male', '19-29') ?? null;
  const notes: string[] = [];
  const femaleBase = at('female', '19-29');
  if (femaleBase !== undefined && femaleBase !== base) notes.push(`여자 ${formatAmount(femaleBase, unit)}`);
  for (const g of ADULT_GROUPS) {
    if (g === '19-29') continue;
    const m = at('male', g);
    const f = at('female', g);
    if (m === base && (f === femaleBase || f === undefined)) continue;
    if (m !== undefined && m === f) notes.push(`${AGE_LABEL[g]} ${formatAmount(m, unit)}`);
    else {
      if (m !== undefined && m !== base) notes.push(`${AGE_LABEL[g]} 남자 ${formatAmount(m, unit)}`);
      if (f !== undefined && f !== femaleBase) notes.push(`${AGE_LABEL[g]} 여자 ${formatAmount(f, unit)}`);
    }
  }
  // 남녀 값이 다르면 앞의 숫자가 누구 값인지 basis 가 밝힌다.
  const sexed = femaleBase !== undefined && femaleBase !== base;
  return {
    value: base,
    unit,
    basis: sexed ? basis.replace('성인', `성인 ${SEX_LABEL.male}`) : basis,
    detail: notes.length > 0 ? notes.join(' · ') : null,
  };
};

/** 영양 탭과 같은 주의 문구. */
export const cautionText = (key: MealStoryCautionKey): string =>
  NUTRIENT_DEFS.find((d) => d.key === key)?.caution ?? '';

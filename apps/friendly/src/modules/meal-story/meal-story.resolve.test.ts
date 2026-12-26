import { describe, expect, it } from 'vitest';
import type { MealStorySceneType } from '@repo/api-contract';
import { checkMealStory, kickerClashWarnings } from './meal-story.check.js';
import { buildMealStoryFoods, dishProblem, foodDbsOf, foodRowsFromCsv, missingFoodFiles, type FoodRow } from './meal-story.foods.js';
import { fractionOf, kdriFigure, mealStoryPosterName } from './meal-story.defs.js';
import { resolveMealStory } from './meal-story.resolve.js';
import {
  MealStoryScript,
  type MealStoryFoodsFileType,
  type MealStoryPer100Type,
  type MealStoryScriptType,
} from './meal-story.script.js';
import type { LoadedMealStory } from './meal-story.store.js';

// 원고 → 화면 스토리: 숫자는 가리킴에서 계산하고(섭취기준·식품 100g당·레시피 합계·내 기록), 못 푼 가리킴은 issues 로.

const base = (over: Partial<MealStoryScriptType> = {}): MealStoryScriptType =>
  MealStoryScript.parse({
    slug: 'test-story',
    status: 'draft',
    title: '시험 스토리',
    summary: '시험용 요약',
    publishedAt: '2026-11-09',
    reviewedAt: null,
    sources: [{ id: 'my-book', label: '시험 출처' }],
    foods: [
      { id: 'noodle', label: '국수', ref: { db: 'raw', code: 'R101-000000001-0000' } },
      { id: 'sauce', label: '소스', ref: { db: 'processed', code: 'P113-000000001-0000' } },
      { id: 'herb', label: '허브', manual: { per100: { kcal: 30, sodiumMg: null }, source: 'my-book' } },
    ],
    recipe: {
      name: '시험 국수',
      servings: 2,
      dishType: 'noodle',
      ingredients: [
        { food: 'noodle', grams: 200, label: '국수 200g' },
        { food: 'sauce', grams: 100, label: '소스', part: 'sauce' },
        { food: 'herb', grams: 10, label: '허브 조금', part: 'sauce' },
      ],
      steps: [{ text: '삶는다', image: 'step-1.jpg' }, { text: '버무린다' }],
    },
    scenes: [
      { type: 'cover', kicker: '시험', title: '시험 표지' },
      {
        type: 'stat',
        title: '기준',
        figures: [
          { label: '성인 기준', value: { kdri: 'sodium' } },
          { label: '내 평균', value: { my: 'sodium' } },
        ],
      },
      {
        type: 'bars',
        title: '비교',
        bars: [
          { label: '소스 150g', value: { food: 'sauce', nutrient: 'sodiumMg', grams: 150 } },
          { label: '직접', value: { recipe: 'sodiumMg', part: 'sauce' }, aside: { recipe: 'kcal', part: 'sauce' } },
        ],
      },
      { type: 'step', step: 1 },
      { type: 'nutrition', title: '영양', nutrients: ['kcal', 'sodiumMg'], cautions: ['potassium'] },
      { type: 'outro', title: '끝', actions: ['record', 'share'] },
    ],
    ...over,
  });

const foods: MealStoryFoodsFileType = {
  generatedBy: 'build:meal-stories',
  foods: {
    noodle: { per100: { kcal: 350, sodiumMg: 5 }, basis: '100g', provenance: '원재료 R101', source: 'mfds-raw' },
    sauce: { per100: { kcal: 70, sodiumMg: 600 }, basis: '100g', provenance: '가공 P113', source: 'mfds-processed' },
  },
};

const images = new Set(['step-1.jpg']);
const imageUrl = (f: string) => (images.has(f) ? `/img/${f}` : null);

const sceneOf = <T extends MealStorySceneType['type']>(scenes: MealStorySceneType[], type: T) =>
  scenes.find((s) => s.type === type) as Extract<MealStorySceneType, { type: T }>;

describe('resolveMealStory', () => {
  it('저울은 빠진 단백질·열량이나 ml 기준을 0g으로 읽지 않고, 중복 음식과 그림체 오류를 막는다', () => {
    const ref = { food: 'noodle', short: '달걀', icon: 'egg', grams: 50, servingG: 50, dishType: 'other' } as const;
    const alt = { food: 'sauce', short: '두부', icon: 'tofu', servingG: 50, dishType: 'other' } as const;
    const script = base({ recipe: undefined, scenes: [
      { type: 'cover', title: '저울', kicker: '시험' },
      { type: 'balance', title: '시험', basis: '시험', reference: ref, options: [alt, alt], note: '시험' },
      { type: 'outro', title: '끝', actions: ['log'] },
    ] });
    const partial = resolveMealStory(script, foods, imageUrl);
    expect(sceneOf(partial.story.scenes,'balance')).toMatchObject({reference:null,options:[]});
    expect(partial.issues.join(' ')).toContain('두 번');
    const invalid = resolveMealStory(script, { ...foods, foods: {
      noodle: { ...foods.foods.noodle!, per100: { proteinG: 13, kcal: 145 } },
      sauce: { ...foods.foods.sauce!, basis:'100ml', per100:{ proteinG: 3, kcal: 60 } },
    } }, imageUrl);
    expect(sceneOf(invalid.story.scenes, 'balance').options).toEqual([]);
    expect(checkMealStory({ ...invalid, script, dir: '/x' }).errors.join(' ')).toContain("그림체 'paper'");
  });
  it('섭취기준 — 성인 값과 나이별로 다른 값을 덧말로(나트륨 2,300mg · 65~74세 2,100 · 75세 이상 1,700)', () => {
    const { story } = resolveMealStory(base(), foods, imageUrl);
    const stat = sceneOf(story.scenes, 'stat');
    expect(stat.figures[0]!.figure).toMatchObject({
      value: 2300,
      unit: 'mg',
      detail: '65~74세 2,100mg · 75세 이상 1,700mg',
      // 나트륨 숫자는 소금으로도 — 서버가 환산하고(÷ 400) 출처를 붙인다.
      sources: ['kdri-2020', 'who-sodium-2012'],
      my: null,
      equivalent: { label: '소금', value: 5.8, unit: 'g', per: 400 },
    });
    // 내 기록은 서버가 모른다 — 화면이 통계로 채우고, 소금 환산도 같은 per 로 나눈다(값은 null).
    expect(stat.figures[1]!.figure).toMatchObject({
      value: null,
      my: 'sodium',
      basis: '내 최근 2주 하루 평균',
      sources: ['who-sodium-2012'],
      equivalent: { label: '소금', value: null, unit: 'g', per: 400 },
    });
  });

  it('남녀 값이 다른 기준(식이섬유) — 성별을 고르면 그 값과 그 성별 안의 나이 차이만, 안 고르면 남자 값에 여자 값을 덧말로', () => {
    expect(kdriFigure('fiber', 'male')).toEqual({
      value: 30,
      unit: 'g',
      basis: '성인 남자 하루 충분섭취량',
      // 값이 같은 이어진 나이는 하나로 묶는다(영상 쪽지 한 줄에 들어가게).
      detail: '65세 이상 25g',
    });
    expect(kdriFigure('fiber', 'female')).toEqual({ value: 20, unit: 'g', basis: '성인 여자 하루 충분섭취량', detail: null });
    // 성별을 고르지 않으면 앞의 숫자가 남자 값임을 basis 가 밝히고, 여자 값과 나이 차이를 덧말에 모은다.
    const both = kdriFigure('fiber');
    expect(both).toMatchObject({ value: 30, basis: '성인 남자 하루 충분섭취량' });
    expect(both.detail).toContain('여자 20g');
    expect(both.detail).toContain('65~74세 남자 25g');
    // 남녀 값이 같은 기준(나트륨)은 그대로 '성인'.
    expect(kdriFigure('sodium').basis).toBe('성인 하루 기준(이보다 적게)');

    const { story, issues } = resolveMealStory(
      base({
        scenes: [
          { type: 'cover', kicker: '시험', title: '시험 표지' },
          {
            type: 'stat',
            title: '기준',
            figures: [
              { label: '남자', value: { kdri: 'fiber', sex: 'male' } },
              { label: '여자', value: { kdri: 'fiber', sex: 'female' } },
              { label: '내 평균', value: { my: 'fiber' } },
            ],
          },
          { type: 'nutrition', title: '영양', nutrients: ['kcal', 'sodiumMg'], cautions: ['fiber'] },
          { type: 'outro', title: '끝', actions: ['share'] },
        ],
      }),
      foods,
      imageUrl,
    );
    expect(issues).toEqual([]);
    const stat = sceneOf(story.scenes, 'stat');
    expect(stat.figures.map((f) => [f.figure.value, f.figure.unit, f.figure.my])).toEqual([
      [30, 'g', null],
      [20, 'g', null],
      [null, '', 'fiber'],
    ]);
    // 식이섬유 숫자에는 소금 환산이 없다(나트륨만).
    expect(stat.figures.every((f) => f.figure.equivalent === null)).toBe(true);
    expect(stat.figures[0]!.figure.sources).toEqual(['kdri-2020']);
    // 주의 문구는 영양 탭과 같은 글(식이섬유 — 갑자기 늘리면 가스).
    expect(sceneOf(story.scenes, 'nutrition').cautions[0]).toContain('천천히 늘리세요');
  });

  it('칼슘 — 기준은 권장섭취량(남 800·여 700, 이어진 나이는 묶어서), 영양정보 장면이 가리키면 레시피 표에도 그 줄이 붙는다', () => {
    expect(kdriFigure('calcium', 'male')).toEqual({
      value: 800,
      unit: 'mg',
      basis: '성인 남자 하루 권장섭취량',
      detail: '50~64세 750mg · 65세 이상 700mg',
    });
    expect(kdriFigure('calcium', 'female')).toEqual({
      value: 700,
      unit: 'mg',
      basis: '성인 여자 하루 권장섭취량',
      detail: '50세 이상 800mg',
    });

    const withCalcium: MealStoryFoodsFileType = {
      generatedBy: 'build:meal-stories',
      foods: {
        noodle: { per100: { kcal: 350, sodiumMg: 5, calciumMg: 20 }, basis: '100g', provenance: '원재료 R101', source: 'mfds-raw' },
        sauce: { per100: { kcal: 70, sodiumMg: 600, calciumMg: 100 }, basis: '100g', provenance: '가공 P113', source: 'mfds-processed' },
      },
    };
    const script = (nutrients: string[]) =>
      base({
        scenes: [
          { type: 'cover', kicker: '시험', title: '시험 표지' },
          { type: 'nutrition', title: '영양', nutrients, cautions: ['calcium'] },
          { type: 'outro', title: '끝', actions: ['share'] },
        ],
      } as Partial<MealStoryScriptType>);
    const { story } = resolveMealStory(script(['kcal', 'calciumMg']), withCalcium, imageUrl);
    const scene = sceneOf(story.scenes, 'nutrition');
    // 국수 200g × 20 + 소스 100g × 100 = 140mg, 2인분이라 70mg(값을 모르는 허브는 빼고 덧말로).
    expect(scene.rows.map((r) => [r.key, r.figure.value, r.figure.unit])).toEqual([
      ['kcal', 387, 'kcal'],
      ['calciumMg', 70, 'mg'],
    ]);
    expect(scene.cautions[0]).toContain('나눠 먹는 편이');
    // 레시피 전체 보기의 표 — 늘 보이는 줄 뒤에 칼슘 줄.
    expect(story.recipe?.nutrition.map((r) => r.key).slice(-2)).toEqual(['potassiumMg', 'calciumMg']);
    // 영양정보 장면이 칼슘을 가리키지 않는 편은 표가 그대로다.
    const plain = resolveMealStory(script(['kcal', 'sodiumMg']), withCalcium, imageUrl).story;
    expect(plain.recipe?.nutrition.map((r) => r.key)).not.toContain('calciumMg');
  });

  it('비타민 C — 성인은 남녀·나이가 같아 덧말이 없고(100mg), 영양정보 장면이 가리키면 레시피 표에 그 줄이 붙는다', () => {
    expect(kdriFigure('vitaminC')).toEqual({ value: 100, unit: 'mg', basis: '성인 하루 권장섭취량', detail: null });
    expect(kdriFigure('vitaminC', 'female')).toMatchObject({ value: 100, detail: null });
    const withC: MealStoryFoodsFileType = {
      generatedBy: 'build:meal-stories',
      foods: {
        noodle: { per100: { kcal: 350, sodiumMg: 5, vitaminCMg: 0 }, basis: '100g', provenance: '원재료 R101', source: 'mfds-raw' },
        sauce: { per100: { kcal: 70, sodiumMg: 600, vitaminCMg: 110.6 }, basis: '100g', provenance: '가공 P113', source: 'mfds-processed' },
      },
    };
    const { story } = resolveMealStory(
      base({
        scenes: [
          { type: 'cover', kicker: '시험', title: '시험 표지' },
          { type: 'nutrition', title: '영양', nutrients: ['kcal', 'vitaminCMg'] },
          { type: 'outro', title: '끝', actions: ['share'] },
        ],
      } as Partial<MealStoryScriptType>),
      withC,
      imageUrl,
    );
    // 소스 100g × 110.6 = 110.6mg, 2인분이라 55.3 → mg 은 정수로.
    expect(sceneOf(story.scenes, 'nutrition').rows.map((r) => [r.key, r.label, r.figure.value])).toEqual([
      ['kcal', '열량', 387],
      ['vitaminCMg', '비타민 C', 55],
    ]);
    expect(story.recipe?.nutrition.map((r) => r.key).slice(-1)).toEqual(['vitaminCMg']);
  });

  it('막대 둘 — 작은 쪽이 큰 쪽의 약 N분의 1(어림이 15% 넘게 벗어나면 말하지 않는다), 큰 숫자 장면 밖의 숫자에는 소금 환산이 없다', () => {
    const { story } = resolveMealStory(base(), foods, imageUrl);
    const bars = sceneOf(story.scenes, 'bars');
    // 소스 150g 900mg · 직접 300mg → 둘째 막대가 첫째의 3분의 1.
    expect(bars.fraction).toEqual({ bar: 1, denominator: 3, multiple: false });
    // 강조한 막대가 큰 쪽이면 그 막대에 '약 N배' — 기준 막대에 'N분의 1'을 붙이면 거꾸로 읽힌다(한 접시가 권장량의 2배).
    const flipped = (highlight: [boolean, boolean]) =>
      sceneOf(
        resolveMealStory(
          base({
            scenes: [
              { type: 'cover', kicker: '시험', title: '시험 표지' },
              {
                type: 'bars',
                title: '비교',
                bars: [
                  { label: '소스 150g', value: { food: 'sauce', nutrient: 'sodiumMg', grams: 150 }, highlight: highlight[0] },
                  { label: '직접', value: { recipe: 'sodiumMg', part: 'sauce' }, highlight: highlight[1] },
                ],
              },
              { type: 'outro', title: '끝', actions: ['share'] },
            ],
          } as Partial<MealStoryScriptType>),
          foods,
          imageUrl,
        ).story.scenes,
        'bars',
      ).fraction;
    expect(flipped([true, false])).toEqual({ bar: 0, denominator: 3, multiple: true });
    expect(flipped([false, true])).toEqual({ bar: 1, denominator: 3, multiple: false });
    // 둘 다 강조했거나 아무것도 강조하지 않았으면 예전대로 작은 쪽에.
    expect(flipped([true, true])).toEqual({ bar: 1, denominator: 3, multiple: false });
    expect(bars.bars[0]!.figure.equivalent).toBeNull();
    expect(fractionOf(97, 953)).toBe(10);
    expect(fractionOf(100, 230)).toBe(2);
    // 2.4배·2.5배는 '2분의 1'도 '3분의 1'도 아니다.
    expect(fractionOf(100, 240)).toBeNull();
    expect(fractionOf(100, 250)).toBeNull();
    expect(fractionOf(100, 150)).toBeNull();
    expect(fractionOf(100, 100)).toBeNull();
    expect(fractionOf(0, 100)).toBeNull();
  });

  it('줄 세우기 — 줄마다 값을 계산하고 잣대·옆 글·소품·강조를 그대로 싣는다(못 푼 줄은 값 없이 issues). 주제는 열량도 된다', () => {
    const script = base({
      topic: { nutrient: 'kcal', direction: 'reduce' },
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'lineup',
          title: '면끼리',
          basis: '삶은 면 100g',
          rows: [
            { label: '국수', value: { food: 'noodle', nutrient: 'kcal', grams: 100 }, icon: 'somen', highlight: true },
            { label: '소스', sub: '한 병 150g', value: { food: 'sauce', nutrient: 'kcal', grams: 150 } },
            { label: '허브', value: { food: 'herb', nutrient: 'kcal', grams: 10 } },
            { label: '없는 것', value: { food: 'ghost', nutrient: 'kcal', grams: 10 } },
          ],
          note: '덧말',
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const { story, listItem, issues } = resolveMealStory(script, foods, imageUrl);
    expect(story.topic).toEqual({ nutrient: 'kcal', direction: 'reduce' });
    expect(listItem.topic).toEqual({ nutrient: 'kcal', direction: 'reduce' });
    // 목록 카드의 이름은 표지의 머리말 — 주제 이름(열량 줄이기)이 같은 편끼리도 구분된다.
    expect(listItem.kicker).toBe('시험');
    const noCover = base({ scenes: [{ type: 'list', title: '방법', items: [{ title: '하나' }, { title: '둘' }] }, { type: 'step', step: 1 }, { type: 'outro', title: '끝', actions: ['share'] }] });
    expect(resolveMealStory(noCover, foods, imageUrl).listItem.kicker).toBeNull();
    const lineup = sceneOf(story.scenes, 'lineup');
    expect(lineup.basis).toBe('삶은 면 100g');
    expect(lineup.note).toBe('덧말');
    expect(lineup.rows.map((r) => [r.label, r.sub, r.figure.value, r.figure.unit, r.icon, r.highlight])).toEqual([
      ['국수', null, 350, 'kcal', 'somen', true],
      ['소스', '한 병 150g', 105, 'kcal', null, false],
      ['허브', null, 3, 'kcal', null, false],
      ['없는 것', null, null, 'kcal', null, false],
    ]);
    expect(lineup.rows[0]!.figure).toMatchObject({ basis: '국수 100g', sources: ['mfds-raw'] });
    expect(issues).toEqual(["장면 2(lineup) 줄 4: 식품 'ghost' 가 foods 에 없다"]);
    // 줄은 넷에서 일곱 — 셋 이하는 막대(bars)로 쓴다.
    expect(() =>
      base({
        scenes: [
          { type: 'cover', kicker: '시험', title: '시험 표지' },
          { type: 'lineup', title: '면', rows: [{ label: '국수', value: { food: 'noodle', nutrient: 'kcal', grams: 100 } }] },
          { type: 'outro', title: '끝', actions: ['share'] },
        ],
      }),
    ).toThrow();
  });

  it('식품 값은 100g당 × 그램, 레시피 값은 인분으로 나눈 합계(묶음만 따로) — 값을 모르는 재료는 빼고 덧말로 밝힌다', () => {
    const { story, issues } = resolveMealStory(base(), foods, imageUrl);
    const bars = sceneOf(story.scenes, 'bars');
    expect(bars.bars[0]!.figure).toMatchObject({ value: 900, unit: 'mg', basis: '소스 150g', sources: ['mfds-processed'] });
    // 소스 100g(600mg) + 허브(나트륨 모름) → 2인분 → 300mg.
    expect(bars.bars[1]!.figure).toMatchObject({ value: 300, detail: '값을 모르는 재료(허브 조금)는 빼고 셌어요' });
    // 옆 값(열량) — 소스 70 + 허브 3 = 73kcal → 2인분 36.5 → 37.
    expect(bars.bars[1]!.aside).toMatchObject({ label: '열량', figure: { value: 37, unit: 'kcal' } });
    const nutrition = sceneOf(story.scenes, 'nutrition');
    // 전체 열량 (700 + 70 + 3) / 2 = 386.5 → 387, 나트륨 (10 + 600) / 2 = 305.
    expect(nutrition.rows.map((r) => [r.key, r.figure.value])).toEqual([
      ['kcal', 387],
      ['sodiumMg', 305],
    ]);
    expect(nutrition.cautions[0]).toContain('칼륨');
    expect(issues).toEqual([]);
  });

  it('출처 — 원고가 적은 것 뒤에 값에 쓰인 기본 출처, 사진은 있는 것만 주소', () => {
    const { story } = resolveMealStory(base(), foods, imageUrl);
    expect(story.sources.map((s) => s.id)).toEqual(['my-book', 'kdri-2020', 'who-sodium-2012', 'mfds-processed', 'mfds-raw']);
    expect(sceneOf(story.scenes, 'step')).toMatchObject({ number: 1, total: 2, text: '삶는다', image: '/img/step-1.jpg' });
    expect(story.recipe?.steps[1]?.image).toBeNull();
  });

  it('섞은 값은 식품마다 100g당 × 그램의 합 — 묶음 중 일부 제품만 적은 영양소는 덧말로, 하나라도 모르면 합을 내지 않는다', () => {
    const half = [
      { food: 'noodle', grams: 40 },
      { food: 'wheat', grams: 40 },
    ];
    const script = base({
      foods: [
        { id: 'noodle', label: '국수', ref: { db: 'raw', code: 'R101-000000001-0000' } },
        { id: 'sauce', label: '소스', ref: { db: 'processed', code: 'P113-000000001-0000' } },
        { id: 'herb', label: '허브', manual: { per100: { kcal: 30, sodiumMg: null }, source: 'my-book' } },
        { id: 'wheat', label: '통밀국수', group: { db: 'processed', all: ['통밀'] } },
      ],
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'bars',
          title: '섞기',
          bars: [
            { label: '반반', value: { foods: half, nutrient: 'fiberG' }, aside: { foods: half, nutrient: 'kcal' } },
            { label: '통밀', value: { food: 'wheat', nutrient: 'fiberG', grams: 80 }, highlight: true },
            {
              label: '모름',
              value: {
                foods: [
                  { food: 'noodle', grams: 40 },
                  { food: 'herb', grams: 40 },
                ],
                nutrient: 'sodiumMg',
              },
            },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const file: MealStoryFoodsFileType = {
      generatedBy: 'build:meal-stories',
      foods: {
        ...foods.foods,
        noodle: { per100: { kcal: 350, sodiumMg: 5, fiberG: 2.5 }, basis: '100g', provenance: '원재료 R101', source: 'mfds-raw' },
        wheat: {
          per100: { kcal: 325, fiberG: 8 },
          basis: '100g',
          provenance: "가공 '통밀' 제품 17개의 중앙값",
          source: 'mfds-processed',
          matched: { count: 17, names: ['통밀국수'], counts: { fiberG: 4 } },
        },
      },
    };
    const { story, issues } = resolveMealStory(script, file, imageUrl);
    const bars = sceneOf(story.scenes, 'bars');
    const partial = '통밀국수의 식이섬유 값은 표시한 제품 4개의 중앙값이에요';
    // 식이섬유 2.5×0.4 + 8×0.4 = 4.2g, 열량 140 + 130 = 270kcal(열량은 모든 제품이 적어 덧말 없음).
    expect(bars.bars[0]!.figure).toMatchObject({
      value: 4.2,
      unit: 'g',
      basis: '국수 40g + 통밀국수 40g',
      detail: partial,
      sources: ['mfds-raw', 'mfds-processed'],
    });
    expect(bars.bars[0]!.aside).toMatchObject({ label: '열량', figure: { value: 270, unit: 'kcal', detail: null } });
    expect(bars.bars[1]!.figure).toMatchObject({ value: 6.4, basis: '통밀국수 80g', detail: partial });
    expect(bars.bars[2]!.figure).toMatchObject({ value: null, basis: '국수 40g + 허브 40g', sources: [] });
    expect(issues).toEqual(['장면 2(bars) 막대 3: 허브 의 나트륨 값이 없다']);
    // 막대가 셋이면 '약 N분의 1'은 없다.
    expect(bars.fraction).toBeNull();
  });

  it('못 푼 가리킴은 issues — 없는 출처·단계·사진, foods.json 에 없는 식품', () => {
    const script = base({
      cover: 'cover.jpg',
      scenes: [
        { type: 'cover', kicker: '시험', title: '표지' },
        { type: 'stat', title: '값', figures: [{ label: '고정값', value: { value: 10, unit: 'g', source: 'nope' } }] },
        { type: 'step', step: 5 },
      ],
    });
    const { issues } = resolveMealStory(script, { generatedBy: 'build:meal-stories', foods: {} }, imageUrl);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("출처 'nope'"),
        expect.stringContaining('5단계가 없다'),
        expect.stringContaining("사진 'cover.jpg'"),
        expect.stringContaining('noodle: foods.json 에 값이 없다'),
      ]),
    );
  });
});

describe('따라가기(journey)', () => {
  const limit = { label: '하루 기준', value: { value: 1000, unit: 'mg', source: 'my-book' } } as const;
  const sodium = (grams: number) => ({ food: 'sauce', nutrient: 'sodiumMg', grams }) as const;
  /** 따라가기 장면만 든 원고(레시피 없음, 노선도). */
  const days = (journeys: MealStoryScriptType['scenes'], over: Partial<MealStoryScriptType> = {}) =>
    base({
      look: 'route',
      cover: 'step-1.jpg',
      recipe: undefined,
      scenes: [{ type: 'cover', kicker: '시험', title: '시험 표지' }, ...journeys, { type: 'outro', title: '끝', actions: ['share'] }],
      ...over,
    });
  const usual: MealStoryScriptType['scenes'][number] = {
    type: 'journey',
    id: 'usual',
    title: '흔한 하루',
    basis: '어느 하루 · 예시',
    limit,
    stops: [
      { label: '아침', time: '08:10', name: '소스 조금', sub: '집에서', value: sodium(80) },
      { label: '점심', name: '소스 많이', value: sodium(150) },
      { label: '저녁', name: '소스 더', value: sodium(100) },
    ],
  };
  const journeys = (scenes: MealStorySceneType[]) => scenes.filter((s): s is Extract<MealStorySceneType, { type: 'journey' }> => s.type === 'journey');

  it('정류장마다 값을 내고 차례로 더한다 — 쌓인 값·기준 대비 %·처음 넘는 곳·약 N배는 서버가 낸다. 옆 글 뒤에 가리킴의 양을 붙인다', () => {
    const { story, issues } = resolveMealStory(days([usual]), foods, imageUrl);
    expect(issues).toEqual([]);
    const [day] = journeys(story.scenes);
    expect(day!.limit).toMatchObject({ label: '하루 기준', figure: { value: 1000, unit: 'mg' } });
    // 소스 100g 에 나트륨 600mg — 80g 480 · 150g 900 · 100g 600.
    expect(day!.stops.map((s) => [s.figure.value, s.total, s.percent])).toEqual([
      [480, 480, 48],
      [900, 1380, 138],
      [600, 1980, 198],
    ]);
    expect(day!.stops.map((s) => [s.label, s.time, s.sub])).toEqual([
      ['아침', '08:10', '집에서 · 80g'],
      ['점심', null, '150g'],
      ['저녁', null, '100g'],
    ]);
    // 1,380 에서 처음 넘고(점심), 끝은 기준의 1.98배 → '약 2배'. 견줄 하루는 없다.
    expect(day).toMatchObject({ crossAt: 1, multiple: 2, versus: null, basis: '어느 하루 · 예시' });
    // 2.4배처럼 정수배로 말할 수 없으면 비운다(막대의 어림과 같은 규칙).
    const odd = resolveMealStory(days([{ ...usual, stops: [usual.stops[0]!, { label: '점심', name: '소스', value: sodium(320) }] }]), foods, imageUrl);
    expect(journeys(odd.story.scenes)[0]).toMatchObject({ crossAt: 1, multiple: null });
    expect(journeys(odd.story.scenes)[0]!.stops[1]).toMatchObject({ total: 2400, percent: 240 });
  });

  it('끝까지 기준 안이면 넘는 곳도 배수도 없다 — 앞선 따라가기 장면의 합계와 견준다(이름으로 가리킨다)', () => {
    const changed: MealStoryScriptType['scenes'][number] = {
      type: 'journey',
      title: '바꾼 하루',
      basis: '다른 하루 · 예시',
      limit,
      stops: [
        { label: '아침', name: '국수', value: { food: 'noodle', nutrient: 'sodiumMg', grams: 200 } },
        { label: '점심', name: '소스', value: sodium(50) },
      ],
      versus: { journey: 'usual', label: '처음 하루' },
    };
    const { story, issues } = resolveMealStory(days([usual, changed]), foods, imageUrl);
    expect(issues).toEqual([]);
    const second = journeys(story.scenes)[1]!;
    expect(second.stops.map((s) => [s.total, s.percent])).toEqual([
      [10, 1],
      [310, 31],
    ]);
    expect(second).toMatchObject({ crossAt: null, multiple: null, versus: { label: '처음 하루', total: 1980 } });
    // 견줄 장면이 뒤에 있거나 없으면 가리킴 오류, 이름이 겹쳐도 오류.
    expect(resolveMealStory(days([changed, usual]), foods, imageUrl).issues).toEqual([expect.stringContaining("견줄 따라가기 장면 'usual' 가 이 장면보다 앞에 없다")]);
    expect(resolveMealStory(days([usual, usual]), foods, imageUrl).issues).toEqual([expect.stringContaining("따라가기 장면의 이름 'usual' 가 겹친다")]);
  });

  it('값을 모르거나 단위가 다른 정류장부터는 쌓인 값을 비운다(반쪽 합을 내지 않는다) — 섭취기준·내 기록은 더할 값이 아니다', () => {
    const broken = resolveMealStory(
      days([
        {
          ...usual,
          stops: [
            { label: '아침', name: '소스', value: sodium(80) },
            { label: '점심', name: '허브', value: { food: 'herb', nutrient: 'sodiumMg', grams: 10 } },
            { label: '저녁', name: '소스', value: sodium(100) },
          ],
        },
      ]),
      foods,
      imageUrl,
    );
    const day = journeys(broken.story.scenes)[0]!;
    expect(day.stops.map((s) => [s.figure.value, s.total, s.percent])).toEqual([
      [480, 480, 48],
      [null, null, null],
      [600, null, null],
    ]);
    expect(day).toMatchObject({ crossAt: null, multiple: null });
    expect(broken.issues).toEqual([expect.stringContaining('정류장 2: 허브 의 나트륨 값이 없다')]);

    const mixed = resolveMealStory(
      days([
        {
          ...usual,
          stops: [
            { label: '아침', name: '열량', value: { food: 'sauce', nutrient: 'kcal', grams: 100 } },
            { label: '점심', name: '내 평균', value: { my: 'sodium' } },
            { label: '저녁', name: '기준', value: { kdri: 'sodium' } },
          ],
        },
      ]),
      foods,
      imageUrl,
    );
    expect(mixed.issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining('정류장 1: 단위(kcal)가 기준(mg)과 다르다'),
        expect.stringContaining('정류장 2: 더하는 값은 식품·음식·레시피·고정값으로 가리킨다'),
        expect.stringContaining('정류장 3: 더하는 값은'),
      ]),
    );
    expect(journeys(mixed.story.scenes)[0]!.stops.map((s) => s.total)).toEqual([null, null, null]);
    // 기준을 내 기록으로 삼을 수도 없다(서버가 값을 모른다).
    const myLimit = resolveMealStory(days([{ ...usual, limit: { label: '내 평균', value: { my: 'sodium' } } }]), foods, imageUrl);
    expect(myLimit.issues).toEqual(expect.arrayContaining([expect.stringContaining('기준: 내 기록(my)은 기준으로 쓸 수 없다')]));
  });

  it('점검 — 노선도(route)만 그린다, 채우기 주제에는 못 쓴다, 예시임을 밝히지 않으면 경고. 더한 차례를 사람 확인 목록에 찍는다', () => {
    const check = (script: MealStoryScriptType) => checkMealStory({ ...resolveMealStory(script, foods, imageUrl), script, dir: '/x' });
    const ok = check(days([usual]));
    expect(ok.errors).toEqual([]);
    expect(ok.warnings).toEqual([]);
    expect(ok.review).toEqual(
      expect.arrayContaining([
        "장면 2 '흔한 하루': 하루 기준 1,000mg — 아침 +480mg → 480mg(48%) · 점심 +900mg → 1,380mg(138%) · 저녁 +600mg → 1,980mg(198%) — 점심에 처음 넘는다 · 끝은 '약 2배'",
      ]),
    );
    // 종이 오리기·칠판에는 따라가기 틀이 없고, 노선도에는 레시피 장면·막대·줄 세우기가 없다.
    for (const look of ['paper', 'chalk'] as const) {
      expect(check(days([usual], { look })).errors).toEqual([expect.stringContaining(`장면 2(journey): 그림체 '${look}' 는 이 장면을 그리지 못한다`)]);
    }
    expect(check(base({ look: 'route' })).errors).toEqual(
      expect.arrayContaining([expect.stringContaining("장면 3(bars): 그림체 'route'"), expect.stringContaining('장면 4(step)'), expect.stringContaining('장면 5(nutrition)')]),
    );
    expect(check(days([usual], { topic: { nutrient: 'fiber', direction: 'increase' } })).errors).toEqual([expect.stringContaining('채우기(increase) 주제에는 쓰지 않는다')]);
    expect(check(days([usual], { topic: { nutrient: 'sodium', direction: 'reduce' } })).errors).toEqual([]);
    expect(check(days([{ ...usual, basis: '어느 직장인의 하루' }])).warnings).toEqual([expect.stringContaining("잣대에 '예시'라고 밝힌다")]);
    // 영상 틀의 한도 — 정류장 이름이 길면 글씨가 작아진다. 글에 박힌 영양 값은 여기서도 막는다.
    const long = check(days([{ ...usual, stops: [{ label: '아침', name: '이름이 꽤 긴 정류장 이름', value: sodium(80) }, usual.stops[1]!] }]));
    expect(long.warnings).toEqual([expect.stringContaining('장면 2 정류장 1 이름')]);
    expect(check(days([{ ...usual, stops: [{ label: '아침', name: '소스 480mg', value: sodium(80) }, usual.stops[1]!] }])).errors).toEqual([
      expect.stringContaining('장면 2 정류장 1 이름'),
    ]);
  });

  it('그림 표지의 이름 — 따라가기의 길(정류장·쌓인 값·기준)이 바뀌면 달라지고, 따라가기가 없는 편의 이름은 그대로다', () => {
    const name = (script: MealStoryScriptType) => mealStoryPosterName(resolveMealStory(script, foods, imageUrl).story);
    const a = name(days([usual]));
    expect(name(days([usual]))).toBe(a);
    expect(name(days([{ ...usual, stops: [usual.stops[0]!, { label: '점심', name: '소스', value: sodium(200) }] }]))).not.toBe(a);
    // 덧말처럼 그림에 없는 것은 이름을 바꾸지 않는다.
    expect(name(days([{ ...usual, note: '덧말' }]))).toBe(a);
  });
});

describe('한 상(spread)', () => {
  const kcal = (food: string, grams: number) => ({ food, nutrient: 'kcal', grams }) as const;
  /** 한 상 장면만 든 원고(레시피 없음, 밥상). */
  const tables = (spreads: MealStoryScriptType['scenes'], over: Partial<MealStoryScriptType> = {}) =>
    base({
      look: 'table',
      cover: 'step-1.jpg',
      recipe: undefined,
      scenes: [{ type: 'cover', kicker: '시험', title: '시험 표지' }, ...spreads, { type: 'outro', title: '끝', actions: ['share'] }],
      ...over,
    });
  const plain: MealStoryScriptType['scenes'][number] = {
    type: 'spread',
    id: 'plain',
    title: '흔한 한 상',
    basis: '어느 한 상 · 예시',
    dishes: [
      { label: '국수', sub: '한 그릇', kind: 'rice', value: kcal('noodle', 100) },
      { label: '소스', kind: 'stew', value: kcal('sauce', 150) },
      { label: '허브', value: kcal('herb', 100) },
    ],
  };
  const spreads = (scenes: MealStorySceneType[]) => scenes.filter((s): s is Extract<MealStorySceneType, { type: 'spread' }> => s.type === 'spread');

  it('그릇마다 값을 내고 더한다 — 합계·그릇마다의 몫(%)·가장 큰 몫은 서버가 낸다. 옆 글 뒤에 가리킴의 양을 붙인다', () => {
    const { story, issues } = resolveMealStory(tables([plain]), foods, imageUrl);
    expect(issues).toEqual([]);
    const [table] = spreads(story.scenes);
    // 국수 100g 350kcal · 소스 150g 105kcal · 허브 100g 30kcal = 485kcal.
    expect(table!.dishes.map((d) => [d.label, d.sub, d.kind, d.figure.value, d.share, d.highlight])).toEqual([
      ['국수', '한 그릇 · 100g', 'rice', 350, 72, false],
      ['소스', '150g', 'stew', 105, 22, false],
      ['허브', '100g', null, 30, 6, false],
    ]);
    expect(table).toMatchObject({ total: 485, unit: 'kcal', top: 0, versus: null, basis: '어느 한 상 · 예시' });
  });

  it('앞선 한 상의 합계와 견준다(이름으로 가리킨다) — 새로 올린 그릇은 강조, 값이 같으면 앞의 그릇이 가장 큰 몫', () => {
    const more: MealStoryScriptType['scenes'][number] = {
      type: 'spread',
      title: '한 그릇 더',
      basis: '같은 상 · 예시',
      dishes: [
        { label: '국수', value: kcal('noodle', 100) },
        { label: '소스', value: kcal('sauce', 150) },
        { label: '국수 더', value: kcal('noodle', 100), highlight: true },
      ],
      versus: { spread: 'plain', label: '처음 한 상' },
    };
    const { story, issues } = resolveMealStory(tables([plain, more]), foods, imageUrl);
    expect(issues).toEqual([]);
    const second = spreads(story.scenes)[1]!;
    expect(second).toMatchObject({ total: 805, top: 0, versus: { label: '처음 한 상', total: 485 } });
    expect(second.dishes.map((d) => [d.share, d.highlight])).toEqual([
      [43, false],
      [13, false],
      [43, true],
    ]);
    // 견줄 장면이 뒤에 있거나 없으면 가리킴 오류, 이름이 겹쳐도 오류.
    expect(resolveMealStory(tables([more, plain]), foods, imageUrl).issues).toEqual([expect.stringContaining("견줄 한 상 장면 'plain' 가 이 장면보다 앞에 없다")]);
    expect(resolveMealStory(tables([plain, plain]), foods, imageUrl).issues).toEqual([expect.stringContaining("한 상 장면의 이름 'plain' 가 겹친다")]);
  });

  it('값을 모르는 그릇이 있거나 단위가 섞이면 합계·몫을 비운다(반쪽 합으로 몫을 내지 않는다) — 섭취기준·내 기록은 그릇의 값이 아니다', () => {
    const sodium = (food: string, grams: number) => ({ food, nutrient: 'sodiumMg', grams }) as const;
    const broken = resolveMealStory(
      tables([{ ...plain, dishes: [{ label: '소스', value: sodium('sauce', 100) }, { label: '허브', value: sodium('herb', 10) }, { label: '국수', value: sodium('noodle', 100) }] }]),
      foods,
      imageUrl,
    );
    const table = spreads(broken.story.scenes)[0]!;
    expect(table.dishes.map((d) => [d.figure.value, d.share])).toEqual([
      [600, null],
      [null, null],
      [5, null],
    ]);
    expect(table).toMatchObject({ total: null, top: null, unit: 'mg' });
    expect(broken.issues).toEqual([expect.stringContaining('그릇 2: 허브 의 나트륨 값이 없다')]);

    const mixed = resolveMealStory(
      tables([{ ...plain, dishes: [{ label: '소스', value: sodium('sauce', 100) }, { label: '국수', value: kcal('noodle', 100) }, { label: '기준', value: { kdri: 'sodium' } }] }]),
      foods,
      imageUrl,
    );
    expect(mixed.issues).toEqual(
      expect.arrayContaining([expect.stringContaining('그릇 2: 단위(kcal)가 첫 그릇(mg)과 다르다'), expect.stringContaining('그릇 3: 그릇의 값은 식품·음식·레시피·고정값으로 가리킨다')]),
    );
    expect(spreads(mixed.story.scenes)[0]).toMatchObject({ total: null, top: null });
  });

  it('점검 — 밥상(table)만 그린다, 예시임을 밝히지 않으면 경고(채우기 주제에도 쓸 수 있다). 그릇마다의 값과 몫을 사람 확인 목록에 찍는다', () => {
    const check = (script: MealStoryScriptType) => checkMealStory({ ...resolveMealStory(script, foods, imageUrl), script, dir: '/x' });
    const ok = check(tables([plain], { topic: { nutrient: 'protein', direction: 'increase' } }));
    expect(ok.errors).toEqual([]);
    expect(ok.warnings).toEqual([]);
    expect(ok.review).toEqual(expect.arrayContaining(["장면 2 '흔한 한 상': 국수 350kcal(72%) · 소스 105kcal(22%) · 허브 30kcal(6%) = 485kcal — 가장 큰 몫은 국수"]));
    // 다른 그림체에는 한 상 틀이 없고, 밥상에는 견주기(막대)·따라가기·레시피 장면이 없다.
    for (const look of ['paper', 'chalk', 'route'] as const) {
      expect(check(tables([plain], { look })).errors).toEqual([expect.stringContaining(`장면 2(spread): 그림체 '${look}' 는 이 장면을 그리지 못한다`)]);
    }
    expect(check(base({ look: 'table' })).errors).toEqual(
      expect.arrayContaining([expect.stringContaining("장면 3(bars): 그림체 'table'"), expect.stringContaining('장면 4(step)'), expect.stringContaining('장면 5(nutrition)')]),
    );
    expect(check(tables([{ ...plain, basis: '어느 한 상' }])).warnings).toEqual([expect.stringContaining("잣대에 '예시'라고 밝힌다")]);
    // 글에 박힌 영양 값은 그릇 이름에서도 막는다.
    expect(check(tables([{ ...plain, dishes: [{ label: '밥 5mg', value: kcal('noodle', 100) }, ...plain.dishes.slice(1)] }])).errors).toEqual([expect.stringContaining('장면 2 그릇 1 이름')]);
  });

  it('단백질 섭취기준 — 권장섭취량, 남녀가 달라 성별을 골라 숫자 둘로(나이 차이는 이어진 구간을 묶는다)', () => {
    expect(kdriFigure('protein', 'male')).toEqual({ value: 65, unit: 'g', basis: '성인 남자 하루 권장섭취량', detail: '50세 이상 60g' });
    expect(kdriFigure('protein', 'female')).toEqual({ value: 55, unit: 'g', basis: '성인 여자 하루 권장섭취량', detail: '30세 이상 50g' });
  });

  it('그림 표지의 이름 — 한 상의 그릇(모습·값)이 바뀌면 달라지고, 그림에 없는 것(덧말)은 이름을 바꾸지 않는다', () => {
    const name = (script: MealStoryScriptType) => mealStoryPosterName(resolveMealStory(script, foods, imageUrl).story);
    const a = name(tables([plain]));
    expect(name(tables([{ ...plain, note: '덧말' }]))).toBe(a);
    expect(name(tables([{ ...plain, dishes: [{ label: '국수', kind: 'soup', value: kcal('noodle', 100) }, ...plain.dishes.slice(1)] }]))).not.toBe(a);
  });
});

describe('칸 채우기(board)', () => {
  const kcal = (food: string, grams: number) => ({ food, nutrient: 'kcal', grams }) as const;
  const limit = { label: '한 끼 기준', value: { value: 500, unit: 'kcal', source: 'my-book' } } as const;
  /** 칸 채우기 장면만 든 원고(레시피 없음, 도트 블록). */
  const blocks = (boards: MealStoryScriptType['scenes'], over: Partial<MealStoryScriptType> = {}) =>
    base({
      look: 'pixel',
      cover: 'step-1.jpg',
      recipe: undefined,
      scenes: [{ type: 'cover', kicker: '시험', title: '시험 표지' }, ...boards, { type: 'outro', title: '끝', actions: ['share'] }],
      ...over,
    });
  const apart: MealStoryScriptType['scenes'][number] = {
    type: 'board',
    title: '하나씩 세면',
    basis: '한 그릇씩',
    limit,
    items: [
      { label: '국수', sub: '한 그릇', value: kcal('noodle', 100) },
      { label: '소스', value: kcal('sauce', 150) },
      { label: '허브', value: kcal('herb', 10) },
    ],
  };
  const piled: MealStoryScriptType['scenes'][number] = {
    type: 'board',
    title: '같이 먹으면',
    basis: '어느 한 끼 · 예시',
    stack: true,
    limit,
    items: [
      { label: '국수', value: kcal('noodle', 100) },
      { label: '소스', value: kcal('sauce', 150) },
      { label: '국수 더', value: kcal('noodle', 100) },
    ],
  };
  const boards = (scenes: MealStorySceneType[]) => scenes.filter((s): s is Extract<MealStorySceneType, { type: 'board' }> => s.type === 'board');

  it('따로 세는 판 — 기준을 쉰 칸으로 나누고 항목마다 칸 수와 기준 대비 %를 낸다(값이 있으면 적어도 한 칸). 옆 글 뒤에 가리킴의 양을 붙인다', () => {
    const { story, issues } = resolveMealStory(blocks([apart]), foods, imageUrl);
    expect(issues).toEqual([]);
    const [board] = boards(story.scenes);
    expect(board).toMatchObject({ cells: 50, cell: 10, stack: false, crossAt: null, multiple: null, basis: '한 그릇씩', limit: { label: '한 끼 기준', figure: { value: 500, unit: 'kcal' } } });
    // 국수 100g 350kcal = 35칸 · 소스 150g 105kcal = 10.5 → 11칸 · 허브 10g 3kcal = 0.3칸이지만 한 칸.
    expect(board!.items.map((it) => [it.label, it.sub, it.figure.value, it.cells, it.percent, it.total])).toEqual([
      ['국수', '한 그릇 · 100g', 350, 35, 70, null],
      ['소스', '150g', 105, 11, 21, null],
      ['허브', '10g', 3, 1, 1, null],
    ]);
    // 칸 수는 원고가 고른다(열 칸 단위) — 한 칸의 값이 따라 바뀐다.
    const fine = boards(resolveMealStory(blocks([{ ...apart, cells: 100 }]), foods, imageUrl).story.scenes)[0]!;
    expect(fine).toMatchObject({ cells: 100, cell: 5 });
    expect(fine.items.map((it) => it.cells)).toEqual([70, 21, 1]);
    expect(() => blocks([{ ...apart, cells: 55 }])).toThrow();
  });

  it('쌓는 판 — 차례로 더한 값에서 칸 수를 낸다(항목마다 따로 반올림하지 않아 합과 칸 수가 맞는다). 처음 넘는 항목과 약 N배', () => {
    const { story, issues } = resolveMealStory(blocks([piled]), foods, imageUrl);
    expect(issues).toEqual([]);
    const [board] = boards(story.scenes);
    // 350 → 35칸(70%) · 455 → 45.5 → 46칸까지라 11칸(91%) · 805 → 80.5 → 81칸까지라 35칸(161%).
    expect(board!.items.map((it) => [it.figure.value, it.cells, it.percent, it.total])).toEqual([
      [350, 35, 70, 350],
      [105, 11, 91, 455],
      [350, 35, 161, 805],
    ]);
    expect(board!.items.reduce((s, it) => s + (it.cells ?? 0), 0)).toBe(81);
    // 805 는 500 의 1.6배 — 정수배에 가깝지 않아 배수를 말하지 않는다. 1,050 이면 약 2배.
    expect(board).toMatchObject({ stack: true, crossAt: 2, multiple: null });
    const triple = boards(resolveMealStory(blocks([{ ...piled, items: [piled.items[0]!, piled.items[0]!, piled.items[0]!] }]), foods, imageUrl).story.scenes)[0]!;
    expect(triple).toMatchObject({ crossAt: 1, multiple: 2 });
    expect(triple.items.map((it) => it.total)).toEqual([350, 700, 1050]);
    // 끝까지 안 넘으면 넘는 곳도 배수도 없다.
    expect(boards(resolveMealStory(blocks([{ ...piled, items: piled.items.slice(0, 2) }]), foods, imageUrl).story.scenes)[0]).toMatchObject({ crossAt: null, multiple: null });
  });

  it('값을 모르거나 단위가 기준과 다르면 그 항목의 칸을 비운다 — 쌓는 판은 그 뒤 모두(반쪽 합으로 쌓지 않는다). 섭취기준·내 기록은 판에 올리는 값이 아니다', () => {
    const sodium = (food: string, grams: number) => ({ food, nutrient: 'sodiumMg', grams }) as const;
    const mg = { label: '하루 기준', value: { value: 1000, unit: 'mg', source: 'my-book' } } as const;
    const items = [
      { label: '소스', value: sodium('sauce', 100) },
      { label: '허브', value: sodium('herb', 10) },
      { label: '국수', value: sodium('noodle', 100) },
    ];
    const broken = resolveMealStory(blocks([{ ...piled, limit: mg, items }]), foods, imageUrl);
    expect(boards(broken.story.scenes)[0]!.items.map((it) => [it.figure.value, it.cells, it.percent, it.total])).toEqual([
      [600, 30, 60, 600],
      [null, null, null, null],
      [5, null, null, null],
    ]);
    expect(boards(broken.story.scenes)[0]).toMatchObject({ crossAt: null, multiple: null });
    expect(broken.issues).toEqual([expect.stringContaining('항목 2: 허브 의 나트륨 값이 없다')]);
    // 따로 세는 판은 모르는 항목만 비운다.
    const apartBroken = resolveMealStory(blocks([{ ...apart, limit: mg, items }]), foods, imageUrl);
    expect(boards(apartBroken.story.scenes)[0]!.items.map((it) => [it.cells, it.percent])).toEqual([
      [30, 60],
      [null, null],
      [1, 1],
    ]);

    const mixed = resolveMealStory(blocks([{ ...apart, limit: mg, items: [{ label: '국수', value: kcal('noodle', 100) }, { label: '기준', value: { kdri: 'sodium' } }] }]), foods, imageUrl);
    expect(mixed.issues).toEqual(
      expect.arrayContaining([expect.stringContaining('항목 1: 단위(kcal)가 기준(mg)과 다르다'), expect.stringContaining('항목 2: 판에 올리는 값은 식품·음식·레시피·고정값으로 가리킨다')]),
    );
    expect(boards(mixed.story.scenes)[0]!.items[0]).toMatchObject({ cells: null, percent: null });
    // 내 기록은 판의 기준이 될 수 없다.
    expect(resolveMealStory(blocks([{ ...apart, limit: { label: '내 평균', value: { my: 'sodium' } } }]), foods, imageUrl).issues).toEqual(
      expect.arrayContaining([expect.stringContaining('기준: 내 기록(my)은 기준으로 쓸 수 없다')]),
    );
  });

  it('점검 — 도트 블록(pixel)만 그린다, 줄이기 주제에만. 쌓는 판은 예시임을 밝히지 않으면 경고. 칸 수와 %를 사람 확인 목록에 찍는다', () => {
    const check = (script: MealStoryScriptType) => checkMealStory({ ...resolveMealStory(script, foods, imageUrl), script, dir: '/x' });
    const ok = check(blocks([apart, piled]));
    expect(ok.errors).toEqual([]);
    expect(ok.warnings).toEqual([]);
    expect(ok.review).toEqual(
      expect.arrayContaining([
        "장면 2 '하나씩 세면': 한 끼 기준 500kcal = 50칸(한 칸 10kcal) — 국수 350kcal 35칸(70%) · 소스 105kcal 11칸(21%) · 허브 3kcal 1칸(1%)",
        "장면 3 '같이 먹으면': 한 끼 기준 500kcal = 50칸(한 칸 10kcal) — 국수 +350kcal 35칸 → 350kcal(70%) · 소스 +105kcal 11칸 → 455kcal(91%) · 국수 더 +350kcal 35칸 → 805kcal(161%) — 국수 더에서 처음 넘친다",
      ]),
    );
    // 다른 그림체에는 칸 채우기 틀이 없고, 도트 블록에는 견주기(막대)·따라가기·한 상·레시피 장면이 없다.
    for (const look of ['paper', 'chalk', 'route', 'table'] as const) {
      expect(check(blocks([apart], { look })).errors).toEqual([expect.stringContaining(`장면 2(board): 그림체 '${look}' 는 이 장면을 그리지 못한다`)]);
    }
    expect(check(base({ look: 'pixel' })).errors).toEqual(
      expect.arrayContaining([expect.stringContaining("장면 3(bars): 그림체 'pixel'"), expect.stringContaining('장면 4(step)'), expect.stringContaining('장면 5(nutrition)')]),
    );
    // 판은 넘지 않으려는 기준 — 채우기 주제에는 쓰지 않는다.
    expect(check(blocks([apart], { topic: { nutrient: 'protein', direction: 'increase' } })).errors).toEqual([expect.stringContaining('채우기(increase) 주제에는 쓰지 않는다')]);
    // 쌓는 조합은 지어낸 것이라 예시임을 밝힌다(따로 세는 판은 묻지 않는다). 항목이 넷을 넘으면 이름표가 촘촘해진다.
    expect(check(blocks([{ ...piled, basis: '어느 한 끼' }])).warnings).toEqual([expect.stringContaining("잣대에 '예시'라고 밝힌다")]);
    expect(check(blocks([{ ...piled, items: [...piled.items, ...piled.items.slice(0, 2)] }])).warnings).toEqual([expect.stringContaining('쌓는 판에 항목이 5개')]);
    // 글에 박힌 영양 값은 항목 이름에서도 막는다.
    expect(check(blocks([{ ...apart, items: [{ label: '국수 5mg', value: kcal('noodle', 100) }, ...apart.items.slice(1)] }])).errors).toEqual([expect.stringContaining('장면 2 항목 1 이름')]);
  });

  it('그림 표지의 이름 — 판의 칸 수(항목의 값)가 바뀌면 달라지고, 그림에 없는 것(덧말)은 이름을 바꾸지 않는다', () => {
    const name = (script: MealStoryScriptType) => mealStoryPosterName(resolveMealStory(script, foods, imageUrl).story);
    const a = name(blocks([apart]));
    expect(name(blocks([{ ...apart, note: '덧말' }]))).toBe(a);
    expect(name(blocks([{ ...apart, items: [{ label: '국수', value: kcal('noodle', 50) }, ...apart.items.slice(1)] }]))).not.toBe(a);
    expect(name(blocks([{ ...apart, cells: 100 }]))).not.toBe(a);
  });
});

describe('깊이 내려가기(dive)', () => {
  type DiveScript = Extract<MealStoryScriptType['scenes'][number], { type: 'dive' }>;
  const sodium = (food: string, grams: number) => ({ food, nutrient: 'sodiumMg', grams }) as const;
  // 원고의 차례는 깊이와 무관하다 — 일부러 섞어 적는다(기준 1,000mg).
  const items: DiveScript['items'] = [
    { id: 'pan', label: '큰 냄비', sub: '식당', creature: 'udon', value: sodium('sauce', 300) },
    { id: 'plain', label: '국수', creature: 'rice', value: sodium('noodle', 50) },
    { id: 'cup', label: '작은 컵', sub: '집', creature: 'ramen', value: sodium('sauce', 100) },
    { id: 'dip', label: '찍어 먹기', creature: 'gimbap', value: sodium('sauce', 20) },
    { id: 'bowl', label: '한 대접', creature: 'pho', value: sodium('sauce', 200) },
    { id: 'half', label: '반 컵', creature: 'dumpling', value: sodium('sauce', 50) },
  ];
  const dive: DiveScript = {
    type: 'dive',
    title: '소스의 깊이',
    basis: '소스를 넣은 만큼',
    each: '한 그릇',
    limit: { label: '하루 기준', value: { value: 1000, unit: 'mg', source: 'my-book' } },
    items,
    zones: [{ before: 'cup', label: '어스름한 바다', text: '국물이 살아요' }],
    swaps: [{ from: 'pan', to: 'cup' }],
    my: 'sodium',
    note: '덧말',
  };
  /** 바다 그림체의 원고(레시피 없음). */
  const sea = (scene: DiveScript = dive, over: Partial<MealStoryScriptType> = {}) =>
    base({
      look: 'sea',
      cover: 'step-1.jpg',
      topic: { nutrient: 'sodium', direction: 'reduce' },
      recipe: undefined,
      scenes: [{ type: 'cover', kicker: '시험', title: '시험 바다' }, scene, { type: 'outro', title: '끝', actions: ['log', 'share'] }],
      ...over,
    });
  const diveOf = (script: MealStoryScriptType, file: MealStoryFoodsFileType = foods) => {
    const { story, issues } = resolveMealStory(script, file, imageUrl);
    return { scene: sceneOf(story.scenes, 'dive'), issues };
  };

  it('얕은 것부터 놓는다 — 차례·기준 대비 %·처음 넘는 곳은 서버가 내고, 구간·바꿔 보기의 이름을 놓인 차례로 바꾼다', () => {
    const { scene, issues } = diveOf(sea());
    expect(issues).toEqual([]);
    expect(scene.items.map((it) => [it.label, it.sub, it.creature, it.figure.value, it.percent, it.over])).toEqual([
      // 3mg 은 0.3% — 0 으로 반올림된다(화면은 '1% 미만'이라고 적는다).
      ['국수', '50g', 'rice', 3, 0, false],
      ['찍어 먹기', '20g', 'gimbap', 120, 12, false],
      ['반 컵', '50g', 'dumpling', 300, 30, false],
      ['작은 컵', '집 · 100g', 'ramen', 600, 60, false],
      ['한 대접', '200g', 'pho', 1200, 120, true],
      ['큰 냄비', '식당 · 300g', 'udon', 1800, 180, true],
    ]);
    expect(scene).toMatchObject({
      title: '소스의 깊이',
      basis: '소스를 넣은 만큼',
      each: '한 그릇',
      limit: { label: '하루 기준', figure: { value: 1000, unit: 'mg' } },
      crossAt: 4,
      zones: [{ before: 3, label: '어스름한 바다', text: '국물이 살아요' }],
      swaps: [{ from: 5, to: 3, diff: 1200, percent: 120 }],
      my: 'sodium',
      census: null,
      note: '덧말',
    });
    // 목록 항목도 그림체를 싣는다(카드가 장면 수 대신 '내려가 보는 이야기'라고 적는다).
    expect(resolveMealStory(sea(), foods, imageUrl).listItem.look).toBe('sea');
    expect(resolveMealStory(base(), foods, imageUrl).listItem.look).toBe('paper');
    // 적지 않은 것은 비어 있다. 아무것도 기준을 넘지 않으면 넘는 곳도 없다.
    const bare = diveOf(sea({ type: 'dive', title: '소스', basis: '소스', each: '한 그릇', limit: { label: '기준', value: { value: 5000, unit: 'mg', source: 'my-book' } }, items }));
    expect(bare.scene).toMatchObject({ zones: [], swaps: [], my: null, census: null, note: null, crossAt: null });
    // 여섯 가지는 있어야 내려가는 이야기가 된다.
    expect(() => sea({ ...dive, items: items.slice(0, 5) })).toThrow();
  });

  it('값을 모르거나 단위가 다른 음식은 놓을 깊이가 없어 뺀다 — 섭취기준·내 기록은 음식의 값이 아니다. 잘못 적은 이름은 issues', () => {
    const broken = diveOf(
      sea({
        ...dive,
        items: [
          ...items.slice(0, 5),
          { id: 'herb', label: '허브', creature: 'salad', value: sodium('herb', 10) },
          { id: 'kcal', label: '열량', creature: 'pizza', value: { food: 'noodle', nutrient: 'kcal', grams: 100 } },
          { id: 'limit', label: '기준', creature: 'pizza', value: { kdri: 'sodium' } },
          { id: 'cup', label: '또 작은 컵', creature: 'ramen', value: sodium('sauce', 90) },
        ],
        zones: [{ before: 'half', label: '없는 음식 앞' }],
        swaps: [
          { from: 'pan', to: 'herb' },
          { from: 'dip', to: 'bowl' },
        ],
      }),
    );
    expect(broken.scene.items.map((it) => it.label)).toEqual(['국수', '찍어 먹기', '또 작은 컵', '작은 컵', '한 대접', '큰 냄비', '기준']);
    expect(broken.scene).toMatchObject({ zones: [], swaps: [] });
    expect(broken.issues).toEqual([
      expect.stringContaining('음식 6: 허브 의 나트륨 값이 없다'),
      expect.stringContaining('음식 7: 단위(kcal)가 기준(mg)과 다르다'),
      expect.stringContaining('음식 8: 놓는 값은 식품·음식·레시피·고정값으로 가리킨다'),
      expect.stringContaining("음식 9: 이름 'cup' 가 겹친다"),
      expect.stringContaining("구간 '없는 음식 앞' 이 가리키는 음식 'half' 가 없다"),
      expect.stringContaining("바꿔 보기 'pan → herb' 의 음식이 없다"),
      expect.stringContaining("바꿔 보기 'dip → bowl' 는 얕아지지 않는다"),
    ]);
    // 내 기록은 바다의 선이 될 수 없다.
    expect(diveOf(sea({ ...dive, limit: { label: '내 평균', value: { my: 'sodium' } } })).issues).toEqual(
      expect.arrayContaining([expect.stringContaining('기준: 내 기록(my)은 기준으로 쓸 수 없다')]),
    );
  });

  it('센 수(census) — 빌더가 한 그릇 무게까지 조사한 식당 음식만 세어 foods.json 에 적고, 기준이 달라졌는데 다시 만들지 않으면 issues', () => {
    const row = (code: string, over: Partial<FoodRow> = {}): FoodRow => ({
      code,
      name: '우동',
      category: '면 및 만두류',
      basis: '100g',
      per100: { kcal: 65, sodiumMg: 300 },
      servingG: 1000,
      origin: '외식(분석함량)',
      ...over,
    });
    const codes = Array.from({ length: 6 }, (_, i) => `D303-16443000${i}-0001`);
    const script = (limit: DiveScript['limit'] = { label: '하루 기준', value: { kdri: 'sodium' } }) =>
      sea(
        {
          type: 'dive',
          title: '한 그릇의 깊이',
          basis: '식당 음식 한 그릇',
          each: '한 그릇',
          limit,
          items: codes.map((_, i) => ({ id: `d${i}`, label: `음식 ${i}`, creature: 'udon', value: { dish: `d${i}`, nutrient: 'sodiumMg' } })),
          census: 'eatout',
        },
        { foods: codes.map((code, i) => ({ id: `d${i}`, label: `음식 ${i}`, ref: { db: 'dish', code } })) },
      );
    const rows = [
      // 원고가 쓰는 여섯 — 500 · 900 · 1,300 · 1,700 · 2,300(기준과 같으면 넘은 것이 아니다) · 2,500mg.
      ...[50, 90, 130, 170, 230, 250].map((mg, i) => row(codes[i]!, { per100: { kcal: 60, sodiumMg: mg } })),
      // 원고에 없는 식당 음식도 센다 — 넘는 것 하나, 아닌 것 하나.
      row('D303-000000001-0001', { per100: { kcal: 60, sodiumMg: 400 } }),
      row('D303-000000002-0001', { per100: { kcal: 60, sodiumMg: 10 } }),
      // 세지 않는 것 — 집 음식·급식·간편조리세트·한 그릇 무게가 없는 것·값을 모르는 것.
      row('D101-000000003-0001', { origin: '가정식(분석 함량)', per100: { kcal: 60, sodiumMg: 900 } }),
      row('D703-000000004-0001', { origin: '산업체급식(재료량 기반 산출 함량)', per100: { kcal: 60, sodiumMg: 900 } }),
      row('D303-000000005-0001', { name: '우동_간편조리세트', per100: { kcal: 60, sodiumMg: 900 } }),
      row('D303-000000006-0001', { servingG: null, per100: { kcal: 60, sodiumMg: 900 } }),
      row('D303-000000007-0001', { per100: { kcal: 60, sodiumMg: null } }),
    ];
    const built = buildMealStoryFoods(script(), { dish: rows });
    expect(built.problems).toEqual([]);
    expect(built.file.census).toEqual({ scope: 'eatout', nutrient: 'sodiumMg', limit: 2300, total: 8, over: 2 });
    expect(diveOf(script(), built.file)).toMatchObject({ issues: [], scene: { census: { total: 8, over: 2 } } });

    // 기준이 바뀌었는데 다시 만들지 않았거나 아예 세지 않았으면 화면에 보이지 않고 알린다.
    const moved = script({ label: '기준', value: { value: 2000, unit: 'mg', source: 'my-book' } });
    for (const [s, file] of [[moved, built.file], [script(), { ...built.file, census: undefined }]] as const) {
      expect(diveOf(s, file)).toMatchObject({ issues: [expect.stringContaining('build:meal-stories 를 돌린다')], scene: { census: null } });
    }
    // 음식이 한 그릇(dish) 값이 아니면 셀 수 없다. 세어 달라고 하지 않은 원고에는 아무것도 적지 않는다.
    expect(buildMealStoryFoods(sea({ ...dive, census: 'eatout' }), { dish: rows, raw: [], processed: [] }).problems).toEqual(
      expect.arrayContaining([expect.stringContaining('census: 음식이 모두 같은 영양소의 한 그릇(dish) 값이고')]),
    );
    expect(buildMealStoryFoods(sea(), { dish: rows, raw: [], processed: [] }).file).not.toHaveProperty('census');
  });

  it('점검 — 바다(sea)만 그린다, 줄이기 주제에만. 이름이 겹칠 만큼 붙은 값·너무 깊은 음식·좁은 구간은 경고하고 값과 센 수를 사람 확인 목록에 찍는다', () => {
    const check = (script: MealStoryScriptType) => checkMealStory({ ...resolveMealStory(script, foods, imageUrl), script, dir: '/x' });
    const ok = check(sea());
    expect(ok.errors).toEqual([]);
    expect(ok.warnings).toEqual([]);
    expect(ok.review).toEqual(
      expect.arrayContaining([
        "장면 2 '소스의 깊이': 하루 기준 1,000mg — 국수 3mg(0%) · 찍어 먹기 120mg(12%) · 반 컵 300mg(30%) · 작은 컵 600mg(60%) · 한 대접 1,200mg(120%) · 큰 냄비 1,800mg(180%) — 한 대접부터 하나로 기준을 넘는다",
        '장면 2 바꿔 보기: 큰 냄비 대신 작은 컵 — 1,200mg 얕다(기준의 120%) · 그릇의 크기와 조사(식당·집)가 견줄 만한지 본다',
      ]),
    );
    for (const look of ['paper', 'chalk', 'route', 'table', 'pixel'] as const) {
      expect(check(sea(dive, { look })).errors).toEqual([expect.stringContaining(`장면 2(dive): 그림체 '${look}' 는 이 장면을 그리지 못한다`)]);
    }
    // 바다에는 큰 숫자·막대·레시피 장면이 없다.
    expect(check(base({ look: 'sea' })).errors).toEqual(
      expect.arrayContaining([expect.stringContaining("장면 2(stat): 그림체 'sea'"), expect.stringContaining('장면 3(bars)'), expect.stringContaining('장면 4(step)')]),
    );
    expect(check(sea(dive, { topic: { nutrient: 'protein', direction: 'increase' } })).errors).toEqual([expect.stringContaining('채우기(increase) 주제에는 쓰지 않는다')]);

    const add = (id: string, grams: number): DiveScript['items'][number] => ({ id, label: id, creature: 'udon', value: sodium('sauce', grams) });
    // 600mg 과 606mg — 바다에서 이름이 겹친다.
    expect(check(sea({ ...dive, items: [...items, add('twin', 101)] })).warnings).toEqual([expect.stringContaining("음식 '작은 컵'·'twin': 값이 붙어 있어")]);
    expect(check(sea({ ...dive, items: [...items, add('feast', 400)] })).warnings).toEqual([expect.stringContaining("음식 'feast': 기준의 2배보다 깊다")]);
    // 1,020mg(기준의 102%) — 기준선의 글 자리다. 1,050mg 이면 그 아래에 놓인다.
    expect(check(sea({ ...dive, items: [...items, add('edge', 170)] })).warnings).toEqual([expect.stringContaining("음식 'edge': 값이 기준에 붙어 있어")]);
    expect(check(sea({ ...dive, items: [...items, add('past', 175)] })).warnings).toEqual([]);
    // 구간 이름은 앞 음식과의 사이가 넓은 곳에 — 맨 위 음식 앞에는 자리가 없다.
    expect(check(sea({ ...dive, items: [...items, add('near', 97)] })).warnings).toEqual([expect.stringContaining("구간 '어스름한 바다': 앞 음식과의 사이가 좁아")]);
    expect(check(sea({ ...dive, zones: [{ before: 'plain', label: '맨 위' }] })).warnings).toEqual([expect.stringContaining("구간 '맨 위'")]);
    expect(check(sea({ ...dive, zones: [...dive.zones!, { before: 'cup', label: '또 하나' }] })).warnings).toEqual([expect.stringContaining("구간 '또 하나': 같은 음식 앞에 구간이 둘")]);
    // 바다 화면은 한 편에 하나만 그린다 — 둘이면 둘째가 안 나오고, 하나도 없으면 바다가 뜨지 않는다.
    const twice = sea();
    twice.scenes.splice(2, 0, { ...dive, title: '또 다른 바다' });
    expect(check(twice).errors).toEqual([expect.stringContaining('깊이 내려가기(dive)가 2장면')]);
    const none = sea();
    none.scenes.splice(1, 1, { type: 'list', title: '방법', items: [{ title: '하나' }, { title: '둘' }] });
    expect(check(none).errors).toEqual([expect.stringContaining("그림체 'sea' 에는 깊이 내려가기(dive) 장면이 있어야 한다")]);
    // 바꾼 것도 기준을 넘거나, 아무것도 기준을 넘지 않으면 이야기가 되지 않는다.
    expect(check(sea({ ...dive, swaps: [{ from: 'pan', to: 'bowl' }] })).warnings).toEqual([expect.stringContaining('바꾼 것도 기준을 넘는다')]);
    expect(check(sea({ ...dive, limit: { label: '하루 기준', value: { kdri: 'sodium' } } })).warnings).toEqual(expect.arrayContaining([expect.stringContaining('기준을 넘는 음식이 없다')]));
    // 글에 박힌 영양 값은 음식 이름·구간 글에서도 막는다.
    expect(check(sea({ ...dive, zones: [{ before: 'cup', label: '중간', text: '여기부터 500mg 이에요' }] })).errors).toEqual([expect.stringContaining('장면 2 구간 1 글')]);
  });

  it('그림 표지의 이름 — 그리는 생물·깊이(기준 대비 %)·기준이 바뀌면 달라지고, 그림에 없는 것(덧말·구간)은 이름을 바꾸지 않는다', () => {
    const name = (scene: DiveScript) => mealStoryPosterName(resolveMealStory(sea(scene), foods, imageUrl).story);
    const a = name(dive);
    expect(name({ ...dive, note: '다른 덧말', zones: [] })).toBe(a);
    expect(name({ ...dive, items: items.map((it) => (it.id === 'cup' ? { ...it, creature: 'pho' } : it)) })).not.toBe(a);
    expect(name({ ...dive, items: items.map((it) => (it.id === 'cup' ? { ...it, value: sodium('sauce', 110) } : it)) })).not.toBe(a);
    expect(name({ ...dive, limit: { ...dive.limit, label: '기준' } })).not.toBe(a);
  });
});

describe('buildMealStoryFoods', () => {
  it('묶음은 제품 중앙값(같은 제품 두 번은 한 번) — 값을 적은 제품이 묶음보다 적으면 그 수를, 최소 수보다 적으면 값을 비운다', () => {
    const row = (name: string, per100: MealStoryPer100Type, category = '면류'): FoodRow => ({
      code: 'P108-000000001-0000',
      name,
      category,
      basis: '100g',
      per100,
    });
    const script = base({
      foods: [
        {
          id: 'wheat',
          label: '통밀 스파게티',
          group: { db: 'processed', all: ['통밀'], any: ['스파게티'], none: ['렌틸'], category: '면류', min: 2 },
        },
      ],
    });
    const { file, problems } = buildMealStoryFoods(script, {
      processed: [
        row('통밀 스파게티', { kcal: 295, fiberG: 10, sodiumMg: 5 }),
        row('통밀 스파게티', { kcal: 295, fiberG: 10, sodiumMg: 5 }),
        row('통밀스파게티', { kcal: 325, fiberG: null }),
        row('유기농 통밀 스파게티', { kcal: 350, fiberG: 8 }),
        row('렌틸 통밀 스파게티', { kcal: 334, fiberG: 5.9 }),
        row('통밀 스파게티 과자', { kcal: 480, fiberG: 6 }, '과자류'),
      ],
    });
    expect(problems).toEqual([]);
    expect(file.foods.wheat).toMatchObject({
      // 나트륨은 한 제품만 적었다 → 비운다(최소 2).
      per100: { kcal: 325, fiberG: 9, sodiumMg: null },
      matched: { count: 3, counts: { fiberG: 2 } },
    });
    expect(file.foods.wheat?.matched?.counts).toEqual({ fiberG: 2 });
  });

  // 제품을 견주는 편(마트에서 고르기) — 가공식품 전체판에서 분류와 포장 무게로 묶고, 낮은·높은 쪽 값을 뽑는다.
  const product = (i: number, over: Partial<FoodRow> = {}): FoodRow => ({
    code: 'P108-000000001-0000',
    name: `라면 ${i}`,
    category: '면류',
    rep: '라면',
    sub: '유탕면',
    basis: '100g',
    // 나트륨 1,000~1,490(10씩), 열량은 거꾸로 — 영양소마다 줄 세운 차례가 다르다.
    per100: { kcal: 500 - i, sodiumMg: 1000 + i * 10 },
    servingG: 120,
    serving: '120g',
    ...over,
  });
  const shelf = (): FoodRow[] => [
    ...Array.from({ length: 50 }, (_, i) => product(i)),
    // 같은 대표식품명이어도 소분류·무게가 다르면 다른 묶음이다.
    product(900, { name: '생라면', sub: '생면', per100: { kcal: 200, sodiumMg: 300 } }),
    product(901, { name: '작은 컵라면', servingG: 65, per100: { kcal: 450, sodiumMg: 2500 } }),
    product(902, { name: '라면 다섯 개 묶음', servingG: 600, per100: { kcal: 450, sodiumMg: 1500 } }),
    product(903, { name: '무게를 안 적은 라면', servingG: null, per100: { kcal: 450, sodiumMg: 9000 } }),
    product(904, { name: '라면 과자', rep: '스낵과자', sub: '과자', per100: { kcal: 480, sodiumMg: 700 } }),
  ];
  const ramen = { db: 'processed-full', rep: '라면', sub: '유탕면', weight: { min: 100, max: 140 } } as const;

  it('묶음을 분류(대표식품명·소분류)와 포장 무게로 고른다 — 출처 글에 묶음의 포장 무게와 한 번 먹는 양을 붙인다', () => {
    const script = base({ foods: [{ id: 'ramen', label: '라면', group: ramen }] });
    const { file, problems } = buildMealStoryFoods(script, { 'processed-full': shelf() });
    expect(problems).toEqual([]);
    expect(file.foods.ramen).toMatchObject({
      // 50개의 중앙값 — 나트륨 (1,240 + 1,250) / 2, 열량 (475 + 476) / 2.
      per100: { kcal: 475.5, sodiumMg: 1245 },
      provenance: "식약처 가공식품 DB 전체판 '라면 > 유탕면 · 포장 100~140g' 제품 50개의 중앙값 · 포장 무게 중앙값 120g · 1회 섭취참고량 120g",
      source: 'mfds-processed-full',
      matched: { count: 50 },
    });
    expect(file.foods.ramen?.matched).not.toHaveProperty('pick');
    // 이름 없이 분류만으로 고를 수 있다. 둘 다 없으면 형식 오류.
    expect(() => base({ foods: [{ id: 'x', label: 'x', group: { db: 'processed-full', sub: '유탕면' } }] })).toThrow(/이름\(all\)이나 대표식품명\(rep\)/);
    expect(() => base({ foods: [{ id: 'x', label: 'x', group: { db: 'processed-full', rep: '라면', weight: {} } }] })).toThrow(/min·max/);
  });

  it('낮은·높은 쪽 값(pick) — 그 영양소 순으로 세운 10%째·90%째, 다른 영양소는 비운다. 제품이 서른 개보다 적으면 내지 않는다', () => {
    const script = base({
      foods: [
        { id: 'low', label: '라면(낮은 제품)', group: { ...ramen, pick: { by: 'sodiumMg', at: 'low' } } },
        { id: 'high', label: '라면(높은 제품)', group: { ...ramen, pick: { by: 'sodiumMg', at: 'high' } } },
      ],
    });
    const { file, problems } = buildMealStoryFoods(script, { 'processed-full': shelf() });
    expect(problems).toEqual([]);
    // 50개 — 아래에서 10%째 = 여섯째(1,050), 위에서 10%째 = 마흔여섯째(1,450).
    expect(file.foods.low?.per100).toEqual({ kcal: null, carbG: null, proteinG: null, fatG: null, sugarG: null, fiberG: null, sodiumMg: 1050, potassiumMg: null, calciumMg: null, vitaminCMg: null });
    expect(file.foods.high?.per100.sodiumMg).toBe(1450);
    expect(file.foods.low?.provenance).toContain('제품 50개를 나트륨 순으로 세운 아래에서 10%째 값');
    expect(file.foods.high?.provenance).toContain('위에서 10%째 값');
    expect(file.foods.low?.matched?.pick).toBe('low');

    const few = buildMealStoryFoods(script, { 'processed-full': shelf().slice(0, 29) });
    expect(few.problems).toEqual([expect.stringContaining('low: 낮은·높은 쪽 값(pick)은 나트륨 값을 적은 제품이 30개 이상일 때만 낸다(29개)'), expect.stringContaining('high:')]);
    expect(few.file.foods.low).toBeUndefined();
  });

  it('원고가 읽는 표준데이터만 고른다 — 이 컴퓨터에 없는 파일은 이름으로 알린다(전체판은 따로 만들어야 한다)', () => {
    const script = base({
      foods: [
        { id: 'noodle', label: '국수', ref: { db: 'raw', code: 'R101-000000001-0000' } },
        { id: 'ramen', label: '라면', group: ramen },
        { id: 'herb', label: '허브', manual: { per100: { kcal: 30 }, source: 'my-book' } },
      ],
    });
    expect(foodDbsOf(script)).toEqual(['raw', 'processed-full']);
    expect(missingFoodFiles(script, { raw: [] })).toEqual(['mfds-processed-full.csv']);
    expect(missingFoodFiles(script, { raw: [], 'processed-full': [] })).toEqual([]);
    expect(buildMealStoryFoods(script, { raw: [] }).problems).toEqual(expect.arrayContaining([expect.stringContaining('ramen: mfds-processed-full.csv 이 없다')]));
  });

  it('표준데이터 읽기 — 가공식품의 분류(대표식품명·소분류)와 포장 무게(kg·L 은 g·ml 로), 1회 섭취참고량', () => {
    const csv = [
      '식품코드,식품명,식품대분류명,대표식품명,식품소분류명,영양성분함량기준량,나트륨(mg),1회 섭취참고량,식품중량',
      'P108-000000001-0001,봉지 라면,면류,라면,유탕면,100g,1500,"생·숙면 200g, 건면 100g",120g',
      'P114-000000001-0002,포기김치,절임류 또는 조림류,배추김치,김치,100g,600,40g,"1,000g"',
      'P114-000000001-0003,포기김치 대용량,절임류 또는 조림류,배추김치,김치,100g,620,40g,1.2kg',
      'P110-000000001-0004,양조간장,장류,간장,해당없음,100ml,6000,5ml,1.8L',
    ].join('\n');
    expect(foodRowsFromCsv(csv).map((r) => [r.name, r.rep, r.sub, r.servingG, r.serving])).toEqual([
      ['봉지 라면', '라면', '유탕면', 120, '생·숙면 200g, 건면 100g'],
      ['포기김치', '배추김치', '김치', 1000, '40g'],
      ['포기김치 대용량', '배추김치', '김치', 1200, '40g'],
      ['양조간장', '간장', '해당없음', 1800, '5ml'],
    ]);
  });

  it('음료 묶음 — 100ml 당 값이면 포장도 양도 ml 로 적는다. 이름 조건이 any 뿐이어도 출처 글이 깨지지 않는다', () => {
    const drink = (i: number, name: string, sugarG: number): FoodRow => ({
      code: 'P112-000000001-0000',
      name: `${name} ${i}`,
      category: '음료류',
      rep: '탄산음료',
      sub: '탄산음료',
      basis: '100ml',
      per100: { kcal: 40, sugarG },
      servingG: 355,
      serving: '200ml',
    });
    const script = base({
      foods: [{ id: 'soda', label: '콜라·사이다', group: { db: 'processed-full', rep: '탄산음료', any: ['콜라', '사이다'], none: ['제로'], weight: { min: 300, max: 360 } } }],
      recipe: undefined,
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'bars',
          title: '한 캔',
          bars: [
            { label: '넣은 당 하루 기준', value: { kdri: 'sugar' } },
            { label: '한 캔', value: { food: 'soda', nutrient: 'sugarG', grams: 355 } },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const built = buildMealStoryFoods(script, {
      'processed-full': [drink(1, '콜라', 10), drink(2, '사이다', 11), drink(3, '콜라', 12), drink(4, '제로 콜라', 0), drink(5, '오렌지 탄산', 13)],
    });
    expect(built.problems).toEqual([]);
    expect(built.file.foods.soda).toMatchObject({
      per100: { sugarG: 11 },
      basis: '100ml',
      provenance: "식약처 가공식품 DB 전체판 '탄산음료 · 콜라|사이다 · 포장 300~360ml' 제품 3개의 중앙값 · 포장 용량 중앙값 355ml · 1회 섭취참고량 200ml",
    });
    const { story, issues } = resolveMealStory(script, built.file, imageUrl);
    expect(issues).toEqual([]);
    const bars = sceneOf(story.scenes, 'bars');
    // 당류의 섭취기준은 에너지 비율이라 2,000kcal 로 환산한 첨가당 50g — 가정을 기준 글에 밝힌다.
    expect(bars.bars[0]!.figure).toMatchObject({
      value: 50,
      unit: 'g',
      basis: '넣은 당(첨가당) 하루 기준(이보다 적게)',
      detail: '하루 2,000kcal 일 때 · 에너지의 10% 이내',
      sources: ['kdri-2020'],
    });
    expect(bars.bars[1]!.figure).toMatchObject({ value: 39, unit: 'g', basis: '콜라·사이다 355ml' });
    // 주제가 당류인 편 — 형식이 받는다(영양 탭에 줄이 없어 내 기록에는 잇지 않는다).
    expect(base({ topic: { nutrient: 'sugar', direction: 'reduce' } }).topic).toEqual({ nutrient: 'sugar', direction: 'reduce' });
  });

  it('화면 덧말 — 값을 적은 제품이 눈에 띄게 적을 때만 밝히고(열에 아홉 아래), 낮은·높은 쪽 값이면 중앙값이라 하지 않는다', () => {
    const script = base({
      foods: [
        { id: 'box', label: '도시락', group: { db: 'processed-full', rep: '도시락' } },
        { id: 'low', label: '라면(낮은 제품)', group: { ...ramen, pick: { by: 'sodiumMg', at: 'low' } } },
      ],
      recipe: undefined,
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'bars',
          title: '견주기',
          bars: [
            { label: '도시락 한 개', value: { food: 'box', nutrient: 'sodiumMg', grams: 400 } },
            { label: '낮은 라면 한 봉', value: { food: 'low', nutrient: 'sodiumMg', grams: 100 } },
            { label: '낮은 라면의 열량', value: { food: 'low', nutrient: 'kcal', grams: 100 } },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const file: MealStoryFoodsFileType = {
      generatedBy: 'build:meal-stories',
      foods: {
        // 1,656개 중 1,655개가 나트륨을 적었다 — 덧말로 붙이지 않는다.
        box: { per100: { sodiumMg: 305 }, basis: '100g', provenance: '도시락 1,656개', source: 'mfds-processed-full', matched: { count: 1656, names: [], counts: { sodiumMg: 1655 } } },
        // 547개 중 300개만 — 밝힌다(고른 값).
        low: { per100: { kcal: null, sodiumMg: 1028 }, basis: '100g', provenance: '라면 547개', source: 'mfds-processed-full', matched: { count: 547, names: [], counts: { sodiumMg: 300 }, pick: 'low' } },
      },
    };
    const { story, issues } = resolveMealStory(script, file, imageUrl);
    const bars = sceneOf(story.scenes, 'bars');
    expect(bars.bars[0]!.figure).toMatchObject({ value: 1220, basis: '도시락 400g', detail: null, sources: ['mfds-processed-full'] });
    expect(bars.bars[1]!.figure).toMatchObject({ value: 1028, detail: '라면(낮은 제품)의 나트륨 값은 표시한 제품 300개에서 고른 값이에요' });
    // 낮은 쪽 값을 뽑은 묶음은 그 영양소만 값이 있다.
    expect(bars.bars[2]!.figure.value).toBeNull();
    expect(issues).toEqual(['장면 2(bars) 막대 3: 라면(낮은 제품) 의 열량 값이 없다']);
    expect(story.sources.find((s) => s.id === 'mfds-processed-full')?.label).toContain('가공식품 전체판');
  });
});

describe('음식 한 그릇(dish)', () => {
  // 같은 이름(우동)이 조사 종류마다 여러 행이다 — 분석한 한 그릇만 쓴다.
  const dish = (over: Partial<FoodRow>): FoodRow => ({
    code: 'D303-164430000-0001',
    name: '우동_중식',
    category: '면 및 만두류',
    basis: '100g',
    per100: { kcal: 65, sodiumMg: 340 },
    servingG: 1000,
    origin: '외식(분석함량)',
    ...over,
  });
  const script = (code = 'D303-164430000-0001') =>
    base({
      foods: [
        { id: 'udon', label: '우동(중식)', ref: { db: 'dish', code } },
        { id: 'noodle', label: '국수', ref: { db: 'raw', code: 'R101-000000001-0000' } },
      ],
      recipe: undefined,
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'bars',
          title: '한 그릇',
          bars: [
            { label: '성인 기준', value: { kdri: 'sodium' } },
            { label: '우동 한 그릇', value: { dish: 'udon', nutrient: 'sodiumMg' }, aside: { dish: 'udon', nutrient: 'kcal' }, highlight: true },
          ],
        },
        {
          type: 'lineup',
          title: '면 요리',
          rows: [
            { label: '우동', value: { dish: 'udon', nutrient: 'sodiumMg' } },
            { label: '우동 반', sub: '국물 남김', value: { dish: 'udon', nutrient: 'kcal' } },
            { label: '국수 한 그릇?', value: { dish: 'noodle', nutrient: 'kcal' } },
            { label: '국수 100g', value: { food: 'noodle', nutrient: 'kcal', grams: 100 } },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });

  it('빌더 — 분석한 한 그릇만 받고(외식·가정식), 그 무게를 foods.json 에 싣는다. 급식·산출·간편조리세트·무게 없는 행은 막는다', () => {
    const ok = buildMealStoryFoods(script(), { dish: [dish({})], raw: [{ code: 'R101-000000001-0000', name: '국수', category: '곡류', basis: '100g', per100: { kcal: 350 } }] });
    expect(ok.problems).toEqual([]);
    expect(ok.file.foods.udon).toEqual({
      per100: { kcal: 65, sodiumMg: 340 },
      basis: '100g',
      provenance: "식약처 음식 표준데이터 D303-164430000-0001 '우동_중식' · 외식(분석함량) · 한 그릇 1,000g",
      source: 'mfds-dish',
      servingG: 1000,
    });
    // 원재료 식품에는 한 그릇 무게를 싣지 않는다.
    expect(ok.file.foods.noodle).not.toHaveProperty('servingG');

    expect(dishProblem(dish({}))).toBeNull();
    expect(dishProblem(dish({ origin: '가정식(분석 함량)' }))).toBeNull();
    expect(dishProblem(dish({ origin: '초등학교급식(재료량 기반 산출 함량)' }))).toContain('분석한 한 그릇이 아니다');
    expect(dishProblem(dish({ origin: '외식(프랜차이즈 등 업체 제공 영양정보)' }))).toContain('분석한 한 그릇이 아니다');
    expect(dishProblem(dish({ name: '우동_간편조리세트_쫄우동', servingG: 1138 }))).toContain('간편조리세트');
    expect(dishProblem(dish({ servingG: 100 }))).toContain('한 그릇 무게가 없다');
    expect(dishProblem(dish({ servingG: null }))).toContain('한 그릇 무게가 없다');
    const bad = buildMealStoryFoods(script(), { dish: [dish({ origin: '산업체급식(재료량 기반 산출 함량)' })], raw: [] });
    expect(bad.problems).toEqual(expect.arrayContaining([expect.stringContaining("udon: '우동_중식' — 분석한 한 그릇이 아니다")]));
    expect(bad.file.foods.udon).toBeUndefined();
  });

  it('표준데이터 읽기 — 식품중량의 숫자와 식품기원명을 함께 읽는다(900g · 810ml · 빈 칸)', () => {
    const csv = [
      '식품코드,식품명,식품기원명,식품대분류명,영양성분함량기준량,에너지(kcal),나트륨(mg),식품중량',
      'D303-172040000-0001,짬뽕_굴,외식(분석함량),면 및 만두류,100g,76,296,900g',
      'D703-172000000-0001,짬뽕,산업체급식(재료량 기반 산출 함량),면 및 만두류,100ml,61,125,810ml',
      'D303-172260000-0001,짬뽕_백짬뽕,외식(분석함량),면 및 만두류,100g,63,280,',
    ].join('\n');
    expect(foodRowsFromCsv(csv).map((r) => [r.name, r.origin, r.servingG, r.per100.sodiumMg])).toEqual([
      ['짬뽕_굴', '외식(분석함량)', 900, 296],
      ['짬뽕', '산업체급식(재료량 기반 산출 함량)', 810, 125],
      ['짬뽕_백짬뽕', '외식(분석함량)', null, 280],
    ]);
  });

  it('가리킴 — 한 그릇 값 = 100g당 × 표준데이터의 한 그릇 무게, 줄 세우기는 옆 글을 안 적어도 그 무게를 보인다. 무게 없는 식품은 issues', () => {
    const built = buildMealStoryFoods(script(), { dish: [dish({})], raw: [{ code: 'R101-000000001-0000', name: '국수', category: '곡류', basis: '100g', per100: { kcal: 350 } }] });
    const { story, issues } = resolveMealStory(script(), built.file, imageUrl);
    const bars = sceneOf(story.scenes, 'bars');
    expect(bars.bars[1]!.figure).toMatchObject({ value: 3400, unit: 'mg', basis: '우동(중식) 한 그릇 1,000g', sources: ['mfds-dish'] });
    expect(bars.bars[1]!.aside).toMatchObject({ label: '열량', figure: { value: 650, unit: 'kcal' } });
    const lineup = sceneOf(story.scenes, 'lineup');
    expect(lineup.rows.map((r) => [r.label, r.sub, r.figure.value])).toEqual([
      ['우동', '1,000g', 3400],
      // 원고가 옆 글을 적었으면 그것을 쓴다.
      ['우동 반', '국물 남김', 650],
      // 원재료 식품을 한 그릇으로 가리키면 값을 내지 않는다.
      ['국수 한 그릇?', null, null],
      ['국수 100g', null, 350],
    ]);
    expect(issues).toEqual(['장면 3(lineup) 줄 3: 국수 의 한 그릇 무게가 없다 — 음식 표준데이터(ref.db dish)의 식품만 한 그릇으로 가리킨다']);
    expect(story.sources.map((s) => s.id)).toEqual(expect.arrayContaining(['mfds-dish', 'kdri-2020']));
  });
});

describe('checkMealStory', () => {
  const loaded = (script: MealStoryScriptType): LoadedMealStory => ({
    ...resolveMealStory(script, foods, imageUrl),
    script,
    dir: '/x',
  });

  it('효능 단정·글에 박힌 영양 값은 오류, 게시하려면 검수일·표지', () => {
    const script = base({
      status: 'published',
      summary: '고혈압을 예방해요',
      scenes: [
        { type: 'cover', kicker: '시험', title: '나트륨 2300mg 줄이기' },
        { type: 'list', title: '방법', items: [{ title: '국물 남기기' }, { title: '1인분만' }] },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const r = checkMealStory(loaded(script));
    expect(r.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('질병 예방을 단정하지 않는다'),
        expect.stringContaining('영양 값은 글에 적지 않고'),
        expect.stringContaining('검수일'),
        expect.stringContaining('표지 사진'),
      ]),
    );
    // '1인분'은 양을 세는 말이라 숫자 경고가 아니다.
    expect(r.warnings.some((w) => w.includes('1인분만'))).toBe(false);
    // 손으로 적은 값은 사람 확인 목록에.
    expect(r.review.some((x) => x.includes('허브') && x.includes('손으로 적은 값'))).toBe(true);
  });

  it('줄 세우기 — 이름과 옆 글이 길면 영상 경고, 가장 작은 값·큰 값을 사람 확인 목록에 찍는다(제목의 말과 맞춰 보게)', () => {
    const script = base({
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'lineup',
          title: '면끼리',
          rows: [
            { label: '국수', value: { food: 'noodle', nutrient: 'kcal', grams: 100 } },
            { label: '이름이 꽤 긴 소스 이름', sub: '한 병에 150g 들어 있음', value: { food: 'sauce', nutrient: 'kcal', grams: 150 } },
            { label: '허브', value: { food: 'herb', nutrient: 'kcal', grams: 10 } },
            { label: '국수 반', sub: '50g', value: { food: 'noodle', nutrient: 'kcal', grams: 50 } },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    const r = checkMealStory(loaded(script));
    expect(r.errors).toEqual([]);
    expect(r.warnings.filter((w) => w.includes('영상에서'))).toEqual([expect.stringContaining('장면 2 줄 2 이름')]);
    expect(r.review).toEqual(expect.arrayContaining([expect.stringContaining("장면 2 '면끼리': 가장 작은 값 허브 3kcal · 가장 큰 값 국수 350kcal (약 117배)")]));
    // 글에 박힌 영양 값은 줄 이름에서도 막는다(양 — 그램 — 은 괜찮다).
    const bad = base({
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        {
          type: 'lineup',
          title: '면끼리',
          rows: [
            { label: '국수 350kcal', value: { food: 'noodle', nutrient: 'kcal', grams: 100 } },
            { label: '소스', value: { food: 'sauce', nutrient: 'kcal', grams: 150 } },
            { label: '허브', value: { food: 'herb', nutrient: 'kcal', grams: 10 } },
            { label: '국수 반', value: { food: 'noodle', nutrient: 'kcal', grams: 50 } },
          ],
        },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    expect(checkMealStory(loaded(bad)).errors).toEqual([expect.stringContaining('장면 2 줄 1 이름')]);
  });

  it('머리말이 다른 편과 같으면 경고 — 목록 카드는 머리말로 구분한다(머리말이 없는 편·혼자인 머리말은 조용히)', () => {
    const kickers = new Map<string, string | null>([
      ['noodles', '열량 줄이기'],
      ['rice', '열량 줄이기'],
      ['pasta', '나트륨 줄이기'],
      ['bare', null],
    ]);
    expect(kickerClashWarnings('noodles', kickers)).toEqual([expect.stringContaining("머리말 '열량 줄이기' 이 다른 편(rice)과 같다")]);
    expect(kickerClashWarnings('rice', kickers)).toEqual([expect.stringContaining('다른 편(noodles)')]);
    expect(kickerClashWarnings('pasta', kickers)).toEqual([]);
    expect(kickerClashWarnings('bare', kickers)).toEqual([]);
    expect(kickerClashWarnings('unknown', kickers)).toEqual([]);
  });

  it('그림체 — 안 적으면 종이 오리기(paper), 칠판(chalk)은 레시피 장면을 못 그려 점검이 막는다', () => {
    expect(resolveMealStory(base(), foods, imageUrl).story.look).toBe('paper');
    const chalk = base({ look: 'chalk' });
    expect(resolveMealStory(chalk, foods, imageUrl).story.look).toBe('chalk');
    expect(checkMealStory(loaded(chalk)).errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("장면 4(step): 그림체 'chalk' 는 이 장면을 그리지 못한다"),
        expect.stringContaining('장면 5(nutrition)'),
      ]),
    );
    // 종이 오리기는 모든 장면을 그린다.
    expect(checkMealStory(loaded(base())).errors.filter((e) => e.includes('그림체'))).toEqual([]);
    // 레시피 없이 메뉴를 견주는 편은 칠판으로 쓸 수 있다.
    const menus = base({
      look: 'chalk',
      recipe: undefined,
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        { type: 'list', title: '방법', items: [{ title: '하나' }, { title: '둘' }] },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
    });
    expect(checkMealStory(loaded(menus)).errors).toEqual([]);
  });

  it('그림 표지(poster) — 목록·공유의 표지는 사진이 먼저, 없으면 그림. 영상의 표지 장면에는 넣지 않는다. 이름의 해시가 원고와 다르면 오류', () => {
    const anyImage = (f: string) => `/img/${f}`;
    // 레시피 없이 메뉴를 견주는 편.
    const menus = (over: Partial<MealStoryScriptType> = {}) =>
      base({
        recipe: undefined,
        scenes: [
          { type: 'cover', kicker: '외식 시험', title: '시험 표지' },
          { type: 'list', title: '방법', items: [{ title: '하나' }, { title: '둘' }] },
          { type: 'outro', title: '끝', actions: ['log', 'share'] },
        ],
        ...over,
      });
    const name = mealStoryPosterName(resolveMealStory(menus(), foods, anyImage).story);
    expect(name).toMatch(/^poster-[0-9a-f]{8}\.jpg$/);
    // 같은 원고면 같은 이름, 제목이 바뀌면 다른 이름. 마무리 단추처럼 그림에 없는 것은 이름을 바꾸지 않는다.
    expect(mealStoryPosterName(resolveMealStory(menus({ poster: name }), foods, anyImage).story)).toBe(name);
    const retitled = menus();
    retitled.scenes[0] = { type: 'cover', kicker: '외식 시험', title: '다른 제목' };
    expect(mealStoryPosterName(resolveMealStory(retitled, foods, anyImage).story)).not.toBe(name);

    const withPoster = resolveMealStory(menus({ poster: name }), foods, anyImage);
    expect(withPoster.story.coverUrl).toBe(`/img/${name}`);
    expect(withPoster.listItem.coverUrl).toBe(`/img/${name}`);
    expect(sceneOf(withPoster.story.scenes, 'cover').image).toBeNull();
    // 사진 표지가 있으면 사진이 먼저(영상의 표지 장면에도 사진).
    const both = resolveMealStory(menus({ poster: name, cover: 'cover.jpg' }), foods, anyImage);
    expect(both.story.coverUrl).toBe('/img/cover.jpg');
    expect(sceneOf(both.story.scenes, 'cover').image).toBe('/img/cover.jpg');
    // 파일이 없으면 가리킴 오류.
    expect(resolveMealStory(menus({ poster: name }), foods, imageUrl).issues).toEqual([expect.stringContaining(`그림 표지: 사진 '${name}'`)]);

    const check = (script: MealStoryScriptType) => checkMealStory({ ...resolveMealStory(script, foods, anyImage), script, dir: '/x' }).errors;
    const live = { status: 'published', reviewedAt: '2026-11-20' } as const;
    // 레시피 없는 편은 그림 표지로 게시할 수 있다. 표지가 아예 없으면 오류.
    expect(check(menus({ ...live, poster: name }))).toEqual([]);
    expect(check(menus({ ...live }))).toEqual([expect.stringContaining('표지가 있어야 한다')]);
    // 제목을 고치고 그림 표지를 다시 만들지 않았다.
    expect(check(menus({ ...live, poster: 'poster-00000000.jpg' }))).toEqual([expect.stringContaining("그림 표지 'poster-00000000.jpg' 가 지금 원고")]);
    // 레시피가 있는 편은 그림 표지가 있어도 사진 표지가 있어야 게시한다(직접 만들어 본 사진).
    const recipePoster = mealStoryPosterName(resolveMealStory(base(), foods, anyImage).story);
    expect(check(base({ ...live, poster: recipePoster }))).toEqual(expect.arrayContaining([expect.stringContaining('표지 사진(cover)')]));
    // 초안은 표지가 없으면 경고(만들 이름과 함께), 그림 표지를 넣으면 경고가 없다 — 레시피 편도.
    const noCover = (script: MealStoryScriptType) =>
      checkMealStory({ ...resolveMealStory(script, foods, anyImage), script, dir: '/x' }).warnings.filter((w) => w.startsWith('표지가 없다'));
    expect(noCover(base())).toEqual([expect.stringContaining(recipePoster)]);
    expect(noCover(base({ poster: recipePoster }))).toEqual([]);
    expect(noCover(base({ cover: 'cover.jpg' }))).toEqual([]);
  });

  it('영상 틀의 한도 — 형식은 통과해도 영상에서 글씨가 작아지거나 잘리는 원고는 경고로 알린다', () => {
    const fine = checkMealStory(loaded(base()));
    expect(fine.warnings.filter((w) => w.includes('영상에서'))).toEqual([]);

    const script = base({
      scenes: [
        { type: 'cover', kicker: '시험', title: '표지 제목은 세 줄이 되어도 괜찮은 큰 카드예요' },
        {
          type: 'bars',
          title: '머리 제목이 두 줄을 넘을 만큼 아주 긴 막대 장면',
          bars: [
            { label: '이름표가 값 쪽지와 겹칠 만큼 아주 긴 막대', value: { food: 'sauce', nutrient: 'sodiumMg', grams: 150 } },
            { label: '직접', value: { recipe: 'sodiumMg' } },
          ],
        },
        {
          type: 'list',
          title: '방법',
          items: [
            { title: '하나', text: '두 줄까지는 보이는 길이의 설명이라 경고하지 않아요 괜찮아요' },
            { title: '둘', text: '두 줄을 넘는 설명은 영상에서 끝이 잘려요 그래서 미리 알려 줘요 이만큼 길면 넘쳐요 정말로 넘쳐요' },
          ],
        },
        { type: 'ingredients', title: '재료' },
        { type: 'outro', title: '끝', actions: ['share'] },
      ],
      recipe: {
        name: '시험 국수',
        servings: 2,
        dishType: 'noodle',
        ingredients: Array.from({ length: 10 }, (_, i) => ({ food: 'noodle', grams: 10, label: `재료 ${i + 1}` })),
        steps: [{ text: '삶는다' }],
      },
    });
    const r = checkMealStory(loaded(script));
    const motion = r.warnings.filter((w) => w.includes('영상에서'));
    expect(motion).toEqual([
      expect.stringContaining('장면 2 제목'),
      expect.stringContaining('장면 2 막대 1 이름'),
      expect.stringContaining('장면 3 항목 2 설명'),
      expect.stringContaining('장면 4 재료: 10개'),
    ]);
    // 한도는 경고일 뿐 — 글로 보기에는 다 보이므로 오류로 막지 않는다.
    expect(r.errors.filter((e) => e.includes('영상에서'))).toEqual([]);
  });
});

describe('바꿔 보기(swap) — 냉장고 그림체', () => {
  // 레시피 국수 200g + 소스 100g + 허브 10g(2인분). 소스 대신 간장, 국수 대신 곤약·양배추.
  const swapFoods: MealStoryFoodsFileType = {
    generatedBy: 'build:meal-stories',
    foods: {
      ...foods.foods,
      konjac: { per100: { kcal: 7, proteinG: 0, sodiumMg: 2 }, basis: '100g', provenance: '원재료 곤약', source: 'mfds-raw' },
      cabbage: { per100: { kcal: 19, proteinG: 1, sodiumMg: 7 }, basis: '100g', provenance: '원재료 양배추', source: 'mfds-raw' },
      soy: { per100: { kcal: 103, proteinG: 9, sodiumMg: 4783 }, basis: '100g', provenance: '성분표 간장', source: 'mfds-raw' },
    },
  };
  const swapScript = (scene: Record<string, unknown>, over: Partial<MealStoryScriptType> = {}) =>
    base({
      look: 'fridge',
      foods: [
        ...base().foods,
        { id: 'konjac', label: '곤약면', ref: { db: 'raw', code: 'R102-000000001-0000' } },
        { id: 'cabbage', label: '양배추', ref: { db: 'raw', code: 'R106-000000001-0000' } },
        { id: 'soy', label: '진간장', ref: { db: 'raw', code: 'R118-000000001-0000' } },
      ],
      scenes: [
        { type: 'cover', kicker: '시험', title: '시험 표지' },
        scene as MealStoryScriptType['scenes'][number],
        { type: 'nutrition', title: '영양', nutrients: ['kcal', 'proteinG', 'sodiumMg'] },
        { type: 'outro', title: '끝', actions: ['record'] },
      ],
      ...over,
    });
  const fridgeScene = {
    type: 'swap',
    title: '없는 건 바꿔요',
    basis: '시험 국수 1인분',
    shelves: [
      { shelf: 'top', items: [{ ingredient: 'noodle', item: 'somen' }] },
      { shelf: 'door', items: [{ ingredient: 'sauce', label: '소스', item: 'gochujang' }, { ingredient: 'herb' }] },
    ],
    slots: [
      {
        ingredient: 'noodle',
        missing: '국수가 없으면',
        options: [
          { food: 'konjac', grams: 200, label: '곤약면', item: 'konjac' },
          { food: 'cabbage', grams: 150, label: '양배추', sub: '한 줌' },
        ],
      },
      { ingredient: 'sauce', missing: '소스가 없으면', options: [{ food: 'soy', grams: 20, label: '진간장', sub: '1큰술' }] },
    ],
    courses: [
      { name: '기본', picks: {} },
      { name: '가볍게', say: '곤약면으로', picks: { noodle: 'konjac' } },
    ],
  };

  it('그림 표지의 이름 — 표지에 그리는 자석(레시피 재료 ⇄ 대신 넣을 첫째 것)이 바뀌면 바뀌고, 그리지 않는 것은 바꾸지 않는다', () => {
    const nameOf = (scene: Record<string, unknown>) => mealStoryPosterName(resolveMealStory(swapScript(scene), swapFoods, imageUrl).story);
    const [slot, ...rest] = fridgeScene.slots;
    const [first, second] = slot!.options;
    const name = nameOf(fridgeScene);
    expect(nameOf({ ...fridgeScene, slots: [{ ...slot, options: [second, first] }, ...rest], courses: [] })).not.toBe(name);
    expect(nameOf({ ...fridgeScene, slots: [{ ...slot, options: [first] }, ...rest], courses: [] })).toBe(name);
  });

  it('조합마다의 한 그릇 값 — 레시피 그대로는 영양정보와 같고, 바꾼 것은 그 재료만 대신 넣어 같은 계산(같은 반올림)으로 낸다', () => {
    const r = resolveMealStory(swapScript(fridgeScene), swapFoods, imageUrl);
    expect(r.issues).toEqual([]);
    const sc = sceneOf(r.story.scenes, 'swap');
    // 칸마다 고를 수(레시피 그대로 + 대신 넣을 것)의 곱 — 3 × 2.
    expect(Object.keys(sc.combos).sort()).toEqual(['00', '01', '10', '11', '20', '21']);
    const nutrition = sceneOf(r.story.scenes, 'nutrition');
    const row = (k: string) => nutrition.rows.find((x) => x.key === k)?.figure.value;
    expect(sc.combos['00']).toEqual({ name: '시험 국수', kcal: row('kcal'), proteinG: row('proteinG'), sodiumMg: row('sodiumMg') });
    // 국수 200g(350kcal/100g) → 곤약면 200g(7kcal/100g): (14 + 소스 70 + 허브 3) ÷ 2인분 = 43.5 → 44kcal.
    expect(sc.combos['10']).toMatchObject({ name: '시험 국수(곤약면)', kcal: 44 });
    // 소스 100g(600mg/100g) → 간장 20g(4,783mg/100g): (10 + 956.6) ÷ 2 = 483mg.
    expect(sc.combos['01']).toMatchObject({ name: '시험 국수(진간장)', sodiumMg: 483 });
    expect(sc.combos['21']?.name).toBe('시험 국수(양배추·진간장)');
    // 냉장고 — 칸마다 레시피 재료, 바꿀 수 있는 재료는 칸(slot)의 차례. 이름은 원고가 적은 짧은 이름 또는 재료 이름, 양은 레시피 그램.
    expect(sc.shelves).toEqual([
      { shelf: 'top', items: [{ label: '국수 200g', amount: '200g', item: 'somen', slot: 0 }] },
      {
        shelf: 'door',
        items: [
          { label: '소스', amount: '100g', item: 'gochujang', slot: 1 },
          { label: '허브 조금', amount: '10g', item: null, slot: null },
        ],
      },
    ]);
    // 대신 넣을 것의 양은 서버가 붙인다(옆 말 + 그램). options[0] 은 레시피 그대로.
    expect(sc.slots[0]!.options.map((o) => [o.label, o.amount, o.item])).toEqual([
      ['국수 200g', '200g', 'somen'],
      ['곤약면', '200g', 'konjac'],
      ['양배추', '한 줌 150g', null],
    ]);
    expect(sc.courses).toEqual([
      { name: '기본', say: null, pick: '00' },
      { name: '가볍게', say: '곤약면으로', pick: '10' },
    ]);
    // 기록용 — 조합의 영양 표 전체(레시피 영양과 같은 줄)와 재료 이름.
    expect(r.swapNutrition['10']?.rows.map((x) => x.key)).toEqual(r.story.recipe?.nutrition.map((x) => x.key));
    expect(r.swapNutrition['10']?.foods).toEqual(['곤약면', '소스', '허브']);
  });

  it('못 푸는 바꿔 보기 — 칸에 안 놓은 재료·레시피에 없는 재료·없는 대신·조합이 너무 많은 것은 issues', () => {
    const missing = resolveMealStory(
      swapScript({ ...fridgeScene, shelves: [{ shelf: 'top', items: [{ ingredient: 'noodle' }] }] }),
      swapFoods,
      imageUrl,
    );
    expect(missing.issues.some((i) => i.includes('냉장고 칸에 놓지 않았다'))).toBe(true);
    const wrong = resolveMealStory(
      swapScript({
        ...fridgeScene,
        slots: [{ ingredient: 'rice', missing: '밥이 없으면', options: [{ food: 'konjac', grams: 100, label: '곤약' }] }],
        courses: [{ name: '틀림', picks: { noodle: 'soy' } }],
      }),
      swapFoods,
      imageUrl,
    );
    expect(wrong.issues.some((i) => i.includes("바꿀 재료 'rice' 가 레시피에 없다"))).toBe(true);
    expect(wrong.issues.some((i) => i.includes("'noodle' 는 바꿀 재료가 아니다"))).toBe(true);
    // 칸 다섯 × 대신 셋 = 4^5 = 1,024가지 — 상한(256)을 넘으면 조합을 내지 않는다.
    const many = resolveMealStory(
      swapScript({
        ...fridgeScene,
        slots: ['noodle', 'sauce', 'herb', 'noodle', 'sauce'].map((ingredient) => ({
          ingredient,
          missing: '없으면',
          options: ['konjac', 'cabbage', 'soy'].map((food) => ({ food, grams: 10, label: food.slice(0, 4) })),
        })),
      }),
      swapFoods,
      imageUrl,
    );
    expect(many.issues.some((i) => i.includes('조합이 1024가지'))).toBe(true);
    expect(many.issues.some((i) => i.includes('두 번 바꾼다'))).toBe(true);
    expect(Object.keys(sceneOf(many.story.scenes, 'swap').combos)).toEqual([]);
  });

  it('점검 — 냉장고에는 바꿔 보기가 있어야 하고(하나만), 바꿔 보기는 냉장고만 그린다. 바꾼 차이와 조합을 사람 확인 목록에', () => {
    const loaded = (script: MealStoryScriptType): LoadedMealStory => ({ ...resolveMealStory(script, swapFoods, imageUrl), script, dir: '/x' });
    const ok = checkMealStory(loaded(swapScript(fridgeScene)), { foodsFile: swapFoods });
    expect(ok.errors).toEqual([]);
    expect(ok.review.some((l) => l.includes('국수가 없으면 → 곤약면 200g: 열량'))).toBe(true);
    expect(ok.review.some((l) => l.includes("조합 '가볍게'(10)") && l.includes("기록 이름 '시험 국수(곤약면)'"))).toBe(true);
    const paper = checkMealStory(loaded(swapScript(fridgeScene, { look: 'paper' })), { foodsFile: swapFoods });
    expect(paper.errors.some((e) => e.includes("그림체 'paper' 는 이 장면을 그리지 못한다"))).toBe(true);
    const empty = checkMealStory(
      loaded(swapScript({ type: 'list', title: '요령', items: [{ title: '하나' }, { title: '둘' }] })),
      { foodsFile: swapFoods },
    );
    expect(empty.errors.some((e) => e.includes("그림체 'fridge' 에는 바꿔 보기(swap) 장면이 있어야 한다"))).toBe(true);
  });
});

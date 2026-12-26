import { MEAL_STORY_LOOK_SCENES, mealStoryPosterName } from './meal-story.defs.js';
import type { LoadedMealStory } from './meal-story.store.js';
import type { MealStoryFoodsFileType } from './meal-story.script.js';

// 건강식단 스토리 내용 점검 — check:meal-stories 와 내용 테스트(meal-story.content.test)가 같이 쓴다. 형식(zod)·가리킴
// (resolve issues) 다음 단계: 건강 정보 말투, 숫자가 글에 박히지 않았는지, 게시 조건, 사람이 확인할 값 목록.

export interface MealStoryCheckResult {
  errors: string[];
  warnings: string[];
  /** 사람이 원본과 맞춰 볼 것 — 식품 값의 출처, 손으로 적은 값. */
  review: string[];
}

// 효능을 단정하는 말 — 식단 정보는 '도움이 될 수 있다'까지만(식품 표시·광고 기준과 같은 결).
const CLAIM_PATTERNS: readonly { re: RegExp; why: string }[] = [
  { re: /치료|완치|낫(는|게|습)|고쳐/, why: '치료 효과를 말하지 않는다' },
  { re: /예방(된|합니|해 ?줘|해요|할 ?수)/, why: '질병 예방을 단정하지 않는다' },
  { re: /특효|만병|기적|신비/, why: '과장 표현' },
  { re: /해독|디톡스|독소/, why: '근거가 약한 해독 표현' },
  { re: /살(이)? ?(쫙|쭉)?빠(진|져|지|집)|다이어트 ?효과/, why: '체중 감량을 단정하지 않는다' },
  { re: /무조건|절대(로)? ?(먹|드)|100 ?%/, why: '단정 표현' },
];
// 영양 값 단위가 글에 박힌 숫자 — 값은 figure(kdri·food·recipe·value+source)로 가리킨다.
const NUMBER_IN_TEXT = /\d[\d,.]*\s*(mg|㎎|kcal|칼로리|μg)/i;

const MAX_IMAGE_BYTES = 600_000;
const MAX_IMAGE_EDGE = 1600;

interface TextField {
  where: string;
  text: string;
  /** 레시피 단계·재료처럼 양(그램·분)을 적어도 되는 글. */
  quantities: boolean;
}

const textFields = (s: LoadedMealStory): TextField[] => {
  const out: TextField[] = [
    { where: '제목', text: s.script.title, quantities: false },
    { where: '요약', text: s.script.summary, quantities: false },
  ];
  s.script.scenes.forEach((sc, i) => {
    const w = `장면 ${i + 1}`;
    const add = (part: string, text: string | undefined, quantities = false) => {
      if (text) out.push({ where: `${w} ${part}`, text, quantities });
    };
    switch (sc.type) {
      case 'cover':
        add('머리말', sc.kicker);
        add('제목', sc.title);
        add('부제', sc.subtitle);
        break;
      case 'stat':
        add('제목', sc.title);
        add('덧말', sc.note);
        sc.figures.forEach((f, k) => add(`숫자 ${k + 1} 이름`, f.label, true));
        break;
      case 'bars':
        add('제목', sc.title);
        add('덧말', sc.note);
        sc.bars.forEach((b, k) => add(`막대 ${k + 1} 이름`, b.label, true));
        break;
      case 'lineup':
        add('제목', sc.title);
        add('잣대', sc.basis, true);
        add('덧말', sc.note);
        sc.rows.forEach((r, k) => {
          add(`줄 ${k + 1} 이름`, r.label, true);
          add(`줄 ${k + 1} 양`, r.sub, true);
        });
        break;
      case 'journey':
        add('제목', sc.title);
        add('잣대', sc.basis);
        add('덧말', sc.note);
        add('기준 이름', sc.limit.label, true);
        add('견줄 하루 이름', sc.versus?.label);
        sc.stops.forEach((st, k) => {
          add(`정류장 ${k + 1} 때`, st.label);
          add(`정류장 ${k + 1} 이름`, st.name, true);
          add(`정류장 ${k + 1} 옆 글`, st.sub, true);
        });
        break;
      case 'spread':
        add('제목', sc.title);
        add('잣대', sc.basis);
        add('덧말', sc.note);
        add('견줄 상 이름', sc.versus?.label);
        sc.dishes.forEach((d, k) => {
          add(`그릇 ${k + 1} 이름`, d.label, true);
          add(`그릇 ${k + 1} 옆 글`, d.sub, true);
        });
        break;
      case 'board':
        add('제목', sc.title);
        add('잣대', sc.basis);
        add('덧말', sc.note);
        add('기준 이름', sc.limit.label, true);
        sc.items.forEach((it, k) => {
          add(`항목 ${k + 1} 이름`, it.label, true);
          add(`항목 ${k + 1} 옆 글`, it.sub, true);
        });
        break;
      case 'balance':
        add('제목', sc.title);
        add('잣대', sc.basis, true);
        add('덧말', sc.note);
        [sc.reference, ...sc.options].forEach((it) => add('음식', it.short));
        break;
      case 'dive':
        add('제목', sc.title);
        add('잣대', sc.basis);
        add('세는 말', sc.each);
        add('덧말', sc.note);
        add('기준 이름', sc.limit.label, true);
        sc.items.forEach((it, k) => {
          add(`음식 ${k + 1} 이름`, it.label, true);
          add(`음식 ${k + 1} 옆 글`, it.sub, true);
        });
        sc.zones?.forEach((z, k) => {
          add(`구간 ${k + 1} 이름`, z.label);
          add(`구간 ${k + 1} 글`, z.text);
        });
        break;
      case 'swap':
        add('제목', sc.title);
        add('잣대', sc.basis, true);
        add('덧말', sc.note);
        sc.shelves.forEach((sh) => sh.items.forEach((it) => add(`냉장고 '${it.ingredient}' 이름`, it.label, true)));
        sc.slots.forEach((sl, k) => {
          add(`바꿀 재료 ${k + 1} 말`, sl.missing);
          sl.options.forEach((o, j) => {
            add(`바꿀 재료 ${k + 1} 대신 ${j + 1} 이름`, o.label, true);
            add(`바꿀 재료 ${k + 1} 대신 ${j + 1} 옆 말`, o.sub, true);
          });
        });
        sc.courses?.forEach((c, k) => {
          add(`조합 ${k + 1} 이름`, c.name);
          add(`조합 ${k + 1} 말`, c.say);
        });
        break;
      case 'list':
        add('제목', sc.title);
        add('덧말', sc.note);
        sc.items.forEach((it, k) => {
          add(`항목 ${k + 1}`, it.title);
          add(`항목 ${k + 1} 설명`, it.text);
        });
        break;
      case 'ingredients':
      case 'nutrition':
        add('제목', sc.title);
        if (sc.type === 'nutrition') add('덧말', sc.note);
        break;
      case 'outro':
        add('제목', sc.title);
        add('글', sc.text);
        break;
      case 'step':
        break;
    }
  });
  const recipe = s.script.recipe;
  if (recipe) {
    out.push({ where: '레시피 이름', text: recipe.name, quantities: false });
    recipe.steps.forEach((st, k) => {
      out.push({ where: `레시피 ${k + 1}단계`, text: st.text, quantities: true });
      if (st.tip) out.push({ where: `레시피 ${k + 1}단계 팁`, text: st.tip, quantities: true });
    });
    recipe.ingredients.forEach((ing) => {
      out.push({ where: `재료 ${ing.label}`, text: ing.label, quantities: true });
      if (ing.note) out.push({ where: `재료 ${ing.label} 메모`, text: ing.note, quantities: true });
    });
  }
  return out;
};

// ── 영상 틀의 한도 ──
// 영상(웹 motion/, 세로 1080×1920 한 화면)은 넘치는 글을 보여 줄 자리가 없다 — 틀이 글씨를 줄이거나 말줄임표로 자른다.
// 형식(zod)은 통과해도 영상에서 그렇게 되는 원고를 미리 알린다. 글 너비는 화면과 같은 어림(한글 1, 그 밖 0.6, 빈칸 0.3)으로
// 센다. 숫자를 고치면 웹 motion/layout.ts(제목 줄 수·목록 줄 수·막대 이름표)·ChapterIngredients(재료 줄 높이)와 맞춘다.
const MOTION_LIMIT = {
  /** 장면 머리 제목 두 줄(한 줄 약 8.5자). 넘으면 세 줄이 되며 글씨가 줄어든다. */
  headingUnits: 17,
  /** 막대 이름표 — 옆의 값 쪽지와 겹치지 않는 너비. */
  barLabelUnits: 16,
  /** 목록 설명 한 줄(약 20자). 항목이 많으면 한 줄만, 적으면 두 줄까지 보인다. */
  listTextLineUnits: 20,
  /** 재료 줄 — 이보다 많으면 이름 글씨가 보조 글 하한(34px) 아래로 내려간다. */
  ingredients: 9,
  /** 줄 세우기의 이름 + 옆 글 — 막대 위 한 줄에 값 쪽지 왼쪽까지(웹 motion/layout.ts 의 lineupLayout). */
  lineupLabelUnits: 15,
  /** 따라가기 정류장 카드의 이름 — 큰 글씨 한 줄(웹 motion/route/routeLayout.ts 의 JOURNEY.nameSize·카드 너비). */
  journeyNameUnits: 9,
} as const;

// 바다 화면(웹 motion/sea/seaLayout.ts)의 자리 — 기준까지의 깊이를 1 로 본 비율. 휴대폰에서 기준까지 7,130px 이라 0.015 가
// 약 107px(이름 셋째 줄까지의 절반 + 다음 음식의 절반), 0.032 가 약 228px(구간 이름 두 줄이 앞뒤 글과 겹치지 않는 사이)다.
// 기준선의 글은 금 아래 136px 까지라, 기준을 조금(0.031 = 221px) 넘는 음식과 겹친다. 금 바로 위(0.009 = 64px)는 이름표가 금에 걸린다.
const DIVE_LIMIT = { minGap: 0.015, zoneGap: 0.032, limitAfter: 0.031, limitBefore: 0.009, maxDepth: 2 } as const;

const textUnits = (text: string): number =>
  [...text].reduce((n, ch) => n + (ch === ' ' ? 0.3 : /[가-힣]/.test(ch) ? 1 : 0.6), 0);

/** 영상에서 글씨가 작아지거나 잘리는 원고 — 고칠지 말지는 쓰는 사람이 정한다(글로 보기에는 다 보인다). */
export const motionLimitWarnings = (s: LoadedMealStory): string[] => {
  const out: string[] = [];
  s.script.scenes.forEach((sc, i) => {
    const w = `장면 ${i + 1}`;
    // 표지·마무리는 큰 카드라 세 줄도 괜찮다 — 머리 제목 띠를 쓰는 장면만.
    if ((sc.type === 'stat' || sc.type === 'bars' || sc.type === 'lineup' || sc.type === 'journey' || sc.type === 'spread' || sc.type === 'board' || sc.type === 'list' || sc.type === 'nutrition') && textUnits(sc.title) > MOTION_LIMIT.headingUnits) {
      out.push(`${w} 제목: '${sc.title}' — 영상에서 세 줄이 되어 글씨가 작아진다(두 줄은 한글 약 16자까지)`);
    }
    if (sc.type === 'journey') {
      sc.stops.forEach((st, k) => {
        if (textUnits(st.name) > MOTION_LIMIT.journeyNameUnits) {
          out.push(`${w} 정류장 ${k + 1} 이름: '${st.name}' — 영상에서 이름 글씨가 작아진다(한글 약 ${MOTION_LIMIT.journeyNameUnits}자까지)`);
        }
      });
    }
    if (sc.type === 'bars') {
      sc.bars.forEach((b, k) => {
        if (textUnits(b.label) > MOTION_LIMIT.barLabelUnits) {
          out.push(`${w} 막대 ${k + 1} 이름: '${b.label}' — 영상에서 값 쪽지와 겹칠 수 있다(한글 약 15자까지)`);
        }
      });
    }
    if (sc.type === 'lineup') {
      sc.rows.forEach((r, k) => {
        const units = textUnits(r.label) + (r.sub ? textUnits(r.sub) + 0.6 : 0);
        if (units > MOTION_LIMIT.lineupLabelUnits) {
          out.push(`${w} 줄 ${k + 1} 이름: '${r.label}${r.sub ? ` ${r.sub}` : ''}' — 영상에서 이름 글씨가 작아지고 옆 글이 빠질 수 있다(이름과 옆 글을 합쳐 한글 약 ${MOTION_LIMIT.lineupLabelUnits}자까지)`);
        }
      });
    }
    if (sc.type === 'list') {
      // 화면과 같은 규칙 — 여섯이거나, 다섯에 덧말이 있으면 설명은 한 줄.
      const lines = sc.items.length >= 6 || (sc.items.length === 5 && sc.note) ? 1 : 2;
      sc.items.forEach((it, k) => {
        if (it.text && textUnits(it.text) > MOTION_LIMIT.listTextLineUnits * lines) {
          out.push(`${w} 항목 ${k + 1} 설명: '${it.text}' — 영상에서 ${lines}줄만 보여 끝이 잘린다(한글 약 ${MOTION_LIMIT.listTextLineUnits * lines}자까지)`);
        }
      });
    }
    if (sc.type === 'ingredients' && (s.script.recipe?.ingredients.length ?? 0) > MOTION_LIMIT.ingredients) {
      out.push(`${w} 재료: ${s.script.recipe?.ingredients.length}개 — 영상에서 재료 이름 글씨가 작아진다(${MOTION_LIMIT.ingredients}개까지 권장)`);
    }
  });
  return out;
};

/**
 * 머리말(표지 kicker)이 다른 편과 같으면 경고 — 목록 카드는 머리말로 구분한다. 한 주제에 편이 여럿 나올 수 있으면(열량 줄이기)
 * 머리말에 대상을 넣는다('국수 열량 줄이기'). 다른 편과 견줘야 알 수 있어 편 하나의 점검(checkMealStory)과 따로 둔다.
 * kickers = 모든 편의 slug → 머리말.
 */
export const kickerClashWarnings = (slug: string, kickers: ReadonlyMap<string, string | null>): string[] => {
  const mine = kickers.get(slug);
  if (!mine) return [];
  const same = [...kickers].filter(([other, k]) => other !== slug && k === mine).map(([other]) => other);
  return same.length > 0
    ? [`머리말 '${mine}' 이 다른 편(${same.join(', ')})과 같다 — 목록 카드가 구분되지 않는다. 머리말에 대상을 넣는다(예: '국수 열량 줄이기')`]
    : [];
};

/** 사진 크기 — 바이트·가로세로. 사진 검사는 부르는 쪽이 sharp 로 잰 값을 넘긴다(테스트는 생략 가능). */
export interface ImageInfo {
  file: string;
  bytes: number;
  width: number | null;
  height: number | null;
}

export const checkMealStory = (
  s: LoadedMealStory,
  opts: { images?: ImageInfo[]; foodsFile?: MealStoryFoodsFileType | null } = {},
): MealStoryCheckResult => {
  const errors = [...s.issues];
  const warnings: string[] = [];
  const review: string[] = [];

  for (const f of textFields(s)) {
    for (const p of CLAIM_PATTERNS) {
      if (p.re.test(f.text)) errors.push(`${f.where}: '${f.text}' — ${p.why}`);
    }
    if (NUMBER_IN_TEXT.test(f.text)) {
      errors.push(`${f.where}: '${f.text}' — 영양 값은 글에 적지 않고 숫자(figure)로 가리킨다`);
    }
    // '1인분'처럼 양을 세는 말은 값이 아니다.
    if (!f.quantities && /\d/.test(f.text.replace(/\d+\s*인분/g, ''))) {
      warnings.push(`${f.where}: '${f.text}' — 글에 숫자가 있다(출처가 필요한 값이면 figure 로)`);
    }
  }

  const scenes = s.script.scenes;
  // 그림체가 못 그리는 장면 — 칠판 메뉴판·노선도에는 레시피 장면이 없고, 따라가기는 노선도에만 있다(웹은 그 장면만 다른
  // 그림체로 그려 섞여 보인다).
  const look = s.script.look ?? 'paper';
  const drawable = MEAL_STORY_LOOK_SCENES[look];
  scenes.forEach((sc, i) => {
    if (!drawable.includes(sc.type)) errors.push(`장면 ${i + 1}(${sc.type}): 그림체 '${look}' 는 이 장면을 그리지 못한다(${drawable.join('·')} 만)`);
  });
  // 따라가기 — 쌓인 값이 기준을 넘는 순간을 빨갛게 그리는 장면이라 줄이기 주제에만 맞고, 지어낸 하루라 예시임을 밝혀야 한다.
  scenes.forEach((sc, i) => {
    if (sc.type !== 'journey') return;
    if (s.script.topic?.direction === 'increase') errors.push(`장면 ${i + 1}(journey): 따라가기는 기준을 넘는 순간을 빨갛게 그린다 — 채우기(increase) 주제에는 쓰지 않는다`);
    if (!sc.basis.includes('예시')) warnings.push(`장면 ${i + 1} 잣대: '${sc.basis}' — 따라가기는 지어낸 하루다. 잣대에 '예시'라고 밝힌다`);
  });
  // 칸 채우기 — 판은 넘지 않으려는 기준이다(넘친 칸을 빨갛게 그린다). 채우기 주제에는 쓰지 않고, 한 판에 쌓는 조합은 지어낸
  // 것이라 예시임을 밝힌다. 쌓는 판은 영상의 이름표 자리가 넷까지다.
  scenes.forEach((sc, i) => {
    if (sc.type !== 'board') return;
    if (s.script.topic?.direction === 'increase') errors.push(`장면 ${i + 1}(board): 칸 채우기의 판은 넘지 않으려는 기준이다 — 채우기(increase) 주제에는 쓰지 않는다`);
    if (sc.stack && !sc.basis.includes('예시')) warnings.push(`장면 ${i + 1} 잣대: '${sc.basis}' — 한 판에 쌓는 조합은 지어낸 것이다. 잣대에 '예시'라고 밝힌다`);
    if (sc.stack && sc.items.length > 4) warnings.push(`장면 ${i + 1}: 쌓는 판에 항목이 ${sc.items.length}개 — 영상에서 이름표 글씨가 작아진다(넷까지 권장)`);
  });
  // 한 상 — 지어낸 상차림이라 예시임을 밝혀야 한다(주제의 방향은 가리지 않는다 — 몫을 나눌 뿐이다).
  scenes.forEach((sc, i) => {
    if (sc.type === 'spread' && !sc.basis.includes('예시')) warnings.push(`장면 ${i + 1} 잣대: '${sc.basis}' — 한 상은 지어낸 상차림이다. 잣대에 '예시'라고 밝힌다`);
  });
  // 깊이 내려가기 — 기준선 아래를 어둡게 그리는 바다라 줄이기 주제에만 맞는다. 음식의 이름은 제 깊이에 놓이니 값이 붙어 있으면
  // 겹치고, 구간 이름은 앞뒤 음식 사이가 넓어야 들어간다. 너무 깊은 음식(여러 사람 몫)은 스크롤만 길어진다. 바다 화면은 장면을 넘기지
  // 않으니 한 편에 하나만 그린다 — 둘째는 바다에 나오지 않고, 하나도 없으면 바다가 뜨지 않는다.
  const dives = scenes.filter((sc) => sc.type === 'dive').length;
  if (dives > 1) errors.push(`깊이 내려가기(dive)가 ${dives}장면 — 한 편에 하나만 둔다(바다 화면에는 첫째만 나온다)`);
  const swaps = scenes.filter((sc) => sc.type === 'swap').length;
  if (look === 'scale') {
    if (scenes.filter((sc) => sc.type === 'balance').length !== 1) errors.push('단백질 저울에는 balance 장면을 하나 둔다');
    if (s.script.topic?.nutrient !== 'protein' || s.script.topic.direction !== 'increase' || s.script.recipe) {
      errors.push('저울은 레시피 없는 단백질 채우기 주제에 쓴다');
    }
    for (const sc of s.story.scenes) {
      if (sc.type !== 'balance') continue;
      for (const food of [sc.reference, ...sc.options]) {
        if (!food) continue;
        const [p, kcal] = food.values[food.matchG]!;
        review.push(`저울 ${food.label} ${food.matchG}g — 단백질 ${p}g · ${kcal}kcal · 기록 1인분 ${food.servingG}g`);
      }
    }
  }
  if (swaps > 1) errors.push(`바꿔 보기(swap)가 ${swaps}장면 — 한 편에 하나만 둔다(냉장고는 하나다)`);
  if (look === 'fridge' && swaps === 0) errors.push("그림체 'fridge' 에는 바꿔 보기(swap) 장면이 있어야 한다 — 없으면 냉장고 화면이 뜨지 않는다");
  if (swaps > 0 && !s.script.recipe) errors.push('바꿔 보기(swap)는 레시피 재료를 바꾼다 — 레시피가 있어야 한다');
  if (look === 'sea' && dives === 0) errors.push("그림체 'sea' 에는 깊이 내려가기(dive) 장면이 있어야 한다 — 없으면 바다 화면이 뜨지 않는다");
  s.story.scenes.forEach((sc, i) => {
    if (sc.type !== 'dive') return;
    const w = `장면 ${i + 1}`;
    if (s.script.topic?.direction === 'increase') errors.push(`${w}(dive): 깊이 내려가기는 넘지 않으려는 기준에 선을 긋는다 — 채우기(increase) 주제에는 쓰지 않는다`);
    const limit = sc.limit.figure.value;
    if (limit === null || !(limit > 0)) return;
    const at = (k: number): number => (sc.items[k]?.figure.value ?? 0) / limit;
    sc.items.forEach((it, k) => {
      const prev = sc.items[k - 1];
      if (prev && at(k) - at(k - 1) < DIVE_LIMIT.minGap) warnings.push(`${w} 음식 '${prev.label}'·'${it.label}': 값이 붙어 있어 바다에서 이름이 겹친다 — 하나를 뺀다`);
      if (at(k) > 1 - DIVE_LIMIT.limitBefore && at(k) < 1 + DIVE_LIMIT.limitAfter) warnings.push(`${w} 음식 '${it.label}': 값이 기준에 붙어 있어 기준선의 글과 겹친다 — 다른 음식을 고른다`);
    });
    const deepest = sc.items[sc.items.length - 1];
    if (deepest && at(sc.items.length - 1) > DIVE_LIMIT.maxDepth) warnings.push(`${w} 음식 '${deepest.label}': 기준의 ${DIVE_LIMIT.maxDepth}배보다 깊다 — 한 사람 몫이 맞는지 본다`);
    if (sc.crossAt === null) warnings.push(`${w}: 기준을 넘는 음식이 없다 — 기준선을 지나는 순간이 없다`);
    sc.zones.forEach((z, k) => {
      if (sc.zones.some((other, j) => j < k && other.before === z.before)) warnings.push(`${w} 구간 '${z.label}': 같은 음식 앞에 구간이 둘이다 — 이름이 겹친다`);
      if (z.before === 0 || at(z.before) - at(z.before - 1) < DIVE_LIMIT.zoneGap) warnings.push(`${w} 구간 '${z.label}': 앞 음식과의 사이가 좁아 이름이 겹친다 — 사이가 넓은 음식 앞에 놓는다`);
    });
    for (const sw of sc.swaps) {
      if (sc.items[sw.to]?.over) warnings.push(`${w} 바꿔 보기 '${sc.items[sw.from]?.label} → ${sc.items[sw.to]?.label}': 바꾼 것도 기준을 넘는다`);
    }
  });
  if (scenes[0]?.type !== 'cover') warnings.push('첫 장면은 표지(cover)가 좋다');
  if (scenes[scenes.length - 1]?.type !== 'outro') warnings.push('마지막 장면은 마무리(outro)가 좋다');
  if (look !== 'sea' && look !== 'fridge' && scenes.length > 13) warnings.push(`장면이 ${scenes.length}장 — 13장 안쪽을 권한다(영상 약 80초)`);
  const steps = scenes.filter((sc) => sc.type === 'step').map((sc) => (sc.type === 'step' ? sc.step : 0));
  const total = s.script.recipe?.steps.length ?? 0;
  if (s.script.recipe && steps.length > 0 && steps.length < total) {
    warnings.push(`레시피 ${total}단계 중 ${steps.length}단계만 장면에 있다(나머지는 레시피 전체 보기에만)`);
  }

  warnings.push(...motionLimitWarnings(s));

  if (s.script.status === 'published') {
    if (!s.script.reviewedAt) errors.push('게시하려면 검수일(reviewedAt)이 있어야 한다');
    // 표지 — 레시피가 있는 편은 직접 만들어 찍은 사진(cover)이 있어야 한다. 레시피 없이 메뉴를 견주는 편은 그림 표지(poster)도 된다.
    if (s.script.recipe) {
      if (!s.script.cover) errors.push('게시하려면 표지 사진(cover)이 있어야 한다');
    } else if (!s.script.cover && !s.script.poster) {
      errors.push('게시하려면 표지가 있어야 한다 — 사진(cover) 또는 그림 표지(poster)');
    }
    if (s.script.recipe?.steps.some((st) => !st.image)) warnings.push('사진이 없는 레시피 단계가 있다');
  } else if (!s.script.cover && !s.script.poster) {
    // 초안도 목록에 뜬다(관리자) — 사진을 찍기 전에는 그림 표지로 채운다.
    warnings.push(`표지가 없다 — 그림 표지(poster)를 만들어 넣는다(tools/meal-motion 에서 npm run poster, 이름 ${mealStoryPosterName(s.story)})`);
  }

  // 그림 표지 — 이름의 해시가 지금 원고의 그림(그림체·머리말·제목·소품)과 같아야 한다.
  if (s.script.poster) {
    const expected = mealStoryPosterName(s.story);
    if (s.script.poster !== expected) {
      errors.push(`그림 표지 '${s.script.poster}' 가 지금 원고(제목·머리말·그림체)와 다르다 — 다시 만든다(tools/meal-motion 에서 npm run poster, 새 이름 ${expected})`);
    }
  }

  // 사진 — 크기와 쓰이지 않는 파일.
  if (opts.images) {
    const used = new Set<string>(
      [
        s.script.cover,
        s.script.poster,
        ...scenes.map((sc) => (sc.type === 'cover' ? sc.image : undefined)),
        ...(s.script.recipe?.steps.map((st) => st.image) ?? []),
      ].filter((x): x is string => !!x),
    );
    for (const img of opts.images) {
      if (!used.has(img.file)) warnings.push(`사진 ${img.file} 이 어디에도 쓰이지 않는다`);
      if (img.bytes > MAX_IMAGE_BYTES) errors.push(`사진 ${img.file} 이 ${Math.round(img.bytes / 1000)}KB — ${MAX_IMAGE_BYTES / 1000}KB 이하로(build:meal-stories 가 줄인다)`);
      const edge = Math.max(img.width ?? 0, img.height ?? 0);
      if (edge > MAX_IMAGE_EDGE) errors.push(`사진 ${img.file} 긴 변 ${edge}px — ${MAX_IMAGE_EDGE}px 이하로`);
    }
  }

  // 사람 확인 목록 — 서버가 어림한 환산(소금)과 '약 N분의 1'.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type === 'stat') {
      for (const f of sc.figures) {
        const eq = f.figure.equivalent;
        if (eq && eq.value !== null && f.figure.value !== null) {
          review.push(`장면 ${i + 1} ${f.label}: ${f.figure.value.toLocaleString('ko-KR')}${f.figure.unit} → ${eq.label} 약 ${eq.value}${eq.unit}(÷ ${eq.per}) — 출처 who-sodium-2012 문구를 원문과 맞춰 본다`);
        }
      }
    }
    if (sc.type === 'bars' && sc.fraction) {
      const tagged = sc.bars[sc.fraction.bar];
      const other = sc.bars[1 - sc.fraction.bar];
      const words = sc.fraction.multiple ? `약 ${sc.fraction.denominator}배` : `약 ${sc.fraction.denominator}분의 1`;
      review.push(`장면 ${i + 1}: ${tagged?.label} ${tagged?.figure.value}${tagged?.figure.unit} 은 ${other?.label} ${other?.figure.value}${other?.figure.unit} 의 '${words}'`);
    }
  }

  // 사람 확인 목록 — 줄 세우기는 '비슷하다'·'크게 다르다'를 글(제목·덧말)로 말하니, 가장 작은 값과 큰 값을 찍어 글과 맞춰 보게 한다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'lineup') continue;
    const known = sc.rows.filter((r) => r.figure.value !== null);
    if (known.length < 2) continue;
    const low = known.reduce((a, b) => ((b.figure.value ?? 0) < (a.figure.value ?? 0) ? b : a));
    const high = known.reduce((a, b) => ((b.figure.value ?? 0) > (a.figure.value ?? 0) ? b : a));
    const ratio = (low.figure.value ?? 0) > 0 ? (high.figure.value ?? 0) / (low.figure.value ?? 1) : null;
    review.push(
      `장면 ${i + 1} '${sc.title}': 가장 작은 값 ${low.label} ${low.figure.value}${low.figure.unit} · 가장 큰 값 ${high.label} ${high.figure.value}${high.figure.unit}${ratio === null ? '' : ` (약 ${ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10}배)`} — 제목·덧말의 말과 맞는지 본다`,
    );
  }

  // 사람 확인 목록 — 따라가기는 서버가 더한 값·기준 대비 %·처음 넘는 곳·'약 N배'를 화면이 말로 옮긴다. 더한 차례를 찍어 맞춰 보게 한다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'journey') continue;
    const unit = sc.limit.figure.unit;
    const amount = (v: number | null): string => (v === null ? '값 없음' : `${v.toLocaleString('ko-KR')}${unit}`);
    const path = sc.stops.map((st) => `${st.label} +${amount(st.figure.value)} → ${amount(st.total)}${st.percent === null ? '' : `(${st.percent}%)`}`).join(' · ');
    const cross = sc.crossAt === null ? '끝까지 기준 안' : `${sc.stops[sc.crossAt]?.label}에 처음 넘는다`;
    review.push(
      `장면 ${i + 1} '${sc.title}': ${sc.limit.label} ${amount(sc.limit.figure.value)} — ${path} — ${cross}${sc.multiple === null ? '' : ` · 끝은 '약 ${sc.multiple}배'`}${sc.versus ? ` · 견주는 하루 '${sc.versus.label}' ${amount(sc.versus.total)}` : ''}`,
    );
  }

  // 사람 확인 목록 — 한 상은 서버가 낸 합계와 몫을 화면이 말로 옮긴다('가장 큰 몫은 …'). 그릇마다의 값과 몫을 찍어 맞춰 보게 한다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'spread') continue;
    const amount = (v: number | null): string => (v === null ? '값 없음' : `${v.toLocaleString('ko-KR')}${sc.unit}`);
    const parts = sc.dishes.map((d) => `${d.label} ${amount(d.figure.value)}${d.share === null ? '' : `(${d.share}%)`}`).join(' · ');
    const top = sc.top === null ? '' : ` — 가장 큰 몫은 ${sc.dishes[sc.top]?.label}`;
    review.push(`장면 ${i + 1} '${sc.title}': ${parts} = ${amount(sc.total)}${top}${sc.versus ? ` · 견주는 상 '${sc.versus.label}' ${amount(sc.versus.total)}` : ''}`);
  }

  // 사람 확인 목록 — 칸 채우기는 서버가 낸 칸 수와 기준 대비 %를 화면이 그리고 말로 옮긴다. 항목마다 찍어 맞춰 보게 한다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'board') continue;
    const unit = sc.limit.figure.unit;
    const amount = (v: number | null): string => (v === null ? '값 없음' : `${v.toLocaleString('ko-KR')}${unit}`);
    const cells = (n: number | null): string => (n === null ? '칸 수 없음' : `${n}칸`);
    const head = `장면 ${i + 1} '${sc.title}': ${sc.limit.label} ${amount(sc.limit.figure.value)} = ${sc.cells}칸(한 칸 ${amount(sc.cell)})`;
    if (!sc.stack) {
      review.push(`${head} — ${sc.items.map((it) => `${it.label} ${amount(it.figure.value)} ${cells(it.cells)}${it.percent === null ? '' : `(${it.percent}%)`}`).join(' · ')}`);
      continue;
    }
    const path = sc.items.map((it) => `${it.label} +${amount(it.figure.value)} ${cells(it.cells)} → ${amount(it.total)}${it.percent === null ? '' : `(${it.percent}%)`}`).join(' · ');
    const cross = sc.crossAt === null ? '끝까지 판 안' : `${sc.items[sc.crossAt]?.label}에서 처음 넘친다`;
    review.push(`${head} — ${path} — ${cross}${sc.multiple === null ? '' : ` · 끝은 '약 ${sc.multiple}배'`}`);
  }

  // 사람 확인 목록 — 깊이 내려가기는 서버가 놓은 차례·기준 대비 %·바꿔 보기의 차이·센 수를 화면이 말로 옮긴다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'dive') continue;
    const unit = sc.limit.figure.unit;
    const amount = (v: number | null): string => (v === null ? '값 없음' : `${v.toLocaleString('ko-KR')}${unit}`);
    const path = sc.items.map((it) => `${it.label} ${amount(it.figure.value)}${it.percent === null ? '' : `(${it.percent}%)`}`).join(' · ');
    const cross = sc.crossAt === null ? '기준을 넘는 음식 없음' : `${sc.items[sc.crossAt]?.label}부터 하나로 기준을 넘는다`;
    review.push(`장면 ${i + 1} '${sc.title}': ${sc.limit.label} ${amount(sc.limit.figure.value)} — ${path} — ${cross}`);
    for (const sw of sc.swaps) review.push(`장면 ${i + 1} 바꿔 보기: ${sc.items[sw.from]?.label} 대신 ${sc.items[sw.to]?.label} — ${amount(sw.diff)} 얕다${sw.percent === null ? '' : `(기준의 ${sw.percent}%)`} · 그릇의 크기와 조사(식당·집)가 견줄 만한지 본다`);
    if (sc.census) review.push(`장면 ${i + 1}: 한 그릇 무게까지 조사한 식당 음식 ${sc.census.total}가지 가운데 ${sc.census.over}가지가 한 그릇으로 기준을 넘는다(build:meal-stories 가 음식 표준데이터에서 셌다)`);
  }

  // 사람 확인 목록 — 바꿔 보기는 서버가 조합마다 낸 한 그릇 값을 화면이 빼서 차이로 보인다. 재료 하나만 바꾼 차이와 이름 붙인 조합을 찍는다.
  for (const [i, sc] of s.story.scenes.entries()) {
    if (sc.type !== 'swap') continue;
    const base = sc.combos['0'.repeat(sc.slots.length)];
    const totals = (t: { kcal: number | null; proteinG: number | null; sodiumMg: number | null } | undefined): string =>
      t ? `${t.kcal ?? '?'}kcal · 단백질 ${t.proteinG ?? '?'}g · 나트륨 ${t.sodiumMg ?? '?'}mg` : '값 없음';
    const diff = (a: number | null | undefined, b: number | null | undefined, unit: string): string => {
      if (a === null || a === undefined || b === null || b === undefined) return '?';
      const d = Math.round((b - a) * 10) / 10;
      return d === 0 ? '그대로' : `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString('ko-KR')}${unit}`;
    };
    review.push(`장면 ${i + 1} '${sc.title}': 레시피 그대로 ${totals(base)} (조합 ${Object.keys(sc.combos).length}가지)`);
    sc.slots.forEach((sl, k) => {
      sl.options.slice(1).forEach((o, j) => {
        const key = sc.slots.map((_, m) => (m === k ? String(j + 1) : '0')).join('');
        const t = sc.combos[key];
        review.push(`  ${sl.missing} → ${o.label} ${o.amount ?? ''}: 열량 ${diff(base?.kcal, t?.kcal, 'kcal')} · 단백질 ${diff(base?.proteinG, t?.proteinG, 'g')} · 나트륨 ${diff(base?.sodiumMg, t?.sodiumMg, 'mg')} — 같은 양으로 바꿔 넣는 게 흔한지 본다`);
      });
    });
    for (const c of sc.courses) review.push(`  조합 '${c.name}'(${c.pick}): ${totals(sc.combos[c.pick])} — 기록 이름 '${sc.combos[c.pick]?.name ?? '?'}'`);
  }

  // 사람 확인 목록 — 값마다 어디서 왔는지.
  for (const spec of s.script.foods) {
    if (spec.manual) {
      review.push(`${spec.label}(${spec.id}): 손으로 적은 값 ${JSON.stringify(spec.manual.per100)} — 출처 ${spec.manual.source}${spec.manual.note ? ` (${spec.manual.note})` : ''}`);
      continue;
    }
    const built = opts.foodsFile?.foods[spec.id];
    if (built) {
      review.push(`${spec.label}(${spec.id}): ${built.provenance}${built.matched ? ` — ${built.matched.names.slice(0, 5).join(', ')}` : ''}`);
    }
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)], review };
};

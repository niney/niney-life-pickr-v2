import type { MealStoryFigureType, MealStoryType } from '@repo/api-contract';
import type { MotionMine } from './types';

// 변형 점검용 가짜 원고 — 첫 편에 없는 모양을 한 편에 모았다(사진 있는 표지·단계, 일반 숫자 장면, 소품 이름 없는 항목,
// 값 없는 막대, 줄 세우기의 가장 빽빽한 경우와 성긴 경우, 계약 한도까지 찬 줄 수·글 길이). 장면 그림 테스트(chapters.test)가 예외·넘침 없이 그려지는지 보고,
// MP4 도구의 Variants 컴포지션이 눈으로 볼 프레임을 뽑는다. 숫자는 모두 지어낸 값이다 — 서비스 화면에 쓰지 않는다.

const fig = (over: Partial<MealStoryFigureType> = {}): MealStoryFigureType => ({
  value: null,
  unit: 'mg',
  basis: null,
  detail: null,
  sources: [],
  my: null,
  equivalent: null,
  ...over,
});

// 사진 자리 확인용 그림(파일 없이) — 주황 바탕에 동그라미.
const PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='600'><rect width='800' height='600' fill='#e9a15b'/><circle cx='400' cy='300' r='190' fill='#f6e3c0'/><circle cx='400' cy='300' r='120' fill='#d9502f'/></svg>",
)}`;

const LONG_NOTE = '덧말이 한도(아흔 자)까지 길어도 무대 안에 들어가는지 봅니다. 줄이 넷까지 늘어나도 위쪽 줄과 겹치지 않아야 하고 바닥을 넘지 않아야 합니다.';

export const variantStory: MealStoryType = {
  slug: 'variants',
  status: 'draft',
  title: '변형 점검',
  summary: '장면 틀의 모든 변형',
  topic: { nutrient: 'sodium', direction: 'reduce' },
  look: 'paper',
  publishedAt: '2026-11-10',
  reviewedAt: null,
  coverUrl: null,
  scenes: [
    { type: 'cover', kicker: '변형 점검', title: '사진이 있는 표지와 조금 긴 제목', subtitle: '부제가 두 줄로 넘어갈 만큼 길 때도 제목 카드 안에 들어가야 해요', image: PHOTO },
    {
      type: 'stat',
      title: '하루 나트륨, 이보다 적게',
      figures: [
        { label: '성인 하루 기준', figure: fig({ value: 2300, detail: '65~74세 2,100mg · 75세 이상 1,700mg', equivalent: { label: '소금', value: 5.8, unit: 'g', per: 400 } }) },
        { label: '내 최근 2주 하루 평균', figure: fig({ unit: '', my: 'sodium', equivalent: { label: '소금', value: null, unit: 'g', per: 400 } }) },
      ],
      note: '이보다 많이 먹는다면 줄이는 만큼 만성질환 위험을 낮출 수 있다는 기준이에요.',
    },
    {
      type: 'stat',
      title: '식이섬유는 얼마나 먹을까요',
      figures: [
        { label: '성인 하루 충분섭취량', figure: fig({ value: 25, unit: 'g', detail: '여성 20g · 남성 25~30g' }) },
        { label: '내 최근 2주 하루 평균', figure: fig({ unit: '', my: 'fiber' }) },
        { label: '값을 구하지 못한 숫자', figure: fig({ unit: 'g' }) },
      ],
      note: '일반 숫자 장면 — 숟가락이 아닌 주제는 이 모양으로 나와요.',
    },
    {
      type: 'bars',
      title: '막대 둘 — 차이가 큰 비교',
      bars: [
        { label: '시판 토마토 소스 150g', figure: fig({ value: 953 }), aside: null, highlight: false },
        { label: '직접 만든 소스(1인분)', figure: fig({ value: 97 }), aside: { label: '열량', figure: fig({ value: 190, unit: 'kcal' }) }, highlight: true },
      ],
      fraction: { bar: 1, denominator: 10, multiple: false },
      note: '시판 소스는 여러 제품의 중앙값이에요. 제품마다 차이가 커서 성분표를 보고 고르세요.',
    },
    {
      type: 'bars',
      title: '막대 넷에 옆 값과 덧말과 각주까지 다 있을 때',
      bars: [
        { label: '이름이 한도까지 아주 긴 막대의 이름표입니다 끝', figure: fig({ value: 9.4, unit: 'g' }), aside: { label: '열량', figure: fig({ value: 292, unit: 'kcal' }) }, highlight: false },
        { label: '반반(건면 40g + 통밀 40g)', figure: fig({ value: 4.3, unit: 'g', detail: '통밀 스파게티의 식이섬유 값은 표시한 제품 4개의 중앙값이에요' }), aside: { label: '열량', figure: fig({ value: 275, unit: 'kcal' }) }, highlight: true },
        { label: '값이 없는 막대', figure: fig({ unit: 'g' }), aside: { label: '열량', figure: fig({ unit: 'kcal' }) }, highlight: false },
        { label: '곤약면 200g', figure: fig({ value: 0.2, unit: 'g' }), aside: { label: '열량', figure: fig({ value: 14, unit: 'kcal' }) }, highlight: false },
      ],
      fraction: null,
      note: LONG_NOTE,
    },
    {
      // 가장 빽빽한 줄 세우기 — 일곱 줄 + 잣대 + 덧말 세 줄 + 각주. 값이 서로 비슷해 점선이 내려온다.
      type: 'lineup',
      title: '줄 세우기 일곱 줄에 잣대와 덧말',
      basis: '잣대가 한도까지 긴 글 삶은 면 100g',
      rows: [
        { label: '쌀국수', sub: null, figure: fig({ value: 132, unit: 'kcal' }), icon: 'ricenoodle', highlight: false },
        { label: '이름이 한도까지 긴 면이름', sub: '옆 글도 한도까지 길다 50g', figure: fig({ value: 131, unit: 'kcal' }), icon: 'udon', highlight: false },
        { label: '소면', sub: '마른 면 100g', figure: fig({ value: 126, unit: 'kcal', detail: '소면 값은 표시한 제품 4개의 중앙값이에요' }), icon: 'somen', highlight: true },
        { label: '소품 없는 줄', sub: null, figure: fig({ value: 123, unit: 'kcal' }), icon: null, highlight: false },
        { label: '값 없는 줄', sub: null, figure: fig({ unit: 'kcal' }), icon: 'soba', highlight: false },
        { label: '당면', sub: null, figure: fig({ value: 120, unit: 'kcal' }), icon: 'glassnoodle', highlight: false },
        { label: '메밀국수', sub: null, figure: fig({ value: 114, unit: 'kcal' }), icon: 'soba', highlight: false },
      ],
      note: '덧말이 한도(예순 자)까지 길어 세 줄이 되어도 일곱 줄과 겹치지 않고 무대 바닥을 넘지 않아야 해요.',
    },
    {
      // 성긴 줄 세우기 — 넷, 잣대·덧말 없음, 값 차이가 크고(점선 없음) 천 단위 쉼표가 든 값.
      type: 'lineup',
      title: '줄 넷 — 차이가 큰 값',
      basis: null,
      rows: [
        { label: '마른 소면', sub: '100g', figure: fig({ value: 1274 }), icon: 'somen', highlight: false },
        { label: '잔멸치', sub: null, figure: fig({ value: 620 }), icon: 'anchovy', highlight: true },
        { label: '삶은 소면', sub: '290g', figure: fig({ value: 197 }), icon: 'somen', highlight: true },
        { label: '곤약면', sub: '한 봉 200g', figure: fig({ value: 4 }), icon: 'konjac', highlight: true },
      ],
      note: null,
    },
    {
      type: 'list',
      title: '목록 여섯 줄',
      items: [
        { title: '국물은 남기기', text: '건더기 위주로 먹고 국물은 덜 먹어요', icon: 'bowl' },
        { title: '소품 이름이 없는 항목', text: '이름이 없으면 첫 글자 동그라미가 대신 나와요', icon: null },
        { title: '설명이 아주 긴 항목', text: '설명이 한도까지 길면 영상에서는 자리가 모자라 한두 줄만 보이고 나머지는 말줄임표로 줄어들어요 끝까지 다 보이지 않아요', icon: 'lemon' },
        { title: '설명이 없는 항목', text: null, icon: 'magnifier' },
        { title: '제목이 한도까지 아주 긴 항목의 제목입니다', text: '짧은 설명', icon: 'dip' },
        { title: '여섯째', text: '마지막 줄', icon: 'timer' },
      ],
      note: '목록 아래 덧말이 두 줄로 넘어가도 여섯 줄과 겹치지 않아야 해요. 바닥에서부터 자리를 잡아요.',
    },
    {
      type: 'ingredients',
      title: '재료',
      servings: 2,
      items: [
        { label: '스파게티 건면', grams: 160, note: '소금 없이 삶기', food: 'x', icon: 'noodle' },
        { label: '이름이 아주 긴 재료 한 줄에 다 들어가는지 보는 이름', grams: 1250, note: '메모도 길다', food: 'x', icon: 'tomato' },
        { label: '양파 1/2개', grams: 100, note: null, food: 'x', icon: 'onion' },
        { label: '마늘 4쪽', grams: 20, note: '다져서', food: 'x', icon: 'garlic' },
        { label: '올리브유 4작은술', grams: 20, note: null, food: 'x', icon: 'oil' },
        { label: '바질 잎 12장', grams: 6, note: null, food: 'x', icon: 'leaf' },
        { label: '파마산 치즈 2큰술(간 것)', grams: 10, note: null, food: 'x', icon: 'cheese' },
        { label: '소품 이름이 없는 재료', grams: 7.5, note: null, food: 'x', icon: null },
        { label: '후추', grams: 1, note: '조금', food: 'x', icon: 'shaker' },
        { label: '레몬즙', grams: 5, note: null, food: 'x', icon: 'lemon' },
        { label: '방울토마토', grams: 80, note: null, food: 'x', icon: 'tomato' },
        { label: '물', grams: 1000, note: '면 삶을 물', food: 'x', icon: 'pot' },
      ],
    },
    {
      type: 'step',
      number: 1,
      total: 2,
      text: '사진이 있는 단계예요. 올리브유에 다진 마늘과 양파를 약한 불로 볶아 향을 낸 뒤, 깍둑 썬 토마토를 넣고 10분쯤 눌러 가며 끓여요.',
      tip: '팁도 두 줄로 넘어갈 만큼 길 때 — 면 삶은 물을 한 국자 남겨 두면 소스와 버무릴 때 잘 섞여요.',
      image: PHOTO,
      icon: 'pan',
    },
    { type: 'step', number: 2, total: 2, text: '팁도 소품 이름도 없는 짧은 단계예요.', tip: null, image: null, icon: null },
    {
      type: 'nutrition',
      title: '영양정보',
      servings: 2,
      rows: [
        { key: 'kcal', label: '열량', figure: fig({ value: 481, unit: 'kcal' }) },
        { key: 'sodiumMg', label: '나트륨', figure: fig({ value: 99 }) },
        { key: 'potassiumMg', label: '칼륨', figure: fig({ value: 960 }) },
        { key: 'proteinG', label: '단백질', figure: fig({ value: 15, unit: 'g' }) },
        { key: 'fiberG', label: '식이섬유', figure: fig({ value: 9.9, unit: 'g' }) },
        { key: 'sugarG', label: '당류', figure: fig({ unit: 'g' }) },
      ],
      cautions: [
        '신장 질환이 있거나 칼륨을 줄이라는 안내를 받았다면 토마토 양은 의사와 정하세요.',
        '주의 문구가 둘일 때도 라벨과 겹치지 않고 무대 안에 들어가야 해요.',
      ],
      note: '덧말까지 있어서 쪽지가 셋이 되는 가장 빽빽한 경우예요.',
    },
    { type: 'outro', title: '마무리 제목도 두 줄이 될 만큼 길 때', text: '기록해 두면 통계에서 나트륨이 줄어드는 게 보여요. 마무리 글이 길어 세 줄이 되어도 단추 자리를 가리지 않아야 해요.', actions: ['record', 'recipe', 'stats', 'share'] },
  ],
  recipe: null,
  sources: [],
};

/** 칠판 메뉴판 그림체 점검 — 같은 변형 원고에서 칠판이 그리는 장면만(레시피 장면은 칠판에 없다). */
export const variantChalkStory: MealStoryType = {
  ...variantStory,
  slug: 'variants-chalk',
  look: 'chalk',
  scenes: variantStory.scenes.filter((s) => s.type !== 'ingredients' && s.type !== 'step' && s.type !== 'nutrition'),
};

const routeScene = (type: MealStoryType['scenes'][number]['type'], nth = 0) => variantStory.scenes.filter((s) => s.type === type)[nth]!;

/**
 * 노선도 그림체 점검 — 노선도가 그리는 다섯 장면. 따라가기는 넷: 흔한 모양(셋, 가운데에서 기준을 넘고 '약 2배'), 가장 빽빽한 경우
 * (정류장 넷 + 견줄 하루 + 세 줄 제목 + 긴 덧말, 작은 끼니가 이어져 정류장이 붙고 마지막에서 처음 넘는다), 값을 모르는 끼니가 낀 경우,
 * 둘뿐이고 첫 정류장에서 넘으며 견줄 하루가 더 짧은 경우(소수점 값).
 */
export const variantRouteStory: MealStoryType = {
  ...variantStory,
  slug: 'variants-route',
  look: 'route',
  scenes: [
    routeScene('cover'),
    routeScene('stat', 0),
    routeScene('stat', 1),
    {
      type: 'journey',
      title: '흔한 하루를 따라가면',
      basis: '어느 직장인의 하루 · 예시',
      limit: { label: '하루 기준', figure: fig({ value: 2300 }) },
      stops: [
        { label: '아침', time: '08:10', name: '김밥 한 줄', sub: '편의점 · 250g', figure: fig({ value: 1119 }), total: 1119, percent: 49 },
        { label: '점심', time: '12:30', name: '김치찌개', sub: '식당 한 그릇 · 400g', figure: fig({ value: 1964 }), total: 3083, percent: 134 },
        { label: '저녁', time: '19:20', name: '라면 한 봉', sub: '집에서 · 115g', figure: fig({ value: 1720 }), total: 4803, percent: 209 },
      ],
      crossAt: 1,
      multiple: 2,
      versus: null,
      note: '예시로 꾸민 하루예요.',
    },
    {
      type: 'journey',
      title: '따라가기 제목이 한도까지 길어 세 줄이 되는 빽빽한 경우',
      basis: '잣대가 한도까지 긴 어느 하루의 예시 글',
      limit: { label: '기준이름 여덟자', figure: fig({ value: 2300 }) },
      stops: [
        { label: '이른 아침에', time: '07:30', name: '이름이 한도까지 긴 끼니', sub: '옆 글도 한도까지 길다 · 1,000ml', figure: fig({ value: 150 }), total: 150, percent: 7 },
        { label: '간식', time: null, name: '우유', sub: null, figure: fig({ value: 100 }), total: 250, percent: 11 },
        { label: '점심', time: '12:30', name: '국수', sub: '식당 한 그릇 · 900g', figure: fig({ value: 1964 }), total: 2214, percent: 96 },
        { label: '저녁', time: '19:20', name: '라면 한 봉', sub: '집에서 · 115g', figure: fig({ value: 1720 }), total: 3934, percent: 171 },
      ],
      crossAt: 3,
      multiple: null,
      versus: { label: '견줄 하루의 이름', total: 4803 },
      note: LONG_NOTE,
    },
    {
      type: 'journey',
      title: '값을 모르는 끼니가 있을 때',
      basis: '어느 하루 · 예시',
      limit: { label: '넣은 당 기준', figure: fig({ value: 50, unit: 'g' }) },
      stops: [
        { label: '아침', time: '08:00', name: '라떼 한 컵', sub: '250ml', figure: fig({ value: 9.6, unit: 'g' }), total: 9.6, percent: 19 },
        { label: '점심', time: null, name: '값을 모르는 음료', sub: null, figure: fig({ unit: 'g' }), total: null, percent: null },
        { label: '저녁', time: null, name: '콜라 한 캔', sub: '355ml', figure: fig({ value: 36, unit: 'g' }), total: null, percent: null },
      ],
      crossAt: null,
      multiple: null,
      versus: null,
      note: null,
    },
    {
      type: 'journey',
      title: '두 끼뿐일 때',
      basis: '어느 하루 · 예시',
      limit: { label: '넣은 당 기준', figure: fig({ value: 50, unit: 'g' }) },
      stops: [
        { label: '점심', time: '12:10', name: '콜라 큰 병', sub: '1,250ml', figure: fig({ value: 132, unit: 'g' }), total: 132, percent: 264 },
        { label: '저녁', time: null, name: '요거트', sub: '100g', figure: fig({ value: 9.4, unit: 'g' }), total: 141, percent: 282 },
      ],
      crossAt: 0,
      multiple: 3,
      versus: { label: '어제', total: 30 },
      note: '덧말이 한 줄일 때.',
    },
    routeScene('list'),
    routeScene('outro'),
  ],
};

type SpreadDish = Extract<MealStoryType['scenes'][number], { type: 'spread' }>['dishes'][number];
const dish = (label: string, kind: SpreadDish['kind'], value: number | null, share: number | null, over: Partial<SpreadDish> = {}): SpreadDish => ({
  label,
  sub: null,
  kind,
  figure: fig({ value, unit: 'g' }),
  share,
  highlight: false,
  ...over,
});

/**
 * 밥상 그림체 점검 — 밥상이 그리는 다섯 장면. 한 상은 넷: 흔한 모양(다섯 그릇, 새로 올린 큰 접시와 견줄 상), 가장 빽빽한 경우
 * (그릇 여섯 + 이름이 한도까지 긴 그릇 + 세 줄 제목 + 긴 덧말, 아주 큰 값과 아주 작은 값이 함께), 값을 모르는 그릇이 낀 경우,
 * 셋뿐이고 값이 같은 경우(소수점 값, 모습 없는 그릇).
 */
export const variantTableStory: MealStoryType = {
  ...variantStory,
  slug: 'variants-table',
  look: 'table',
  topic: { nutrient: 'protein', direction: 'increase' },
  scenes: [
    routeScene('cover'),
    routeScene('stat', 0),
    routeScene('stat', 1),
    {
      type: 'spread',
      title: '불고기 한 접시면',
      basis: '집밥 한 상 · 예시',
      dishes: [
        dish('흰쌀밥', 'rice', 5.6, 11, { sub: '한 공기 · 210g' }),
        dish('된장찌개', 'stew', 6.8, 14, { sub: '한 그릇 · 200g' }),
        dish('배추김치', 'kimchi', 0.8, 2),
        dish('감자볶음', 'side', 2.7, 6),
        dish('소불고기', 'meat', 33, 67, { sub: '한 접시 · 200g', highlight: true }),
      ],
      total: 49,
      unit: 'g',
      top: 4,
      versus: { label: '처음 한 상', total: 16 },
      note: '예시로 차린 상이에요.',
    },
    {
      type: 'spread',
      title: '한 상 제목이 한도까지 길어서 세 줄이 되는 가장 빽빽한 경우',
      basis: '잣대가 한도까지 긴 어느 한 상의 예시 글',
      dishes: [
        dish('이름여덟자인밥', 'rice', 7.1, 5),
        dish('미역국', 'soup', 2.6, 2),
        dish('나물', 'greens', 0.4, 0),
        dish('고등어구이', 'fish', 46.8, 35, { highlight: true }),
        dish('두부조림', 'tofu', 12, 9),
        dish('닭볶음탕', 'meat', 66, 49),
      ],
      total: 135,
      unit: 'g',
      top: 5,
      versus: { label: '견줄 상의 이름 열자', total: 16 },
      note: LONG_NOTE,
    },
    {
      type: 'spread',
      title: '값을 모르는 그릇이 있을 때',
      basis: '어느 한 상 · 예시',
      dishes: [dish('흰쌀밥', 'rice', 5.6, null), dish('모르는 국', 'soup', null, null), dish('달걀찜', 'egg', 10, null), dish('김치', 'kimchi', 0.8, null)],
      total: null,
      unit: 'g',
      top: null,
      versus: null,
      note: null,
    },
    {
      type: 'spread',
      title: '세 그릇뿐일 때',
      basis: '어느 한 상 · 예시',
      dishes: [dish('밥', 'rice', 5.5, 33), dish('국', 'soup', 5.5, 33), dish('모습 없는 그릇', null, 5.5, 33)],
      total: 16.5,
      unit: 'g',
      top: 0,
      versus: { label: '어제', total: 49 },
      note: '덧말이 한 줄일 때.',
    },
    routeScene('list'),
    routeScene('outro'),
  ],
};

type BoardItem = Extract<MealStoryType['scenes'][number], { type: 'board' }>['items'][number];
const block = (label: string, value: number | null, cells: number | null, percent: number | null, over: Partial<BoardItem> = {}): BoardItem => ({
  label,
  sub: null,
  figure: fig({ value, unit: 'g' }),
  cells,
  percent,
  total: null,
  ...over,
});
const sugarLimit = { label: '하루 기준', figure: fig({ value: 50, unit: 'g' }) };

/**
 * 도트 블록 그림체 점검 — 도트 블록이 그리는 다섯 장면. 큰 숫자는 셋(내 값이 있는 것, 값 없는 것, 판으로 놓는 기준 하나),
 * 칸 채우기는 일곱: 따로 세는 판 셋(흔한 모양 다섯 · 여섯에 세 줄 제목·긴 덧말·판을 넘는 항목·아주 작은 값 · 셋뿐이고 값을 모르는
 * 항목), 쌓는 판 넷(흔한 모양 — 마지막에서 넘는다 · 넷에 백 칸짜리 판·세 줄 제목·긴 덧말·그리는 줄보다 더 넘친다 · 둘뿐이고 끝까지
 * 안 넘는 소수점 값 · 값을 모르는 항목).
 */
export const variantPixelStory: MealStoryType = {
  ...variantStory,
  slug: 'variants-pixel',
  look: 'pixel',
  topic: { nutrient: 'sugar', direction: 'reduce' },
  scenes: [
    routeScene('cover'),
    routeScene('stat', 0),
    routeScene('stat', 1),
    {
      type: 'stat',
      title: '넣은 당, 하루 이 안으로',
      figures: [{ label: '넣은 당 하루 기준', figure: fig({ value: 50, unit: 'g', detail: '하루 열량의 10% 이내' }) }],
      note: '이 편에서는 이 기준을 쉰 칸짜리 판으로 놓아요.',
    },
    {
      type: 'board',
      title: '빵 한 개가 채우는 칸',
      basis: '한 개씩 · 제품들의 가운데 값',
      limit: sugarLimit,
      cells: 50,
      cell: 1,
      stack: false,
      items: [
        block('머핀', 27, 27, 54, { sub: '한 개 · 110g' }),
        block('단팥빵', 18, 18, 36, { sub: '한 개 · 100g' }),
        block('소보로빵', 18, 18, 36, { sub: '한 개 · 100g' }),
        block('도넛', 14, 14, 28, { sub: '한 개 · 80g' }),
        block('크림빵', 14, 14, 28, { sub: '한 개 · 100g' }),
      ],
      crossAt: null,
      multiple: null,
      note: '종류마다 제품 수백 개의 가운데 값이에요.',
    },
    {
      type: 'board',
      title: '칸 채우기 제목이 한도까지 길어서 세 줄이 되는 가장 빽빽한 경우',
      basis: '잣대가 한도까지 긴 어느 간식들의 예시 글',
      limit: { label: '기준이름 여덟자', figure: fig({ value: 50, unit: 'g' }) },
      cells: 50,
      cell: 1,
      stack: false,
      items: [
        block('이름여덟자인빵', 66, 66, 132, { sub: '옆 글도 한도까지 길다 · 1,000ml' }),
        block('콜라', 36, 36, 72, { sub: '한 캔 · 355ml' }),
        block('무가당 차', 0, 0, 0),
        block('사탕 한 알', 0.4, 1, 1),
        block('쿠키', 50, 50, 100),
        block('스낵', 3.2, 3, 6, { sub: '한 봉지 · 80g' }),
      ],
      crossAt: null,
      multiple: null,
      note: LONG_NOTE,
    },
    {
      type: 'board',
      title: '값을 모르는 항목이 있을 때',
      basis: '한 개씩',
      limit: sugarLimit,
      cells: 50,
      cell: 1,
      stack: false,
      items: [block('머핀', 27, 27, 54, { sub: '한 개 · 110g' }), block('모르는 빵', null, null, null), block('단팥빵', 18, 18, 36)],
      crossAt: null,
      multiple: null,
      note: null,
    },
    {
      type: 'board',
      title: '같이 먹으면 판이 넘쳐요',
      basis: '어느 날의 간식 · 예시',
      limit: sugarLimit,
      cells: 50,
      cell: 1,
      stack: true,
      items: [
        block('크림빵', 14, 14, 28, { sub: '한 개 · 100g', total: 14 }),
        block('쿠키·비스킷', 23, 23, 74, { sub: '한 봉지 · 100g', total: 37 }),
        block('콜라·사이다', 36, 36, 146, { sub: '한 캔 · 355ml', total: 73 }),
      ],
      crossAt: 2,
      multiple: null,
      note: '예시로 고른 간식이에요.',
    },
    {
      type: 'board',
      title: '쌓는 판의 제목이 한도까지 길어서 세 줄이 되는 빽빽한 경우',
      basis: '잣대가 한도까지 긴 어느 하루의 예시 글',
      limit: { label: '기준이름 여덟자', figure: fig({ value: 2300 }) },
      cells: 100,
      cell: 23,
      stack: true,
      items: [
        { label: '이름여덟자인국', sub: '옆 글도 한도까지 길다 · 1,000ml', figure: fig({ value: 1964 }), cells: 85, percent: 85, total: 1964 },
        { label: '라면', sub: '한 봉 · 115g', figure: fig({ value: 1720 }), cells: 75, percent: 160, total: 3684 },
        { label: '김밥', sub: null, figure: fig({ value: 1119 }), cells: 49, percent: 209, total: 4803 },
        { label: '김치', sub: '한 접시 · 50g', figure: fig({ value: 310 }), cells: 13, percent: 222, total: 5113 },
      ],
      crossAt: 1,
      multiple: 2,
      note: LONG_NOTE,
    },
    {
      type: 'board',
      title: '둘뿐이고 안 넘을 때',
      basis: '어느 날의 간식 · 예시',
      limit: { label: '넣은 당 기준', figure: fig({ value: 25, unit: 'g' }) },
      cells: 50,
      cell: 0.5,
      stack: true,
      items: [block('라떼', 4.5, 9, 18, { sub: '한 컵 · 250ml', total: 4.5 }), block('요거트', 9.4, 19, 56, { total: 14 })],
      crossAt: null,
      multiple: null,
      note: '덧말이 한 줄일 때.',
    },
    {
      type: 'board',
      title: '쌓다가 값을 모를 때',
      basis: '어느 날의 간식 · 예시',
      limit: sugarLimit,
      cells: 50,
      cell: 1,
      stack: true,
      items: [block('크림빵', 14, 14, 28, { total: 14 }), block('모르는 음료', null, null, null), block('콜라', 36, null, null, { sub: '한 캔 · 355ml' })],
      crossAt: null,
      multiple: null,
      note: null,
    },
    routeScene('list'),
    routeScene('outro'),
  ],
};

/** 로그인한 사람의 값(예시) — 나트륨은 기준을 넘고, 식이섬유는 기록이 모자란 경우. */
export const variantMine: MotionMine = {
  sodium: { value: 3120, unit: 'mg', percent: 136, standard: 2300, statusLabel: '많음', over: true, change: null },
};

/** 식이섬유 값이 있는 사람 — 내 기준(여자 20g)이 원고의 첫 기준 숫자와 다르고, 판정은 '조금 부족'. 일반 숫자 장면의 쪽지를 본다. */
export const variantMineFiber: MotionMine = {
  fiber: { value: 16.4, unit: 'g', percent: 82, standard: 20, statusLabel: '조금 부족', over: false, change: null },
};

/** 내 기준이 원고의 성인 기준과 다른 사람(65~74세 2,100mg) — 2,200mg 은 성인 기준 안이지만 내 기준으로는 넘는다. */
export const variantMineSenior: MotionMine = {
  sodium: { value: 2200, unit: 'mg', percent: 105, standard: 2100, statusLabel: '많음', over: true, change: null },
};

/** 직전 2주보다 달라진 사람 — 내 값 칸에 변화 쪽지가 하나 더 붙는다(나트륨은 줄고 식이섬유는 늘었다). */
export const variantMineChanged: MotionMine = {
  sodium: { value: 2760, unit: 'mg', percent: 120, standard: 2300, statusLabel: '많음', over: true, change: '직전 2주보다 12% 줄었어요' },
  fiber: { value: 16.4, unit: 'g', percent: 82, standard: 20, statusLabel: '조금 부족', over: false, change: '직전 2주보다 20% 늘었어요' },
};

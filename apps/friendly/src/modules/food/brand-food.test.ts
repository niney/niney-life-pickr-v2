import { describe, expect, it } from 'vitest';
import { MenuServingResolver, type BrandFoodFile } from './brand-food.js';
import { readBrandFoods } from './brand-food.data.js';
import { DEFAULT_LEXICON as LEX } from './engine/index.js';

// 업체 제공 영양정보·조각 수 규칙 — 작은 표로 규칙을 고정하고, 실제 파일은 대표 메뉴 몇 개만 확인한다.
const file: Pick<BrandFoodFile, 'brands'> = {
  brands: [
    {
      name: 'KFC',
      items: [
        ['버거', '징거버거', 246, 14.67, 385, 225],
        ['버거', '징거타워버거', 238, null, null, 303],
        ['버거', '징거 BLT 버거', 210, null, null, 259],
        ['버거', '징거BLT버거', 246, null, null, 283],
        ['버거', '클래식징거통다리', 271, null, null, 234],
        ['버거', '치즈징거통다리', 274, null, null, 270],
        ['버거', '칠리징거통다리', 258, null, null, 258],
        ['버거', '커넬 오리지널', 287, null, null, 173],
        ['소스', '커넬오리지널 파우더', 375, null, null, 20],
      ],
    },
    { name: '비비큐', items: [['닭튀김', '황금올리브 치킨 핫윙', 313, null, null, null]] },
    {
      name: '스타벅스',
      items: [
        ['커피', '카페 라떼 아이스(ICED) (Tall)', 31, null, null, 355],
        ['커피', '카페 라떼 핫(HOT) (Grande)', 51, null, null, 473],
        ['커피', '카페 라떼 핫(HOT) (Tall)', 51, null, null, 355],
        ['케이크', '세븐 레이어 가나슈 케이크', 433, null, null, 510],
      ],
    },
    {
      name: '피자헛',
      items: [
        ['피자', '치즈 피자 (L)', 263, null, null, 1077],
        ['피자', '소세지 피자 (L)', 305, null, null, 900],
        ['피자', '까르보나라 피자 (L)', 243, null, null, 900],
        ['피자', '베이컨(R)', 198, null, null, 700],
      ],
    },
    { name: '달콤', items: [['커피', '아메리카노', 3, null, null, 355]] },
    { name: '맘스터치', items: [['버거', '새우 버거', 240, null, null, 200], ['닭튀김', '치즈볼 (2조각)', 300, null, null, 60]] },
    { name: '롯데리아', items: [['버거', '새우 버거', 275, null, null, 179], ['버거', '칠리새우 버거', 250, null, null, 200]] },
    { name: '봉수아피자', items: [['닭튀김', '훈제치킨', 140, null, null, 630], ['면류', '까르보나라', 150, null, null, 400]] },
  ],
};
const resolver = new MenuServingResolver(file);
const kcals = (menu: string, place: string | null) =>
  resolver.resolveMenu(menu, place, LEX)?.map((f) => [f.name, f.nutrition && Math.round(f.nutrition.kcal!)]) ?? null;

describe('업체 제공 영양정보', () => {
  it('식당 이름이 그 업체면 메뉴명으로 찾는다 — 단품은 버거만, 세트는 감자튀김·콜라까지', () => {
    expect(kcals('징거', 'KFC 목동점')).toEqual([['징거', 554]]);
    expect(kcals('징거타워 세트 (단품)', 'KFC 목동점')).toEqual([['징거타워', 721]]);
    expect(kcals('징거타워 세트 (세트)', 'KFC 목동점')).toEqual([['징거타워', 721], ['감자튀김', 275], ['콜라', null]]);
    expect(kcals('징거버거단품', 'KFC')).toEqual([['징거버거', 554]]);
    expect(resolver.resolveMenu('징거', 'KFC 목동점', LEX)![0]!.nutrition).toMatchObject({
      basis: 'direct',
      nutritionFrom: 'KFC 제공 영양정보 · 징거버거 225g',
      proteinG: expect.closeTo(33, 0),
    });
  });

  it('같은 메뉴가 표기만 달리 두 번 있으면 나중에 등록된 값', () => {
    expect(kcals('징거BLT', 'KFC 목동점')).toEqual([['징거BLT', 696]]);
  });

  it('없는 버거는 같은 업체의 닮은 버거로 추정이라고 밝힌다', () => {
    const [food] = resolver.resolveMenu('칙폴레맵징거통다리 세트 (단품)', 'KFC 목동점', LEX)!;
    expect(food).toMatchObject({
      name: '칙폴레맵징거통다리',
      nutrition: { basis: 'donor_estimate', nutritionFrom: 'KFC 징거통다리 3종 중앙값' },
    });
    expect(Math.round(food!.nutrition!.kcal!)).toBe(666);
  });

  it('구성을 모르는 박스·묶음과 다른 종류는 잇지 않는다', () => {
    expect(kcals('징거 박스', 'KFC 목동점')).toBeNull();
    expect(kcals('치킨&징거버거세트', 'KFC 목동점')).toBeNull();
    expect(kcals('햄버거', 'KFC 목동점')).toBeNull();
    // 시즈닝은 버거 '커넬 오리지널' 이 아니라 파우더.
    expect(kcals('커넬오리지널시즈닝', 'KFC 목동점')).toEqual([['커넬오리지널시즈닝', 75]]);
  });

  it('업체 이름은 말이 끊겨야 한다 — 별칭과 뒤에 붙는 말(치킨)은 받는다', () => {
    expect(kcals('황금올리브 치킨 핫윙', 'BBQ치킨 부천은하마을점')).toEqual([['황금올리브 치킨 핫윙', 626]]);
    expect(kcals('아메리카노', '달콤한집')).toBeNull();
    expect(kcals('아메리카노', '달콤 강남점')).toEqual([['아메리카노', 11]]);
  });

  it('음료는 적힌 온도·크기를 고르고 안 적혔으면 뜨거운 것·작은 것', () => {
    expect(kcals('카페 라떼', '스타벅스 강남점')).toEqual([['카페 라떼', 181]]);
    expect(kcals('아이스 카페 라떼', '스타벅스 강남점')).toEqual([['아이스 카페 라떼', 110]]);
    expect(kcals('카페 라떼 (Grande)', '스타벅스 강남점')).toEqual([['카페 라떼', 241]]);
  });

  it('한 판·한 통 중량은 1인분으로 줄이고 그렇게 밝힌다', () => {
    const pizza = resolver.resolveMenu('치즈 피자', '피자헛 강남점', LEX)![0]!.nutrition!;
    expect([Math.round(pizza.kcal!), pizza.basis]).toEqual([552, 'typical_portion']);
    expect(kcals('세븐 레이어 가나슈 케이크', '스타벅스')).toEqual([['세븐 레이어 가나슈 케이크', 433]]);
  });
});

describe('조각 수', () => {
  it('치킨·텐더·윙은 1조각 중량 × 조각 수 — 어느 식당이든', () => {
    expect(kcals('오리지널치킨 (1조각)', 'KFC 목동점')).toEqual([['오리지널치킨', 233]]);
    expect(kcals('오리지널치킨 (8조각)', 'KFC 목동점')).toEqual([['오리지널치킨', 1863]]);
    expect(kcals('텐더 4조각', null)).toEqual([['텐더', 342]]);
    expect(kcals('핫윙 6P', '동네치킨')).toEqual([['핫윙', 439]]);
  });

  it('업체 값이 몇 조각인지 알면 그 비율로, 근거가 없는 것은 비운다', () => {
    expect(kcals('치즈볼 (4조각)', '맘스터치 목동점')).toEqual([['치즈볼', 360]]);
    expect(kcals('너겟 4조각', 'KFC 목동점')).toBeNull();
    expect(kcals('순살치킨 10조각', null)).toBeNull();
    expect(kcals('고기만두 5개', null)).toBeNull();
  });
});

describe('식단 항목 하나', () => {
  const kcal = (item: Parameters<typeof resolver.resolveItem>[0]) => {
    const n = resolver.resolveItem(item, LEX);
    return n && Math.round(n.kcal!);
  };
  it('식당 메뉴에서 넣은 줄은 그 메뉴의 구성에서 — 콜라는 카탈로그로 넘긴다', () => {
    const set = { menuName: '징거타워 세트 (세트)', placeName: 'KFC 목동점' };
    expect(kcal({ name: '징거타워', ...set })).toBe(721);
    expect(kcal({ name: '감자튀김', ...set })).toBe(275);
    expect(kcal({ name: '콜라', ...set })).toBeNull();
    expect(kcal({ name: '텐더', menuName: '텐더 4조각', placeName: 'KFC 목동점' })).toBe(342);
  });

  it('직접 적은 이름 — 업체 이름을 앞에 적었거나 그 업체에서 먹었거나, 한 업체에만 있거나', () => {
    expect(kcal({ name: 'KFC 징거버거' })).toBe(554);
    expect(kcal({ name: '징거타워', placeName: 'KFC 목동점' })).toBe(721);
    expect(kcal({ name: '징거타워' })).toBeNull();
    expect(Math.round(resolver.uniqueByName('징거타워', LEX)!.kcal!)).toBe(721);
    expect(resolver.uniqueByName('새우버거', LEX)).toBeNull(); // 두 업체에 있다
    expect(resolver.uniqueByName('김치찌개', LEX)).toBeNull();
  });

  it('업체를 모르면 끝말(피자·치킨)까지 같은 이름만 — 반찬 소세지가 소세지피자 값을 받지 않게', () => {
    const at = (name: string) => {
      const n = resolver.uniqueByName(name, LEX);
      return n && Math.round(n.kcal!);
    };
    expect(at('소세지')).toBeNull();
    expect(at('훈제')).toBeNull();
    // 토핑만 이름인 피자('베이컨(R)')도 업체를 모르면 베이컨이다.
    expect(at('베이컨')).toBeNull();
    expect(at('소세지 피자')).toBe(641);
    expect(at('훈제치킨')).toBe(882);
    // 같은 이름의 음식이 다른 업체에 따로 있으면 그것 — 까르보나라피자와 섞이지 않는다.
    expect(at('까르보나라')).toBe(600);
    // 버거는 끝말을 빼고도 부르지만('징거타워'), 그 말만으로 다른 음식이면 잇지 않는다.
    expect(at('칠리새우')).toBeNull();
    expect(at('칠리새우버거')).toBe(500);
    // 업체를 알면 예전처럼 끝말 없이도 찾는다.
    expect(kcal({ name: '소세지', placeName: '피자헛 강남점' })).toBe(641);
  });
});

describe('커밋된 파일(brand-foods.json.gz)', () => {
  it('업체 100곳 이상이고 대표 메뉴가 상식적인 값이다', () => {
    const data = readBrandFoods();
    expect(data.brands.length).toBeGreaterThan(100);
    const real = new MenuServingResolver(data);
    const at = (menu: string, place: string) => Math.round(real.resolveMenu(menu, place, LEX)![0]!.nutrition!.kcal!);
    expect(at('징거타워', 'KFC 목동점')).toBe(721);
    expect(at('빅맥', '맥도날드 강남점')).toBe(582);
    expect(at('싸이버거 단품', '맘스터치 목동파리공원점')).toBe(593);
    expect(at('카페 아메리카노', '스타벅스 수원성균관대점')).toBe(11);
    // 업체 메뉴에만 있는 이름은 업체를 몰라도 찾고, 업체 메뉴의 앞말일 뿐인 흔한 이름은 잇지 않는다.
    expect(Math.round(real.uniqueByName('빅맥', LEX)!.kcal!)).toBe(582);
    const plain = ['소세지', '날개', '훈제', '순살', '강정', '쭈꾸미', '차슈', '부라타치즈', '돼지 불백', '고추장불고기', '야채', '한우불고기'];
    expect(plain.filter((name) => real.uniqueByName(name, LEX))).toEqual([]);
  });
});

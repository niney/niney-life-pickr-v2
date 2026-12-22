import { describe, expect, it, vi } from 'vitest';
import type { MenuBoardItemType, NaverMenuBoardImageType } from '@repo/api-contract';
import { NaverMenuBoardReader, needsMenuBoardRead } from './menu-board.naver.js';
import {
  buildMenuBoardMenus,
  carryMenuBoardReads,
  menuBoardPriceCheck,
  NAVER_MENU_BOARD_MAX_FAILURES,
  nextMenuBoardFailure,
  toPublicMenuBoard,
} from './menu-board.naver-match.js';
import { MENU_BOARD_PROMPT_VERSION } from './menu-board.prompt.js';
import { MenuBoardError } from './menu-board.service.js';

const item = (name: string, price: string | null = null): MenuBoardItemType => ({ name, price, description: null });
const image = (url: string, uploadedOn: string | null, items?: MenuBoardItemType[]): NaverMenuBoardImageType => ({
  url,
  uploadedOn,
  ...(items
    ? { read: { items, model: 'kimi-k3', readAt: '2026-10-10T00:00:00.000Z', promptVersion: MENU_BOARD_PROMPT_VERSION } }
    : {}),
});

describe('buildMenuBoardMenus — 구분값 origin', () => {
  it('사진에만 있는 메뉴는 menu-board, 등록 메뉴와 같은 메뉴는 registered + 가격 비교', () => {
    const menus = buildMenuBoardMenus(
      [
        { name: '삼선간짜장', price: '10000' },
        { name: '짬뽕', price: '9000' },
        { name: '화덕족발', price: '39,000~49,000원' },
        { name: '물만두', price: null },
      ],
      [
        image('https://x/a.png', '2025-04-29', [
          item('삼선간짜장', '12,000'),
          item('짬뽕', '9,000'),
          item('화덕 족발', '54,000원'),
          item('물만두 (20P)', '7,000'),
          item('고량주', '9,000'),
        ]),
      ],
    );
    expect(menus.map((m) => [m.name, m.origin, m.registeredName, m.priceCheck])).toEqual([
      ['삼선간짜장', 'registered', '삼선간짜장', 'different'],
      ['짬뽕', 'registered', '짬뽕', 'same'],
      ['화덕 족발', 'registered', '화덕족발', 'range'],
      ['물만두 (20P)', 'registered', '물만두', 'unknown'],
      ['고량주', 'menu-board', null, null],
    ]);
    expect(menus[4]).toMatchObject({ imageUrl: 'https://x/a.png', uploadedOn: '2025-04-29', price: '9,000' });
  });

  it('같은 메뉴가 여러 사진에 있으면 최근 사진 것을 쓰고, 영문 병기는 빼고 짝짓는다', () => {
    const menus = buildMenuBoardMenus(
      [{ name: '커플세트', price: '49900' }],
      [
        image('https://x/old.png', '2025-02-21', [item('커플 세트 Couple SET', '45,9')]),
        image('https://x/new.png', '2026-05-13', [item('커플 세트 Couple SET', '49,9')]),
        image('https://x/none.png', null),
      ],
    );
    expect(menus).toHaveLength(1);
    expect(menus[0]).toMatchObject({ origin: 'registered', priceCheck: 'same', imageUrl: 'https://x/new.png' });
  });

  it('짝지은 등록 메뉴의 크기·옵션 변형은 registered 로 두되 가격은 견주지 않는다', () => {
    const menus = buildMenuBoardMenus(
      [{ name: '쟁반국수', price: '7000' }],
      [image('https://x/a.png', null, [item('쟁반국수', '7,000'), item('쟁반국수 대', '10,000')])],
    );
    expect(menus.map((m) => [m.name, m.origin, m.priceCheck])).toEqual([
      ['쟁반국수', 'registered', 'same'],
      ['쟁반국수 대', 'registered', null],
    ]);
  });

  // 2026-12 최근 등록 가게의 사진을 눈으로 대조해 고른 사례 — [등록 메뉴, 사진 항목, 같은 메뉴로 보는가].
  it.each([
    // 용량·크기·꾸밈말·표기만 다르면 같은 메뉴(예전엔 '등록 메뉴에 없는 메뉴' 로 나왔다)
    ['청수갈비 22000', '청수갈비 250g 22,000', true],
    ['불닭치킨 16000', '불닭 16,000', true],
    ['스윗갈릭치킨 16000', '스위트갈릭치킨 16,000', true],
    ['반반반치킨(3가지맛) 23000', '반반반(크리+양념+간장)순살변경가능+4500원 23,000', true],
    ['소갈비 전골 大 1,200g 🐂 85000', '소갈비 수육전골 (大) 85,0', true],
    ['30년 쉐프 전통의 맛 진국 닭한마리 29000', '닭한마리 (2인분 (1마리)) 29,000', true],
    ['고소한 한끼 [들깨 된장전골]😊 11000', '들깨 된장전골 10,0', true],
    ['낙지수구레-대 65000', '산낙지수구레 (대) 65,000', true],
    ['찹살순대 5000', '찹쌀순대 5,000', true],
    ['쇠고기 쌀국수 8000', '소고기쌀국수 6,000', true],
    ['生삼겹살 15000', '생 삼겹살 15.0', true],
    // 이름이 겹쳐도 가격이 다르거나 말이 다르면 다른 메뉴(예전엔 등록 메뉴로 묶여 숨었다)
    ['라멘 11000', '냉라멘 10,000', false],
    ['족발 41000', '불족발 (대) 54,000', false],
    ['파뱅이치킨 25000', '파뱅이 11,900', false],
    ['치즈떡볶이 6000', '치즈라볶이 5,000', false],
    ['물냉면 9000', '불냉면 10,000', false],
    ['감자튀김 3500', '탄산음료+감자튀김 4,100', false],
  ])('%s ↔ %s → %s', (reg, photo, same) => {
    const split = (text: string): [string, string] => {
      const at = text.lastIndexOf(' ');
      return [text.slice(0, at), text.slice(at + 1)];
    };
    const [regName, regPrice] = split(reg);
    const [name, price] = split(photo);
    const [menu] = buildMenuBoardMenus(
      [{ name: regName, price: regPrice }],
      [image('https://x/a.png', null, [item(name, price)])],
    );
    expect(menu!.origin).toBe(same ? 'registered' : 'menu-board');
    expect(menu!.registeredName).toBe(same ? regName : null);
  });

  it("묶어 적은 등록 메뉴('파스타')에는 낱개 메뉴를 잇지 않고, 묶어 적은 사진 이름('냉면')은 등록 메뉴로 본다", () => {
    const pasta = buildMenuBoardMenus(
      [{ name: '파스타', price: '8900' }],
      [image('https://x/a.png', null, [item('버섯크림파스타', '8,900'), item('트러플오일파스타', '8,900'), item('관자크림파스타', '11,900')])],
    );
    expect(pasta.map((m) => m.origin)).toEqual(['menu-board', 'menu-board', 'menu-board']);
    const noodle = buildMenuBoardMenus(
      [{ name: '물냉면', price: '8000' }, { name: '비빔냉면', price: '8000' }],
      [image('https://x/a.png', null, [item('냉면', '8.0')])],
    );
    expect(noodle.map((m) => [m.origin, m.priceCheck])).toEqual([['registered', null]]);
  });

  it('가격 없이 한 번 더 적힌 이름은 등록 메뉴의 되풀이로 본다', () => {
    const menus = buildMenuBoardMenus(
      [{ name: '야들보들 등심꽃살보쌈', price: '30000' }],
      [image('https://x/a.png', null, [item('등심꽃살보쌈 (중)', '30,000'), item('등심꽃살보쌈 한상')])],
    );
    expect(menus[0]!.origin).toBe('registered');
    expect(menus.filter((m) => m.origin === 'menu-board').map((m) => m.name)).toEqual(['등심꽃살보쌈 한상']);
    const repeat = buildMenuBoardMenus(
      [{ name: '꽃육사시미와 육회셋트', price: '45000' }],
      [image('https://x/a.png', null, [item('꽃육사시미와 육회셋트', '45.0'), item('꽃육사시미와 육회')])],
    );
    expect(repeat.map((m) => m.origin)).toEqual(['registered', 'registered']);
  });

  it('다른 사진에 설명만 달리 한 번 더 적힌 메뉴는 최근 사진 것만 — 가격이 다르거나 같은 사진이면 그대로', () => {
    const menus = buildMenuBoardMenus(
      [],
      [
        image('https://x/old.png', '2026-02-28', [item('모듬 사리(떡볶이+만두)', '4,000'), item('닭죽 (특)', '5,000')]),
        image('https://x/new.png', '2026-12-09', [item('모듬사리', '4,000'), item('닭죽', '3,000'), item('냉면(물)', '9,000'), item('냉면(비빔)', '9,000')]),
      ],
    );
    expect(menus.map((m) => m.name)).toEqual(['모듬사리', '닭죽', '냉면(물)', '냉면(비빔)', '닭죽 (특)']);
  });

  it('외국어 번역판은 빼고, 가격이 겹치지 않는 외국어 목록(와인)은 남긴다', () => {
    const menus = buildMenuBoardMenus(
      [{ name: '숙성 목살', price: '17000' }],
      [
        image('https://x/ko.png', '2026-01-01', [item('숙성 삼겹살', '17,0'), item('미나리전', '12,0')]),
        image('https://x/en.png', '2026-01-01', [item('pork belly', '17,0'), item('Water parsley pancake', '12,0')]),
        image('https://x/wine.png', '2026-01-01', [item('E.Guigal, Condrieu Blanc', '180,000'), item('Pinot Noir', '95,000')]),
      ],
    );
    expect(menus.map((m) => m.name)).toEqual(['숙성 삼겹살', '미나리전', 'E.Guigal, Condrieu Blanc', 'Pinot Noir']);
  });

  it('읽은 사진이 없으면 빈 목록', () => {
    expect(buildMenuBoardMenus([{ name: 'a', price: null }], [image('https://x/a.png', null)])).toEqual([]);
  });

  it('같은 입력은 기억한 짝을 쓰되, 돌려준 항목을 고쳐도 다음 결과는 그대로이고 입력이 바뀌면 다시 짝짓는다', () => {
    const registered = [{ name: '쟁반국수', price: '7000' }];
    const images = [image('https://x/a.png', '2026-01-01', [item('쟁반국수', '7,000'), item('고량주', '9,000')])];
    const first = buildMenuBoardMenus(registered, images);
    first[0]!.origin = 'menu-board';
    // 크롤의 최종 저장처럼 스냅샷 JSON 을 거친 같은 값.
    const again = buildMenuBoardMenus(JSON.parse(JSON.stringify(registered)), JSON.parse(JSON.stringify(images)));
    expect(again.map((m) => [m.name, m.origin])).toEqual([
      ['쟁반국수', 'registered'],
      ['고량주', 'menu-board'],
    ]);
    // 등록 메뉴 가격이 바뀌면 다시 짝지어 가격 비교가 바뀐다.
    const changed = buildMenuBoardMenus([{ name: '쟁반국수', price: '8000' }], images);
    expect(changed[0]!.priceCheck).toBe('different');
  });

  it('가격 비교 — 범위·없음·같음·다름', () => {
    expect(menuBoardPriceCheck('39,000~49,000원', '54,000')).toBe('range');
    expect(menuBoardPriceCheck(null, '5,000')).toBe('unknown');
    expect(menuBoardPriceCheck('25900', '25,9')).toBe('same');
    expect(menuBoardPriceCheck('18900', '17,9')).toBe('different');
  });

  it('새 사진 목록에 같은 주소의 직전 읽기 결과·실패 기록을 이어 붙인다', () => {
    const failure = { count: 2, lastError: 'x', lastAt: 'x', promptVersion: MENU_BOARD_PROMPT_VERSION };
    const previous = [
      image('https://x/a.png', null, [item('a')]),
      image('https://x/gone.png', null, [item('b')]),
      { ...image('https://x/bad.png', null), failure },
    ];
    const next = carryMenuBoardReads(
      [image('https://x/a.png', null), image('https://x/new.png', null), image('https://x/bad.png', null)],
      previous,
    );
    expect(next[0]!.read?.items).toEqual([item('a')]);
    expect(next[0]!.failure).toBeUndefined();
    expect(next[1]).toEqual(image('https://x/new.png', null));
    expect(next[2]).toEqual({ ...image('https://x/bad.png', null), failure });
  });
});

describe('toPublicMenuBoard — 공개 상세', () => {
  const different = (uploadedOn: string | null) => ({
    name: '짜장면',
    price: '7,000원',
    description: null,
    origin: 'registered' as const,
    registeredName: '북경짜장면',
    registeredPrice: '5000',
    priceCheck: 'different' as const,
    imageUrl: 'https://x/a.png',
    uploadedOn,
  });

  it('사진이 없으면 내보내지 않는다', () => {
    expect(toPublicMenuBoard({})).toBeUndefined();
    expect(toPublicMenuBoard({ menuBoardImages: [] })).toBeUndefined();
  });

  it('읽기 전이면 사진만, 가격 차이는 사진이 등록 메뉴 업데이트보다 최신일 때만', () => {
    expect(toPublicMenuBoard({ menuBoardImages: [image('https://x/a.png', '2025-04-29')] })).toEqual({
      images: [{ url: 'https://x/a.png', uploadedOn: '2025-04-29' }],
      addedMenus: [],
      newerPrices: [],
    });
    const images = [image('https://x/a.png', '2025-04-29')];
    expect(toPublicMenuBoard({ menuBoardImages: images, menuBoardMenus: [different('2025-04-29')], menuUpdatedOn: '2026-07-16' })?.newerPrices).toEqual([]);
    expect(toPublicMenuBoard({ menuBoardImages: images, menuBoardMenus: [different('2025-04-29')], menuUpdatedOn: null })?.newerPrices).toEqual([]);
    expect(toPublicMenuBoard({ menuBoardImages: images, menuBoardMenus: [different('2026-08-01')], menuUpdatedOn: '2026-07-16' })?.newerPrices).toEqual([
      { name: '북경짜장면', price: '7000', uploadedOn: '2026-08-01' },
    ]);
  });

  it('가격은 숫자로 — 500원짜리는 500, 주문 화면의 ₩0 은 가격 없음, 숫자가 아니면 그대로', () => {
    const images = [image('https://x/a.png', null, [item('양념소스', '500'), item('치즈추가', '₩0'), item('도미', '시가')])];
    const board = toPublicMenuBoard({ menuBoardImages: images, menuBoardMenus: buildMenuBoardMenus([], images) });
    expect(board?.addedMenus.map((m) => m.price)).toEqual(['500', null, '시가']);
  });
});

describe('NaverMenuBoardReader', () => {
  const setup = (images: NaverMenuBoardImageType[] | undefined, read: ReturnType<typeof vi.fn>) => {
    const saveNaverMenuBoardReads = vi.fn(
      async (_placeId: string, reads: Map<string, unknown>, failures: ReadonlyMap<string, string>) => ({
        attached: reads.size,
        menuBoardMenus: [
          {
            name: 'x',
            price: null,
            description: null,
            origin: 'menu-board' as const,
            registeredName: null,
            registeredPrice: null,
            priceCheck: null,
            imageUrl: 'https://x/a.png',
            uploadedOn: null,
          },
        ],
        // 저장소처럼 실패 횟수를 한 번 더한 목록을 돌려준다.
        menuBoardImages: (images ?? []).map((i) =>
          failures.has(i.url) ? { ...i, failure: nextMenuBoardFailure(i.failure, failures.get(i.url)!, 'now') } : i,
        ),
      }),
    );
    const restaurants = {
      findNaverMenuBoardState: vi.fn(async () => (images === undefined ? null : { menus: [], menuBoardImages: images })),
      saveNaverMenuBoardReads,
    };
    const fetchImage = vi.fn(async (url: string) => Buffer.from(url));
    const reader = new NaverMenuBoardReader(restaurants as never, { read } as never, { fetchImage, maxReads: 2 });
    return { reader, saveNaverMenuBoardReads, fetchImage };
  };
  const ok = async () => ({ items: [item('메뉴', '1,000')], model: 'kimi-k3' });

  it('안 읽은 사진만 상한까지 읽어 저장한다', async () => {
    const read = vi.fn(ok);
    const { reader, saveNaverMenuBoardReads, fetchImage } = setup(
      [image('https://x/done.png', null, []), image('https://x/a.png', null), image('https://x/b.png', null), image('https://x/c.png', null)],
      read,
    );
    expect(await reader.pendingCount('p')).toBe(3);
    const summary = await reader.readPending('p');
    expect(fetchImage.mock.calls.map((c) => c[0])).toEqual(['https://x/a.png', 'https://x/b.png']);
    expect([...(saveNaverMenuBoardReads.mock.calls[0]![1] as Map<string, unknown>).keys()]).toEqual([
      'https://x/a.png',
      'https://x/b.png',
    ]);
    expect(summary).toMatchObject({ total: 4, alreadyRead: 1, read: 2, failed: [], added: 1, noProvider: false });
  });

  it('옛 프롬프트 버전(없으면 1)으로 읽은 사진은 다시 읽는다', async () => {
    const read = vi.fn(ok);
    const old = { url: 'https://x/old.png', uploadedOn: null, read: { items: [], model: 'kimi-k3', readAt: 'x' } };
    const { reader, saveNaverMenuBoardReads } = setup([old, image('https://x/now.png', null, [])], read);
    expect(await reader.pendingCount('p')).toBe(1);
    expect(await reader.readPending('p')).toMatchObject({ read: 1, alreadyRead: 1 });
    const saved = (saveNaverMenuBoardReads.mock.calls[0]![1] as Map<string, { promptVersion: number }>).get('https://x/old.png');
    expect(saved?.promptVersion).toBe(MENU_BOARD_PROMPT_VERSION);
  });

  it('모델·키가 없으면 바로 멈추고, 사진 하나가 실패해도 나머지는 읽는다', async () => {
    const noProvider = vi.fn(async () => {
      throw new MenuBoardError('no_provider', '설정 없음');
    });
    const a = setup([image('https://x/a.png', null), image('https://x/b.png', null)], noProvider);
    expect(await a.reader.readPending('p')).toMatchObject({ read: 0, noProvider: true, failed: [] });
    expect(noProvider).toHaveBeenCalledTimes(1);
    expect(a.saveNaverMenuBoardReads).not.toHaveBeenCalled();

    const flaky = vi.fn().mockRejectedValueOnce(new Error('사진 HTTP 404')).mockImplementation(ok);
    const b = setup([image('https://x/a.png', null), image('https://x/b.png', null)], flaky);
    expect(await b.reader.readPending('p')).toMatchObject({
      read: 1,
      failed: [{ url: 'https://x/a.png', error: '사진 HTTP 404' }],
      gaveUp: 0,
    });
    // 실패한 사진은 저장소에 실패로 넘긴다(읽은 사진과 따로).
    const [, reads, failures] = b.saveNaverMenuBoardReads.mock.calls[0]!;
    expect([...reads.keys()]).toEqual(['https://x/b.png']);
    expect([...failures]).toEqual([['https://x/a.png', '사진 HTTP 404']]);
  });

  it('지금 프롬프트로 정해 둔 횟수만큼 실패한 사진은 더 읽지 않고, 프롬프트가 오르거나 --retry-failed 면 다시 읽는다', async () => {
    const failure = (count: number, promptVersion = MENU_BOARD_PROMPT_VERSION) => ({
      count,
      lastError: 'parse',
      lastAt: 'x',
      promptVersion,
    });
    const broken = { ...image('https://x/broken.png', null), failure: failure(NAVER_MENU_BOARD_MAX_FAILURES) };
    const twice = { ...image('https://x/twice.png', null), failure: failure(NAVER_MENU_BOARD_MAX_FAILURES - 1) };
    const oldPrompt = {
      ...image('https://x/old.png', null),
      failure: failure(NAVER_MENU_BOARD_MAX_FAILURES, MENU_BOARD_PROMPT_VERSION - 1),
    };
    expect(needsMenuBoardRead(broken)).toBe(false);
    expect(needsMenuBoardRead(broken, { retryFailed: true })).toBe(true);
    expect(needsMenuBoardRead(twice)).toBe(true);
    expect(needsMenuBoardRead(oldPrompt)).toBe(true);

    const fails = vi.fn(async () => {
      throw new MenuBoardError('parse_failed', '응답에서 메뉴 목록(JSON)을 찾지 못했습니다');
    });
    const { reader, fetchImage } = setup([broken, twice, oldPrompt], fails);
    expect(await reader.pendingCount('p')).toBe(2);
    // 포기한 사진은 받지도 않는다. 이번 실패로 횟수가 찬 사진(twice)은 다음부터 건너뛴다고 센다.
    expect(await reader.readPending('p')).toMatchObject({ read: 0, gaveUp: 2, alreadyRead: 0 });
    expect(fetchImage.mock.calls.map((c) => c[0])).toEqual(['https://x/twice.png', 'https://x/old.png']);

    fetchImage.mockClear();
    await reader.readPending('p', { retryFailed: true });
    expect(fetchImage.mock.calls.map((c) => c[0])).toEqual(['https://x/broken.png', 'https://x/twice.png']); // 상한 2
  });

  it('실패 기록 — 같은 프롬프트면 한 번 더하고, 옛 프롬프트 기록은 1 부터 다시 센다', () => {
    const at = '2026-11-07T00:00:00.000Z';
    expect(nextMenuBoardFailure(undefined, 'a', at)).toEqual({
      count: 1,
      lastError: 'a',
      lastAt: at,
      promptVersion: MENU_BOARD_PROMPT_VERSION,
    });
    const once = nextMenuBoardFailure(undefined, 'a', at);
    expect(nextMenuBoardFailure(once, 'b', at)).toMatchObject({ count: 2, lastError: 'b' });
    expect(nextMenuBoardFailure({ ...once, count: 5, promptVersion: MENU_BOARD_PROMPT_VERSION - 1 }, 'c', at)).toMatchObject({
      count: 1,
      promptVersion: MENU_BOARD_PROMPT_VERSION,
    });
  });

  it('사진 목록을 모르는 가게는 null', async () => {
    const { reader } = setup(undefined, vi.fn(ok));
    expect(await reader.readPending('p')).toBeNull();
    expect(await reader.pendingCount('p')).toBe(0);
  });
});

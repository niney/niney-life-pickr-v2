// 홈 '재미·운세' 카드 줄의 카드(2026-12-27) — 그리는 곳은 HomeFunCards, 전체 메뉴 격자(HomeMenuGrid)는 이 주소들을 빼고 그린다
// (사이트 메뉴의 '재미·운세' 묶음을 카드 줄이 맡는다 — 같은 링크를 두 번 두지 않는다). 색은 예전 홈의 큰 안내 카드 것 그대로.
// 이름 '사주(C)'·'사주(G)'는 비교용이라 그대로 두고, 둘이 어떻게 다른지를 한 줄씩(C: 묻는 사주 / G: 나를 알아가는 사주).

export interface FunCard {
  to: string;
  title: string;
  /** 제목 앞 표지(이모지·한자) — 읽지 않는다. */
  mark: string;
  /** 무엇이 다른지 한마디. */
  tagline: string;
  /** 할 수 있는 것. */
  detail: string;
  /** 카드 배경·테두리·글자색. */
  surface: string;
  titleTone: string;
  textTone: string;
  accentTone: string;
}

export const FUN_CARDS: readonly FunCard[] = [
  {
    to: '/tarot',
    title: '타로',
    mark: '🔮',
    tagline: '카드로 골라 보기',
    detail: '오늘의 카드, 세 장 리딩, 선택·메뉴 타로',
    surface:
      'border-[#d9b65b]/30 bg-[radial-gradient(ellipse_at_15%_20%,#22306a,#05071a_70%)] text-[#ece6d6] hover:border-[#d9b65b]/70',
    titleTone: 'text-[#f3e9c6]',
    textTone: 'text-[#ece6d6]/75',
    accentTone: 'text-[#d9b65b]',
  },
  {
    to: '/saju-c',
    title: '사주(C)',
    mark: '🧧',
    tagline: '묻는 사주',
    detail: "인연·재물·직업 테마, '만약에' 묻기, 궁합·택일",
    surface:
      'border-[#b8322a]/30 bg-[radial-gradient(ellipse_at_85%_20%,#2a1a1c,#0b0b0f_70%)] text-[#e9e2d2] hover:border-[#d9b65b]/70',
    titleTone: 'text-[#f3e9c6]',
    textTone: 'text-[#e9e2d2]/75',
    accentTone: 'text-[#d9b65b]',
  },
  {
    to: '/saju-g',
    title: '사주(G)',
    mark: '命',
    tagline: '나를 알아가는 사주',
    detail: '오행 지도, 올해·오늘의 흐름',
    surface: 'border-[#819b88]/40 bg-[#102c30] text-[#eee8da] hover:border-[#b7cdb2]',
    titleTone: 'text-[#eee8da]',
    textTone: 'text-[#b5c9c2]',
    accentTone: 'text-[#d1b680]',
  },
];

/** 카드 줄이 맡는 주소 — 전체 메뉴 격자가 빼고 그린다. */
export const HOME_FUN_PATHS: ReadonlySet<string> = new Set(FUN_CARDS.map((card) => card.to));

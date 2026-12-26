import { preconnect, preinit } from 'react-dom';

// 세리프 제목 글꼴(Noto Serif KR, Google Fonts) — Tailwind 의 font-serif-kr 와 사주(G) CSS 가 쓴다. 쓰는 화면(홈의 안내
// 카드 제목·타로·사주)만 이 함수를 부른다. 예전에는 index.html 이 모든 페이지에서 렌더 차단으로 받았다(CSS 23kB + 외부 연결
// 둘) — 맛집·지도·식단·공유 링크는 한 글자도 쓰지 않는데도.
// Google Fonts CSS 는 unicode-range 로 쪼개져 화면에 쓰인 글자의 조각만 받는다. 굵기는 범위(600..700)로 요청한다 —
// `600;700` 처럼 나열하면 굵기마다 조각 124개씩 @font-face 가 따로 나와 CSS 가 두 배(190kB → 95kB, 전송 46kB → 24kB)인데,
// 받는 가변 글꼴 파일은 같다. display=swap 이라 글꼴을 기다리느라 글자가 늦게 뜨지는 않는다(받는 동안 대체 글꼴).
export const SERIF_FONT_CSS = 'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@600..700&display=swap';
const SERIF_FONT_FILES_ORIGIN = 'https://fonts.gstatic.com';

/**
 * 세리프 글꼴 CSS 를 붙인다. 컴포넌트 렌더 중에 불러도 된다 — React 의 preinit 이 같은 주소는 head 에 한 번만 붙이고,
 * 렌더를 멈추지도 않는다. 글꼴 파일이 오는 곳은 CSS 를 받는 동안 미리 연결해 둔다.
 */
export const loadSerifFont = (): void => {
  preconnect(SERIF_FONT_FILES_ORIGIN, { crossOrigin: 'anonymous' });
  preinit(SERIF_FONT_CSS, { as: 'style', precedence: 'default' });
};

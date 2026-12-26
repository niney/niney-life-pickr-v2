import type { MealStoryScaleIconType } from '@repo/api-contract';

// 저울 본체와 그림 표지가 같은 도안을 쓴다. 아래 아이콘들도 저울 SVG의 defs를 가리킨다.
export const ScaleFoodArt = ({ icon, grams }: { icon: MealStoryScaleIconType; grams: number }) => {
  if (!grams) return null;
  if (icon === 'egg')
    return (
      <>
        <use href="#pb-half" transform="translate(-22 -29) rotate(-39) scale(1.12 1.06)" />
        <use href="#pb-half" transform="translate(24 -23) rotate(10) scale(1.04 .94)" />
      </>
    );
  if (icon === 'milk') {
    const y = -Math.min(62, (62 * grams) / 375);
    const w = 26 - y * 0.095;
    return (
      <>
        <use href="#pb-glass" />
        <path d={`M${-w} ${y}H${w}L26 -2Q0 7 -26 -2Z`} fill="#fffcdf" />
        <ellipse cy={y} rx={w} ry="5" fill="#fffffa" stroke="#d6cbb0" />
        <path d="M-24 -58L-20 -10" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      </>
    );
  }
  if (icon === 'salmon' || icon === 'beef' || icon === 'tofu') {
    const size = Math.min(1.06, Math.cbrt(grams / (icon === 'tofu' ? 75 : 40)));
    return (
      <g transform={`scale(${size})`}>
        {grams > 60 && <use href={'#pb-' + icon} transform="translate(9 -22) scale(.91)" />}
        <use href={'#pb-' + icon} transform={icon === 'tofu' ? 'translate(15 -4)' : undefined} />
        {icon === 'tofu' && <use href="#pb-tofu" transform="translate(-25 -2) scale(.79)" />}
      </g>
    );
  }
  if (icon === 'chicken') {
    const slices = [
      [-25, -18, -12],
      [10, -12, -14],
      [28, -25, 13],
      [-10, -34, -18],
      [14, -42, 12],
      [-26, -39, -23],
      [34, -39, 4],
      [0, -51, -11],
      [-35, -47, -12],
      [24, -55, 13],
      [-18, -56, -4],
      [1, -62, 2],
      [12, -66, 0],
    ] as const;
    const count = Math.min(slices.length, Math.max(1, Math.ceil(grams / 8)));
    const size = Math.min(1.06, Math.pow(grams / (count * 8), 0.32));
    return (
      <>
        {slices
          .slice(0, count)
          .reverse()
          .map(([x, y, a], i) => (
            <use
              key={i}
              href="#pb-slice"
              transform={`translate(${x + (count === 1 ? 25 : count === 2 ? 8 : 0)} ${y * size}) rotate(${a}) scale(${size})`}
            />
          ))}
      </>
    );
  }
  const nuts = icon === 'peanut';
  const n = Math.max(1, Math.round(grams / (nuts ? 1.28 : 2.05)));
  const rows = Math.ceil((Math.sqrt(1 + 8 * n) - 1) / 2);
  const gap = Math.min(28, (104 + Math.min(grams, 100) * 0.26) / rows);
  const size = Math.min(1, 1.19 * Math.pow(4 / rows, 0.68)) * (nuts ? 0.93 : 1);
  const pile = [];
  for (let row = 0, j = 0; row < rows && j < n; row++) {
    const count = Math.min(rows - row, n - j);
    for (let i = 0; i < count; i++, j++) {
      const x = (i - (count - 1) / 2) * gap + 3.1 * Math.sin(16 * j);
      const y = -1 - 8 * size - row * Math.min(13, (39 + grams * 0.29) / rows) + 3.5 * Math.cos(j * 14.1);
      const turn = Math.round(Math.sin(13.1 * j + 15) * (nuts ? 68 : 146));
      pile.push(
        <use
          key={j}
          href={nuts ? (j % 5 === 2 ? '#pb-rednut' : '#pb-kernel') : '#pb-pea'}
          transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}
        />,
      );
    }
  }
  return <>{pile}</>;
};

type Plate = { food: { icon: MealStoryScaleIconType }; grams: number };

export const ScaleArt = ({ left, right, angle, balanced }: { left: Plate; right: Plate; angle: number; balanced: boolean }) => {
  const dx = 150 * Math.cos((angle * Math.PI) / 180);
  const dy = 150 * Math.sin((angle * Math.PI) / 180);
  return (
    <svg className="pb-illustration" width="100%" viewBox="0 0 540 218" aria-hidden="true">
      <defs>
        <linearGradient id="pb-green" x2="0" y2="1">
          <stop stopColor="#197157" />
          <stop offset="1" stopColor="#113f36" />
        </linearGradient>
        <linearGradient id="pb-copper">
          <stop stopColor="#b88746" />
          <stop offset=".14" stopColor="#f8ce83" />
          <stop offset=".29" stopColor="#fff0b3" />
          <stop offset=".57" stopColor="#f1b961" />
          <stop offset=".89" stopColor="#d58739" />
          <stop offset="1" stopColor="#a95626" />
        </linearGradient>
        <linearGradient id="pb-yolk" x1=".19" x2=".55" y1="0" y2="1">
          <stop stopColor="#ffcd28" />
          <stop offset=".67" stopColor="#ffab0f" />
          <stop offset="1" stopColor="#fb8d0d" />
        </linearGradient>
        <linearGradient id="pb-shell" x1="0" x2=".2" y1="0" y2="1">
          <stop stopColor="#fffcdf" />
          <stop offset=".6" stopColor="#e5d9bb" />
          <stop offset="1" stopColor="#cbb48d" />
        </linearGradient>
        <linearGradient id="pb-cut" x1=".3" y1="0" x2=".46" y2="1">
          <stop stopColor="#fff1d8" />
          <stop offset="1" stopColor="#f6cc9d" />
        </linearGradient>
        <linearGradient id="pb-nut" x1=".25" x2=".45" y1="0" y2="1">
          <stop stopColor="#ffda8b" />
          <stop offset=".5" stopColor="#eea647" />
          <stop offset="1" stopColor="#bd632a" />
        </linearGradient>
        <g id="pb-half">
          <path
            d="M-37 6C-36 -17 -14 -34 14 -30C33 -27 43 -10 39 8C35 26 12 35 -9 30C-25 26 -38 21 -37 6Z"
            fill="url(#pb-shell)"
            stroke="#aa8a5c"
            strokeWidth="1.8"
          />
          <path
            d="M-37 4C-38 -10 -21 -29 4 -34C24 -38 39 -23 38 -7C38 10 20 22 -2 23C-22 23 -36 17 -37 4Z"
            fill="#fffdf2"
            stroke="#cbb68f"
            strokeWidth="1.5"
          />
          <ellipse cx="6" cy="-6" rx="22" ry="19" fill="url(#pb-yolk)" stroke="#eda321" strokeWidth="1.5" />
          <path d="M-10 -11Q-3 -21 8 -20" stroke="#ffea86" strokeWidth="3.4" fill="none" strokeLinecap="round" />
          <g fill="#e2790f">
            <circle cx="5" cy="7" r="1.7" />
            <circle cx="11" cy="3" r="1.1" />
            <circle cx="17" cy="5" r="1.5" />
            <circle cx="-4" cy="1" r="1.1" />
          </g>
        </g>
        <g id="pb-slice" strokeLinejoin="round" strokeLinecap="round">
          <path
            d="M-35 -6L-29 -15Q-8 -29 19 -17C32 -11 41 1 39 8L34 17Q16 25 -11 18L-33 10Z"
            fill="#d39a68"
            stroke="#9f613d"
            strokeWidth="1.7"
          />
          <path
            d="M-35 -8Q-24 -24 -8 -23C9 -25 29 -12 34 0Q39 11 24 13C7 15 -4 12 -21 9Q-40 6 -35 -8Z"
            fill="url(#pb-cut)"
            stroke="#b7774e"
            strokeWidth="1.5"
          />
          <path
            d="M-27 -7Q-18 -17 -10 -18M-20 -1Q-11 -13 -1 -15M-8 5Q0 -7 9 -10M3 7Q12 -3 17 -5M14 8L23 1"
            fill="none"
            stroke="#e4b38b"
            strokeWidth="1.8"
          />
          <path d="M-25 -4Q-14 -17 -6 -18M-3 3L7 -6M9 4L17 -2" fill="none" stroke="#fff5e6" strokeWidth="2" />
          <path d="M-22 2l2 -1M11 -11l1 1M24 4l1 -1" fill="none" stroke="#a86b40" strokeWidth="2" />
        </g>
        <g id="pb-kernel">
          <path
            d="M-15 -1Q-14 -11 -4 -10C7 -11 16 -6 14 1Q13 10 3 10Q-14 10 -15 -1Z"
            fill="url(#pb-nut)"
            stroke="#a1511e"
            strokeWidth="1.6"
          />
          <path d="M-11 -4Q-4 -10 7 -5" fill="none" stroke="#ffe7a5" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M-14 0Q-2 6 11 1" fill="none" stroke="#b96826" strokeWidth="1.6" />
        </g>
        <g id="pb-rednut">
          <path
            d="M-15 -2C-14 -12 7 -13 13 -4Q18 5 8 9C-3 12 -17 8 -15 -2Z"
            fill="#b8542b"
            stroke="#78391a"
            strokeWidth="1.6"
          />
          <path d="M-11 -4Q-4 -10 5 -6M-12 2Q-4 4 4 1" fill="none" stroke="#ec9356" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 -4Q9 -2 11 3L7 7Q17 5 12 -4Z" fill="#ffcd79" />
        </g>
        <g id="pb-pea">
          <path
            d="M-11 -3Q-8 -12 0 -10Q7 -10 9 -13Q8 -8 11 -5C17 8 3 14 -6 10Q-15 6 -11 -3Z"
            fill="#f6c266"
            stroke="#b97936"
            strokeWidth="1.5"
          />
          <path d="M-11 4Q1 10 6 -2Q8 -5 10 -5Q14 2 9 7Q0 15 -11 4Z" fill="#d79237" />
          <path d="M-7 -2Q-6 -7 -1 -6" stroke="#ffe7aa" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M6 -8Q1 -3 4 2" stroke="#b97d34" strokeWidth="1.4" fill="none" />
        </g>
        <path id="pb-twinkle" d="M0 -12 Q1 -2 9 0 Q1 2 0 12 Q-1 2 -9 0 Q-1 -2 0 -12Z" />
        <g id="pb-panback">
          <rect x="-10" y="12" width="20" height="33" fill="url(#pb-copper)" stroke="#9f5125" strokeWidth="2" />
          <path d="M-17 21H17L13 29H-13Z" fill="#113f36" />
          <path d="M-83 0Q-63 29 0 27Q63 29 83 0Z" fill="url(#pb-copper)" stroke="#9f5125" strokeWidth="2.7" />
          <ellipse rx="84" ry="15" fill="#ffd887" stroke="#9f5125" strokeWidth="2.5" />
          <ellipse rx="78" ry="11" fill="#ca833f" />
          <ellipse rx="62" ry="8" cy="1" fill="#905228" opacity=".55" />
        </g>
        <g id="pb-rim">
          <path d="M-84 0C-84 20 84 20 84 0" stroke="#9f5125" strokeWidth="8" fill="none" strokeLinecap="round" />
          <path d="M-84 0C-84 20 84 20 84 0" stroke="#ffc869" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M-77 5Q-61 12 -31 13" fill="none" stroke="#fff3bf" strokeWidth="3.5" strokeLinecap="round" />
        </g>
        <g id="pb-bolt">
          <circle r="13" fill="#113f36" stroke="#082f29" strokeWidth="2" />
          <circle r="8.5" fill="url(#pb-copper)" stroke="#9f5125" strokeWidth="1.7" />
          <path d="M-3 3L3 -3" stroke="#a7622c" strokeWidth="2" strokeLinecap="round" />
        </g>
        <g id="pb-tofu">
          <path d="M-45 -25L-12 -41L44 -28V-2L11 11L-45 0Z" fill="#f1dba6" stroke="#a88150" strokeWidth="2" />
          <path d="M-45 -25L-12 -41L44 -28L11 -12Z" fill="#fffbe3" stroke="#c5a272" strokeWidth="1.7" />
          <path d="M11 -12L44 -28V-2L11 11Z" fill="#d4b57c" />
          <path d="M-42 -21L6 -11M-7 -37L32 -28" stroke="#fff6d7" strokeWidth="2" />
          <path
            d="M-38 -10l2 -2M-21 -12l2 -1M-16 -3h2M-4 -7l2 -2M30 -12l2 -3"
            stroke="#c9a776"
            strokeLinecap="round"
            strokeWidth="2"
          />
        </g>
        <g id="pb-salmon">
          <path
            d="M-62 -20Q-54 -38 -17 -39L44 -28Q65 -22 60 -11L55 0Q37 12 14 7L-54 -4Z"
            fill="#9c5537"
            stroke="#76381f"
            strokeWidth="2"
          />
          <path
            d="M-62 -20Q-49 -40 -27 -47L46 -34Q71 -27 55 -16Q36 -4 18 -5L-55 -13Z"
            fill="#ff965e"
            stroke="#a44121"
            strokeWidth="2"
          />
          <path
            d="M-49 -16L-23 -26L-27 -43M-33 -13L-7 -24L-11 -40M-16 -11L9 -21L6 -38M1 -9L24 -19L23 -35M20 -8L39 -17L39 -32"
            fill="none"
            stroke="#ffd696"
            strokeWidth="4"
          />
          <path d="M-51 -8L17 3Q41 6 53 -6" fill="none" stroke="#e88a44" strokeWidth="4" />
        </g>
        <g id="pb-beef">
          <path
            d="M-62 -21Q-63 -38 -35 -42Q10 -51 43 -37Q72 -31 63 -11Q42 11 21 7L-40 5Q-65 3 -62 -21Z"
            fill="#773421"
            stroke="#582719"
            strokeWidth="2"
          />
          <path
            d="M-61 -24Q-60 -40 -27 -47Q10 -55 48 -40Q69 -31 61 -18Q35 2 -15 -5Q-62 -7 -61 -24Z"
            fill="#bb6040"
            stroke="#793420"
            strokeWidth="2"
          />
          <path
            d="M-49 -29L-28 -12M-32 -40L8 -10M-7 -43L31 -14M20 -42L46 -20"
            stroke="#743622"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M-47 -32Q-3 -59 51 -32M-53 -11Q7 8 48 -7"
            fill="none"
            stroke="#efa66f"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </g>
        <g id="pb-glass">
          <path d="M-34 -67H34L28 0Q0 11 -28 0Z" stroke="#5e9398" strokeWidth="2" fill="#aed9dc" fillOpacity=".6" />
          <ellipse cy="-67" rx="34" ry="7" fill="#cce7e7" stroke="#7da6ab" strokeWidth="2" />
          <path d="M-25 -60L-20 -7" stroke="white" strokeWidth="4" opacity=".8" strokeLinecap="round" />
        </g>
      </defs>
      <g className="pb-canvas">
        <ellipse cx="270" cy="201" rx="203" ry="13" fill="#735229" opacity=".13" />
        <g fill="#f29c29">
          <use href="#pb-twinkle" transform="translate(40 72) scale(.86)" />
          <use href="#pb-twinkle" transform="translate(493 67) scale(.64)" />
          <use href="#pb-twinkle" transform="translate(188 31) scale(.55)" />
          <use href="#pb-twinkle" transform="translate(356 42) scale(.85)" />
        </g>
        {[left, right].map(({ food, grams }, i) => (
          <g key={i} transform={`translate(${270 + (i ? dx : -dx)} ${104 + (i ? dy : -dy)})`}>
            <use href="#pb-panback" />
            <g key={food.icon} className="pb-drop">
              <ScaleFoodArt icon={food.icon} grams={grams} />
            </g>
            <use href="#pb-rim" />
          </g>
        ))}
        <g transform="translate(270 144)" strokeLinejoin="round">
          <g transform={`rotate(${angle})`}>
            <path
              d="M-150 -8Q-45 -7 0 -16Q45 -7 150 -8V8Q42 9 0 17Q-42 9 -150 8Z"
              fill="url(#pb-green)"
              stroke="#113f36"
              strokeWidth="2"
            />
            <path d="M-134 -4L-50 -7M134 -4L50 -7" stroke="#6eb494" strokeWidth="2" strokeLinecap="round" />
            <use href="#pb-bolt" x="-150" />
            <use href="#pb-bolt" x="150" />
          </g>
          <rect x="-124" y="52" width="43" height="8" rx="4" fill="#113f36" />
          <rect x="81" y="52" width="43" height="8" rx="4" fill="#113f36" />
          <path
            d="M-124 49Q-120 29 -91 29H-58Q-44 29 -42 12L-36 -18H36L42 12Q44 29 58 29H91Q120 29 124 49Z"
            fill="url(#pb-green)"
            stroke="#113f36"
            strokeWidth="3"
          />
          <path
            d="M-110 37Q-102 32 -87 32H-59M110 37Q102 32 87 32H59"
            stroke="#6bad89"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
          <rect x="-129" y="43" width="258" height="11" rx="5" fill="#197157" stroke="#113f36" strokeWidth="3" />
          <path d="M-113 47H110" stroke="#acd6a3" strokeWidth="2" opacity=".7" strokeLinecap="round" />
          <path
            d="M-27 21L-71 -56Q-74 -61 -69 -66Q0 -127 69 -66Q74 -61 71 -56L27 21Q21 32 0 32Q-21 32 -27 21Z"
            fill="url(#pb-green)"
            stroke="#113f36"
            strokeWidth="3"
          />
          <path d="M-64 -62Q0 -117 64 -62" fill="none" stroke="#68b594" strokeWidth="3" strokeLinecap="round" />
          <path d="M-12 10L-59 -56Q0 -107 59 -56L12 10Q0 23 -12 10Z" fill="#fffdf2" stroke="#ba8c42" strokeWidth="3.5" />
          <path d="M-50 -54Q0 -96 50 -54" stroke="#b49669" fill="none" strokeWidth="1.7" />
          <path d="M-8 -73Q0 -75 8 -73L6 -52Q0 -54 -6 -52Z" fill="#8ccda1" />
          <g stroke="#113f36" strokeLinecap="round">
            {Array.from({ length: 17 }, (_, i) => (
              <path
                key={i}
                d={i % 4 ? 'M0 -70V-65' : 'M0 -70V-59'}
                strokeWidth={i % 4 ? 1.7 : 2.6}
                transform={`rotate(${(i - 8) * 5})`}
              />
            ))}
          </g>
          <g transform={`rotate(${angle * 3.65})`}>
            <path d="M-5 0L-1 -66Q0 -72 1 -66L5 0Z" fill="#e74b25" stroke="#993714" strokeWidth="1.3" />
          </g>
          <circle r="19" fill="#113f36" />
          <circle r="14.5" fill="url(#pb-copper)" stroke="#845128" strokeWidth="2" />
          <circle r="7.5" fill="#a8662f" />
          <circle r="5.8" cy="-1" fill="#ffdf8b" />
          <path d="M-9 22Q0 26 9 22" fill="none" stroke="#5da682" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        <g className="pb-stars" fill="#f29c29" opacity={balanced ? 1 : 0}>
          <use href="#pb-twinkle" transform="translate(269 25) scale(1.4)" />
          <use href="#pb-twinkle" transform="translate(242 34) scale(.72)" />
          <use href="#pb-twinkle" transform="translate(296 34) scale(.72)" />
        </g>
      </g>
    </svg>
  );
};

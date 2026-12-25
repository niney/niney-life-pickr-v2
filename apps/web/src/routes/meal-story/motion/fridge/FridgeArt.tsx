import type { ReactNode } from 'react';
import type { MealStoryFridgeItemType } from '@repo/api-contract';

// 냉장고에 놓이는 재료 그림(2026-12-25) — 선 없는 평평한 면에 밝은 빛 한 줄. 코드로 그린다(이미지 생성 안 씀). 64×64 칸 안.
// 새 그림은 계약 MealStoryFridgeItem 과 함께 늘린다. 그림이 없으면 이름의 첫 글자를 담은 흰 통.

const bottle = (body: string, cap: string, label = '#f4ead4', line = body): ReactNode => (
  <>
    <rect x="27" y="7" width="10" height="8" rx="2" fill={cap} />
    <path d="M26 15h12v6c6 3 8 7 8 12v19a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V33c0-5 2-9 8-12z" fill={body} />
    <path d="M22 30c0-3 2-6 5-7" stroke="#fff" strokeOpacity=".35" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <rect x="21" y="35" width="22" height="12" rx="2" fill={label} />
    <path d="M25 41h14" stroke={line} strokeWidth="2.2" strokeLinecap="round" />
  </>
);

const ART: Record<MealStoryFridgeItemType, ReactNode> = {
  somen: (
    <>
      <rect x="14" y="9" width="36" height="47" rx="6" fill="#f3e5c3" />
      <g stroke="#d8c290" strokeWidth="1.6">
        {[19, 23, 27, 31, 35, 39, 43].map((x) => (
          <path key={x} d={`M${x} 12v41`} />
        ))}
      </g>
      <rect x="11" y="27" width="42" height="11" rx="3" fill="#c94a3d" />
      <rect x="11" y="27" width="42" height="3.5" rx="1.5" fill="#e3695b" />
    </>
  ),
  konjac: (
    <>
      <path d="M14 15h36l-2 39a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4z" fill="#e6eff4" stroke="#b6c9d4" strokeWidth="2" />
      <rect x="12" y="10" width="40" height="7" rx="2" fill="#93aab7" />
      <g stroke="#7c8b94" strokeWidth="2.6" fill="none" strokeLinecap="round">
        <path d="M21 29c5-5 17 5 22 0" />
        <path d="M21 37c5-5 17 5 22 0" />
        <path d="M21 45c5-5 17 5 22 0" />
      </g>
      <path d="M19 22v28" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity=".85" />
    </>
  ),
  cabbage: (
    <>
      <ellipse cx="32" cy="50" rx="22" ry="5" fill="#cfd8c4" opacity=".7" />
      <path d="M12 36c0-12 9-22 20-22s20 10 20 22c0 8-9 14-20 14s-20-6-20-14z" fill="#d4eaa9" />
      <g stroke="#a3c776" strokeWidth="2" fill="none" strokeLinecap="round">
        <path d="M18 34c6 3 22 3 28 0" />
        <path d="M20 41c6 3 18 3 24 0" />
        <path d="M24 26c4 3 12 3 16 0" />
        <path d="M32 16c-4 10-4 22 0 32" />
      </g>
    </>
  ),
  squash: (
    <>
      <ellipse cx="32" cy="37" rx="21" ry="16" fill="#f3c444" />
      <g stroke="#d9a12a" strokeWidth="2" fill="none">
        <path d="M22 26c4 6 4 16 0 22" />
        <path d="M32 21v32" />
        <path d="M42 26c-4 6-4 16 0 22" />
      </g>
      <rect x="29" y="13" width="6" height="9" rx="2" fill="#7a9a3c" />
    </>
  ),
  egg: (
    <>
      <ellipse cx="32" cy="50" rx="19" ry="6.5" fill="#e6d1a8" />
      <path d="M32 11c10 0 16 14 16 25s-7 16-16 16-16-5-16-16 6-25 16-25z" fill="#fffdf5" stroke="#e8dcc4" strokeWidth="2" />
      <ellipse cx="26" cy="25" rx="3" ry="5.5" fill="#fff" />
    </>
  ),
  tofu: (
    <>
      <rect x="9" y="18" width="46" height="34" rx="7" fill="#dbe9f1" stroke="#b5c8d4" strokeWidth="2" />
      <rect x="15" y="24" width="34" height="22" rx="3" fill="#fffaef" stroke="#eee2c8" strokeWidth="1.5" />
      <path d="M32 24v22M15 35h34" stroke="#eee2c8" strokeWidth="1.5" />
      <path d="M13 22h10" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  chicken: (
    <>
      <rect x="9" y="21" width="46" height="30" rx="7" fill="#fff" stroke="#d7dcdf" strokeWidth="2" />
      <path d="M17 40c0-10 11-14 21-12s10 13 4 16-25 5-25-4z" fill="#f2c3ab" />
      <path d="M23 36c6-3 13-3 17 0" stroke="#e1a084" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  ),
  tuna: (
    <>
      <path d="M12 21v21c0 3.6 9 6.5 20 6.5s20-2.9 20-6.5V21" fill="#c3c9d0" />
      <path d="M12 27c0 3.6 9 6.5 20 6.5s20-2.9 20-6.5v11c0 3.6-9 6.5-20 6.5s-20-2.9-20-6.5z" fill="#2f6db5" />
      <path d="M23 35c4-4 10-4 14 0-4 4-10 4-14 0zm14 0l4-3v6z" fill="#fff" />
      <ellipse cx="32" cy="21" rx="20" ry="6.5" fill="#dde1e6" />
      <ellipse cx="32" cy="21" rx="14" ry="3.6" fill="#bcc3cb" />
    </>
  ),
  cucumber: (
    <>
      <path d="M12 45c6-16 22-29 37-31 4-.5 5 3.5 3 7-8 14-22 26-35 28-4.5.8-6.5-1.8-5-4z" fill="#4c9646" />
      <path d="M18 42c8-10 18-18 28-22" stroke="#7cc06f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <g fill="#9fd391">
        {[
          [22, 40],
          [29, 34],
          [36, 29],
          [43, 24],
          [27, 44],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />
        ))}
      </g>
    </>
  ),
  carrot: (
    <>
      <path d="M19 26l24 4-19 24c-3 3.4-7 1.4-6-2.6z" fill="#f08a2c" />
      <g stroke="#d26f17" strokeWidth="2" strokeLinecap="round">
        <path d="M22 33l8 1.4" />
        <path d="M21 40l6 1" />
        <path d="M20 47l4 .6" />
      </g>
      <path d="M40 27c1-7 5-11 10-11-1 5-5 9-10 11zm-4-1c-2-6 0-11 4-14 2 5 0 10-4 14zm7 3c5-3 10-3 13 0-4 3-9 3-13 0z" fill="#58a043" />
    </>
  ),
  perilla: (
    <>
      <path d="M32 9c12 6 18 18 16 30-2 10-10 15-16 15s-14-5-16-15C14 27 20 15 32 9z" fill="#3a8848" />
      <path d="M32 13v41" stroke="#6eb579" strokeWidth="2" strokeLinecap="round" />
      <path d="M32 25l-8-5M32 25l8-5M32 35l-10-5M32 35l10-5M32 45l-8-4M32 45l8-4" stroke="#6eb579" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </>
  ),
  lettuce: (
    <>
      <path d="M15 47c-4-13 3-27 17-33 14 6 21 20 17 33-7 6-27 6-34 0z" fill="#93c75d" />
      <path d="M17 31c3-4 6-1 9-5s6-2 8-6 7 0 9 4 4 6 5 8" stroke="#b5465b" strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <path d="M32 22v26" stroke="#6ea73f" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  gochujang: (
    <>
      <path d="M14 26h36l-3 24c-.4 3-3 5-6 5H23c-3 0-5.6-2-6-5z" fill="#d23b2e" />
      <rect x="12" y="18" width="40" height="10" rx="3" fill="#a52a20" />
      <rect x="20" y="33" width="24" height="12" rx="2" fill="#fbe8cf" />
      <path d="M24 39h16" stroke="#d23b2e" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  soy: bottle('#3b2519', '#c9302c', '#f2e6cf', '#3b2519'),
  vinegar: bottle('#efe7c4', '#4f7d3a', '#ffffff', '#9bb27d'),
  sesameoil: bottle('#c4862a', '#2b2b2b', '#f7ecd3', '#8a5b16'),
  perillaoil: bottle('#7f7227', '#2b2b2b', '#f1ecd2', '#5a4f14'),
  sesame: (
    <>
      <rect x="19" y="12" width="26" height="8" rx="2" fill="#6b4b2a" />
      <rect x="16" y="19" width="32" height="35" rx="7" fill="#f6efe0" stroke="#e0d3b8" strokeWidth="2" />
      <g fill="#e3cf9b">
        {[
          [23, 40],
          [28, 44],
          [33, 39],
          [38, 45],
          [42, 41],
          [25, 47],
          [31, 48],
          [37, 49],
          [41, 47],
          [29, 36],
          [36, 35],
        ].map(([x, y]) => (
          <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.7" ry="1.1" />
        ))}
      </g>
    </>
  ),
};

/** 재료 그림 한 칸 — 그림이 없으면 이름의 첫 글자를 담은 흰 통. */
export const FridgeArt = ({ item, label, size = 62 }: { item: MealStoryFridgeItemType | null; label: string; size?: number }) => (
  <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="msf-art">
    {item ? (
      ART[item]
    ) : (
      <>
        <rect x="12" y="14" width="40" height="40" rx="9" fill="#fff" stroke="#d7dfe0" strokeWidth="2" />
        <text x="32" y="41" textAnchor="middle" fontSize="20" fontWeight="800" fill="#5b6f74">
          {label.slice(0, 1)}
        </text>
      </>
    )}
  </svg>
);

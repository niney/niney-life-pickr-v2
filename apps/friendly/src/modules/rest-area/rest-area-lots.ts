// 휴게소 주차면·하루 차량 — 도로공사 연간 파일 두 개를 이름으로 묶은 것(data/rest-area-lots.json, 커밋하는 정적 자료).
//   · 주차장 현황(data.go.kr 15043716) — 대형·소형·장애인. 215행 모두 합이 합계와 맞는다.
//   · 이용객 및 교통량 현황(15118977) — 하루 차량. 2년마다 10월 넷째 주 목요일 07시부터 24시간 조사한 값이라 평일 하루의 모습이고
//     실시간 혼잡이 아니다. 같은 파일의 이용객 수는 2017년 값이라 쓰지 않는다.
// 새 파일이 나오면(연 1회) pnpm --filter friendly build:rest-area-lots.

import lotsJson from './data/rest-area-lots.json' with { type: 'json' };

export interface RestAreaLotsRow {
  total: number;
  large: number;
  small: number;
  disabled: number;
  daily: number | null;
}
export interface RestAreaLots {
  parkingBase: string;
  // 하루 차량을 조사한 때 'YYYY-MM'.
  surveyed: string;
  // 주차 한 면당 하루 차량 — 이 값 이상이면 붐비는 편(위 25%), 이 값 이하면 여유로운 편(아래 25%).
  busyFrom: number;
  quietTo: number;
  // "기흥(부산)" → 값.
  rows: Record<string, RestAreaLotsRow>;
}

export const REST_AREA_LOTS: RestAreaLots = lotsJson;

// 두 파일의 이름이 지금 이름과 다른 곳.
const NAME_FIX: Readonly<Record<string, string>> = {
  '남한강(통합)': '남한강',
  '여산(순천)': '익산미륵사지(순천)',
  '여산(천안)': '익산미륵사지(천안)',
  '이천(하남)': '이천쌀(하남)',
};
const nameOf = (raw: string | undefined): string => {
  const s = (raw ?? '').replace(/\s+/g, '').replace(/휴게소$/, '');
  return NAME_FIX[s] ?? s;
};
const intOf = (v: string | undefined): number | null => {
  const s = (v ?? '').replace(/[,\s]/g, '');
  return /^\d+$/.test(s) ? Number(s) : null;
};

type CsvRow = Record<string, string>;

// CSV 두 개 → 묶은 자료. 합이 안 맞는 행·짝이 없는 행은 report 로 알린다.
export const buildRestAreaLots = (
  parking: readonly CsvRow[],
  traffic: readonly CsvRow[],
  meta: { parkingBase: string; surveyed: string },
): { lots: RestAreaLots; report: { badSum: string[]; trafficOnly: string[]; withDaily: number } } => {
  const dailyCol = Object.keys(traffic[0] ?? {}).find((k) => k.startsWith('1일 차량 통행량'));
  if (!dailyCol) throw new Error("교통량 파일에 '1일 차량 통행량' 열이 없습니다");
  const daily = new Map(traffic.map((r) => [nameOf(r['휴게소명']), intOf(r[dailyCol])]));
  const rows: Record<string, RestAreaLotsRow> = {};
  const badSum: string[] = [];
  for (const r of parking) {
    const name = nameOf(r['휴게소명']);
    const [total, large, small, disabled] = [r['합계'], r['대형'], r['소형'], r['장애인']].map(intOf);
    if (!name || !total || large == null || small == null || disabled == null || large + small + disabled !== total) {
      badSum.push(name || '(이름 없음)');
      continue;
    }
    rows[name] = { total, large, small, disabled, daily: daily.get(name) || null };
  }
  const ratios = Object.values(rows)
    .flatMap((r) => (r.daily !== null ? [r.daily / r.total] : []))
    .sort((a, b) => a - b);
  const at = (q: number): number => Math.round((ratios[Math.floor((ratios.length - 1) * q)] ?? 0) * 10) / 10;
  return {
    lots: { ...meta, busyFrom: at(0.75), quietTo: at(0.25), rows },
    report: { badSum, trafficOnly: [...daily.keys()].filter((k) => !rows[k]), withDaily: ratios.length },
  };
};

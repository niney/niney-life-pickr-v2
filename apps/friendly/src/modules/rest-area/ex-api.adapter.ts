// 한국도로공사 고속도로 공공데이터 포털(data.ex.co.kr) 어댑터 — 휴게소 메뉴·시설·브랜드·위치·유가(EX_API_KEY 하나로 전부)
// + 실시간 안내(휴게소 운영 중단·공사 공지) + 전국휴게소정보표준데이터(data.go.kr 15025446, DATA_GO_KR_API_KEY).
//
// 실측(2026-12-30):
//   · 성공도 HTTP 202 로 온다. 봉투 { code:'SUCCESS', message, count, list:[…] }. 실시간 안내만 목록 칸이 realTimeSMSList.
//   · numOfRows=99 로 쪽을 나눈다(메뉴 7,252행 = 74쪽). hiwaySvarInfoList 는 쪽 번호와 무관하게 전부 준다.
//   · curl 의 기본 요청은 방화벽이 400 'Request Blocked' HTML 로 막고 Node fetch 는 통과한다 — 막히면 JSON 이 아니라 HTML 이다.
// 키는 로그·에러에 싣지 않는다(requestUrl 은 '***').

import { coerceStrOrNull, intOrNull, isObject } from '../../lib/narrow.js';
import { callDataGoKr } from '../parking/parking-api.adapter.js';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type RawRow = Record<string, unknown>;

const EX_BASE = 'https://data.ex.co.kr/openapi';
export const EX_PATHS = {
  facilities: 'restinfo/hiwaySvarInfoList',
  locations: 'locationinfo/locationinfoRest',
  foods: 'restinfo/restBestfoodList',
  convs: 'restinfo/restConvList',
  brands: 'restinfo/restBrandList',
  fuels: 'business/curStateStation',
  notices: 'burstInfo/realTimeSms',
} as const;
export type ExDataset = keyof typeof EX_PATHS;
const listKeyOf = (dataset: ExDataset): string => (dataset === 'notices' ? 'realTimeSMSList' : 'list');

export const STD_REST_AREA_URL = 'https://api.data.go.kr/openapi/tn_pubr_public_rest_area_api';

const PAGE_SIZE = 99;
const MAX_PAGES = 200;
// 메뉴 74쪽을 차례로 받으면 20초 — 네 쪽씩 받아 6초 안팎으로.
const PAGE_CONCURRENCY = 4;
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 800;
const ATTEMPTS = 3;

export class ExApiError extends Error {
  readonly statusCode: number;
  readonly requestUrl: string | null;
  readonly responseText: string | null;
  constructor(message: string, opts: { statusCode?: number; requestUrl?: string; responseText?: string; cause?: unknown } = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'ExApiError';
    this.statusCode = opts.statusCode ?? 502;
    this.requestUrl = opts.requestUrl ?? null;
    this.responseText = opts.responseText ?? null;
  }
}

export interface ExCallOptions {
  fetchImpl?: FetchLike;
  retryDelayMs?: number;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const fetchExPage = async (dataset: ExDataset, pageNo: number, apiKey: string, opts: ExCallOptions): Promise<{ rows: RawRow[]; count: number }> => {
  if (!apiKey) throw new ExApiError('EX_API_KEY 가 설정되지 않았습니다', { statusCode: 503 });
  const qs = `type=json&numOfRows=${PAGE_SIZE}&pageNo=${pageNo}`;
  const requestUrl = `${EX_BASE}/${EX_PATHS[dataset]}?key=***&${qs}`;
  const doFetch = opts.fetchImpl ?? fetch;
  let last: ExApiError | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (attempt > 0) await sleep((opts.retryDelayMs ?? RETRY_DELAY_MS) * attempt);
    let text: string;
    try {
      const res = await doFetch(`${EX_BASE}/${EX_PATHS[dataset]}?key=${encodeURIComponent(apiKey)}&${qs}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e) {
      const msg = (e instanceof Error ? e.message : 'fetch 실패').split(apiKey).join('***');
      last = new ExApiError(`도로공사 호출 실패: ${msg}`, { requestUrl, cause: e });
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      last = new ExApiError('도로공사 응답이 JSON 이 아닙니다(방화벽 차단이면 HTML)', { requestUrl, responseText: text.slice(0, 300) });
      continue;
    }
    if (!isObject(json) || json['code'] !== 'SUCCESS') {
      // 키 오류 등은 다시 불러도 같다.
      const message = isObject(json) ? coerceStrOrNull(json['message']) : null;
      throw new ExApiError(`도로공사 오류: ${message ?? '알 수 없는 응답'}`, { statusCode: 503, requestUrl, responseText: text.slice(0, 300) });
    }
    const list = json[listKeyOf(dataset)];
    const rows = Array.isArray(list) ? list.filter(isObject) : [];
    return { rows, count: intOrNull(json['count']) ?? rows.length };
  }
  throw last ?? new ExApiError('도로공사 호출 실패', { requestUrl });
};

// 전량 — 첫 쪽의 count 로 쪽수를 정하고 나머지를 네 쪽씩. 한 쪽이라도 실패하면 통째로 실패한다(부분 목록을 진짜로 쓰지 않게).
export const fetchExAll = async (dataset: ExDataset, apiKey: string, opts: ExCallOptions = {}): Promise<RawRow[]> => {
  const first = await fetchExPage(dataset, 1, apiKey, opts);
  if (first.rows.length === 0 || first.rows.length >= first.count) return first.rows;
  const pages = Math.min(MAX_PAGES, Math.ceil(first.count / PAGE_SIZE));
  const out: RawRow[][] = [first.rows];
  let next = 2;
  await Promise.all(
    Array.from({ length: PAGE_CONCURRENCY }, async () => {
      while (next <= pages) {
        const page = next;
        next += 1;
        out[page - 1] = (await fetchExPage(dataset, page, apiKey, opts)).rows;
      }
    }),
  );
  return out.flat();
};

// 표준데이터 215행 — 한 쪽(1,000행)에 다 들어온다.
export const fetchStdRestAreas = async (serviceKey: string, opts: ExCallOptions = {}): Promise<RawRow[]> =>
  (await callDataGoKr(STD_REST_AREA_URL, { pageNo: '1', numOfRows: '1000', type: 'json' }, serviceKey, { fetchImpl: opts.fetchImpl, attempts: 3 })).items;

export interface RestAreaRaw {
  facilities: RawRow[];
  locations: RawRow[];
  foods: RawRow[];
  convs: RawRow[];
  brands: RawRow[];
  fuels: RawRow[];
  notices: RawRow[];
  std: RawRow[];
}

// 원천 8종을 모두 받는다 — 작은 것을 먼저 함께, 쪽이 많은 메뉴는 따로 이어서(동시 요청이 몰리지 않게).
export const fetchRestAreaRaw = async (keys: { exKey: string; dataGoKrKey: string }, opts: ExCallOptions = {}): Promise<RestAreaRaw> => {
  const [facilities, locations, fuels, std] = await Promise.all([
    fetchExAll('facilities', keys.exKey, opts),
    fetchExAll('locations', keys.exKey, opts),
    fetchExAll('fuels', keys.exKey, opts),
    fetchStdRestAreas(keys.dataGoKrKey, opts),
  ]);
  const [convs, brands, notices] = await Promise.all([
    fetchExAll('convs', keys.exKey, opts),
    fetchExAll('brands', keys.exKey, opts),
    fetchExAll('notices', keys.exKey, opts),
  ]);
  const foods = await fetchExAll('foods', keys.exKey, opts);
  return { facilities, locations, foods, convs, brands, fuels, notices, std };
};

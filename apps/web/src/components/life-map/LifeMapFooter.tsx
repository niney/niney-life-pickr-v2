import { ExternalLink } from 'lucide-react';
import type { LifeMapStatusResultType } from '@repo/api-contract';
import {
  LIFE_CCTV_GROUP_COLOR,
  LIFE_CCTV_PURPOSE_GROUPS,
  LIFE_CCTV_PURPOSE_GROUP_LABEL,
  LIFE_HOSPITAL_COLOR,
  LIFE_STORE_COLOR,
  LIFE_TOILET_COLOR,
  TOUR_DATASET_NAME,
} from '@repo/utils';

// 범례 + 적재 상태 + 출처 표시 — 패널 하단. 색은 항상 글자와 함께(색만으로 뜻을 전하지 않는다).
// 출처: 지방행정인허가데이터개방(localdata.go.kr) 전국 CCTV 설치 현황·공중화장실 + 건강보험심사
// 평가원 병원정보서비스 + 소상공인시장진흥공단 상가(상권)정보(생활편의, 공공저작물 출처표시 의무). 화장실(및 병의원 좌표 결측분)은 주소를
// VWorld 지오코더로 변환한 값. 배경 레이어(범죄 통계)가 켜져 있으면 그 출처(경찰청 범죄 발생
// 지역별 통계 · 행안부 주민등록 인구)를 한 줄 더 — 등급 범례는 요약 카드에 있다.

interface Props {
  status: LifeMapStatusResultType | undefined;
  // 범죄 통계 배경이 켜져 있고 응답이 왔을 때만 — 출처 줄 추가.
  crime?: { year: number; populationBase: string } | null;
  // 여행자 밀도 배경(AI 허브 71780) — 이용정책상 출처 표기(NIA 사업결과·데이터명·aihub.or.kr) 필수.
  tour?: { sampleLabel: string } | null;
  // 휴게소 레이어를 켜서 자료를 받았을 때만.
  rest?: { baseDate: string | null; shelterBaseDate: string | null } | null;
  // 휴게소를 보는 중 — 다른 레이어의 범례·건수·출처는 접는다(목록 자리를 남기려고).
  restOnly?: boolean;
}

export const LifeMapFooter = ({ status, crime = null, tour = null, rest = null, restOnly = false }: Props) => {
  const cctv = status?.layers.find((l) => l.layer === 'cctv');
  const toilet = status?.layers.find((l) => l.layer === 'toilet');
  const hospital = status?.layers.find((l) => l.layer === 'hospital');
  const store = status?.layers.find((l) => l.layer === 'store');
  const geocodedPct =
    toilet && toilet.count > 0 && toilet.geocoded !== null ? Math.round((toilet.geocoded / toilet.count) * 100) : null;
  return (
    <div className="border-t px-3 py-2 text-[11px] leading-relaxed text-muted-foreground" data-testid="life-map-footer">
      {!restOnly && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {LIFE_CCTV_PURPOSE_GROUPS.map((g) => (
              <span key={g} className="inline-flex items-center gap-1">
                <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: LIFE_CCTV_GROUP_COLOR[g] }} />
                CCTV {LIFE_CCTV_PURPOSE_GROUP_LABEL[g]}
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: LIFE_TOILET_COLOR }} />
              공중화장실
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: LIFE_HOSPITAL_COLOR }} />
              병의원
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: LIFE_STORE_COLOR }} />
              생활편의
            </span>
            <span>숫자 버블 = 그 칸의 건수(확대하면 개별 지점)</span>
          </div>
          <div className="mt-1">
            {cctv?.loaded ? `CCTV ${cctv.count.toLocaleString('ko-KR')}개(기준 ${cctv.baseDate ?? '-'})` : 'CCTV 데이터 미적재'}
            {' · '}
            {toilet?.loaded
              ? `화장실 ${toilet.count.toLocaleString('ko-KR')}개(기준 ${toilet.baseDate ?? '-'}${geocodedPct !== null ? `, 좌표 ${geocodedPct}%` : ''})`
              : '화장실 데이터 미적재'}
            {' · '}
            {hospital?.loaded
              ? `병의원 ${hospital.count.toLocaleString('ko-KR')}곳(기준 ${hospital.baseDate ?? '-'})`
              : '병의원 데이터 미적재'}
            {' · '}
            {store?.loaded
              ? `생활편의 ${store.count.toLocaleString('ko-KR')}곳(기준 ${store.baseDate ?? '-'})`
              : '생활편의 데이터 미적재'}
          </div>
          <div className="mt-0.5">
            출처{' '}
            <a
              href="https://www.localdata.go.kr"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
            >
              지방행정인허가데이터개방 <ExternalLink className="size-3" />
            </a>{' '}
            전국 CCTV 설치 현황·공중화장실 ·{' '}
            <a
              href="https://www.data.go.kr/data/15001698/openapi.do"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
            >
              건강보험심사평가원 병원정보서비스 <ExternalLink className="size-3" />
            </a>{' '}
            ·{' '}
            <a
              href="https://www.data.go.kr/data/15083033/fileData.do"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
            >
              소상공인시장진흥공단 상가(상권)정보 <ExternalLink className="size-3" />
            </a>{' '}
            · 화장실 좌표는 VWorld 지오코더로 주소를 변환한 값
          </div>
        </>
      )}
      {crime && (
        <div className="mt-0.5" data-testid="life-map-footer-crime">
          범죄 통계 {crime.year}년{' '}
          <a
            href="https://www.data.go.kr/data/3074462/fileData.do"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            경찰청 범죄 발생 지역별 통계 <ExternalLink className="size-3" />
          </a>{' '}
          · 인구 {crime.populationBase}{' '}
          <a
            href="https://jumin.mois.go.kr"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            행정안전부 주민등록 인구통계 <ExternalLink className="size-3" />
          </a>{' '}
          · 시 단위 통계는 하위 구에 같은 값
        </div>
      )}
      {rest && (
        <div className="mt-0.5" data-testid="life-map-footer-rest">
          휴게소 한국도로공사{' '}
          <a
            href="https://www.data.go.kr/data/15025446/standard.do"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            전국휴게소정보표준데이터 <ExternalLink className="size-3" />
          </a>
          {rest.baseDate ? `(기준 ${rest.baseDate})` : ''} ·{' '}
          <a
            href="https://data.ex.co.kr"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            고속도로 공공데이터 포털 <ExternalLink className="size-3" />
          </a>{' '}
          메뉴·시설·유가·공지
          {rest.shelterBaseDate && (
            <>
              {' '}
              ·{' '}
              <a
                href="https://www.data.go.kr/data/15028203/standard.do"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
              >
                전국졸음쉼터표준데이터 <ExternalLink className="size-3" />
              </a>
              (기준 {rest.shelterBaseDate})
            </>
          )}{' '}
          · 충전기 한국환경공단 · 일부 위치는 직접 확인해 보완
        </div>
      )}
      {tour && (
        <div className="mt-0.5" data-testid="life-map-footer-tour">
          여행자 밀도 {tour.sampleLabel} · 과학기술정보통신부·한국지능정보사회진흥원(NIA) 인공지능 학습용 데이터 구축사업 결과물{' '}
          <a
            href="https://aihub.or.kr"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            「{TOUR_DATASET_NAME}」(AI 허브) <ExternalLink className="size-3" />
          </a>{' '}
          가공 2차 저작물 · 여행자 5명 미만 칸은 표시하지 않음
        </div>
      )}
    </div>
  );
};

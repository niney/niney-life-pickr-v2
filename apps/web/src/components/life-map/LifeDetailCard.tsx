import { ArrowLeft, Crosshair, ExternalLink, Phone } from 'lucide-react';
import type { LifeMapItemType } from '@repo/api-contract';
import { useLifeMapStatus } from '@repo/shared';
import {
  LIFE_CCTV_GROUP_COLOR,
  LIFE_HOSPITAL_COLOR,
  LIFE_STORE_COLOR,
  LIFE_STORE_KIND_LABEL,
  LIFE_TOILET_COLOR,
  LIFE_TOILET_FEATURES,
  formatDistanceM,
  formatLifeYm,
  isLifeStoreKind,
  lifeCctvPurposeGroup,
  lifeStoreDisplayName,
  summarizeLifeToiletFixtures,
} from '@repo/utils';
import { Button } from '~/components/ui/button';
import { PlaceLinks } from '~/components/PlaceLinks';
import { coordPlaceLinks } from '~/components/placeLinkHrefs';
import { openLabel } from './lifeMapFormat';

// 선택 항목 상세 — 화장실(개방시간·변기수·편의·관리기관·주소)·CCTV(목적·대수·화소·방면·보관일수)·
// 병의원(종별·주소·연락처·홈페이지·개설일·의사수)·생활편의(상호·지점·업종·소분류·표준산업분류·주소·건물·층).
// 패널의 주변 목록 자리를 대신 차지하고
// '← 목록' 으로 돌아간다.
// 머리 둘째 줄 '이 자리 날씨'·'주변 버스'·'주변 지하철'(2026-12-27) — 항목 좌표로 그 화면들에(같은 탭, 일상지도는 주소의
// ll·z·sel 로 보던 자리와 이 상세가 되살아난다). 날씨 화면 제목은 이 상세의 제목(placeNameOf). 좌표가 없는 항목(지오코딩
// 실패)은 줄을 뺀다. 버스·지하철은 수도권 자료라 그 밖에서는 빈 목록이 뜬다(가리지 않는다 — 맛집 가는 법 탭과 같다).
// 기준일 — 화장실·CCTV 는 항목마다 원본의 데이터기준일자가 있다. 병의원·생활편의는 항목에 없어 레이어 기준일(/life-map/status —
// 푸터 "병의원 N곳(기준 …)"과 같은 조회·캐시라 요청이 늘지 않는다)을 같은 모양의 줄로 보이고, 모르면(미적재·조회 전·실패) 줄을
// 뺀다(2026-12-27).

interface Props {
  item: LifeMapItemType;
  // 내 위치가 있으면 거리(m).
  distM: number | null;
  onBack: () => void;
  onFlyTo: (lat: number, lng: number) => void;
}

// 날씨 화면 제목에 넘길 그 자리 이름 — 아래 각 상세의 제목과 같은 글자(상가는 지점 붙인 상호, CCTV 는 '목적 CCTV').
const placeNameOf = (item: LifeMapItemType): string =>
  item.layer === 'store'
    ? lifeStoreDisplayName(item.name, item.branch)
    : item.layer === 'cctv'
      ? `${item.purpose} CCTV`
      : item.name;

export const LifeDetailCard = ({ item, distM, onBack, onFlyTo }: Props) => {
  const hasCoords = item.lat !== null && item.lng !== null;
  const layerBaseDate = useLifeMapStatus().data?.layers.find((l) => l.layer === item.layer)?.baseDate ?? null;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="life-detail">
      <div className="border-b px-2 py-1.5">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onBack} className="h-7 gap-1 px-2 text-xs">
            <ArrowLeft className="size-3.5" /> 목록
          </Button>
          {hasCoords && (
            <Button variant="ghost" size="sm" onClick={() => onFlyTo(item.lat!, item.lng!)} className="ml-auto h-7 gap-1 px-2 text-xs">
              <Crosshair className="size-3.5" /> 지도 중심으로
            </Button>
          )}
        </div>
        <PlaceLinks
          links={coordPlaceLinks(item, ['weather', 'bus', 'subway'], { name: placeNameOf(item) })}
          className="mt-1 px-1 pb-0.5"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {item.layer === 'toilet' ? (
          <ToiletDetail item={item} distM={distM} />
        ) : item.layer === 'hospital' ? (
          <HospitalDetail item={item} distM={distM} baseDate={layerBaseDate} />
        ) : item.layer === 'store' ? (
          <StoreDetail item={item} distM={distM} baseDate={layerBaseDate} />
        ) : (
          <CctvDetail item={item} distM={distM} />
        )}
      </div>
    </div>
  );
};

export const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 py-1.5 text-sm">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);

export const PhoneLink = ({ phone }: { phone: string }) => (
  <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
    <Phone className="size-3" /> {phone}
  </a>
);

const ToiletDetail = ({ item, distM }: { item: Extract<LifeMapItemType, { layer: 'toilet' }>; distM: number | null }) => {
  const badges = LIFE_TOILET_FEATURES.filter((f) => item[f.key]);
  const fixtures = summarizeLifeToiletFixtures(item.fixtures);
  const special: string[] = [];
  if (item.fixtures.maleDisabledToilet + item.fixtures.maleDisabledUrinal + item.fixtures.femaleDisabledToilet > 0) {
    special.push(
      `장애인용 남 ${item.fixtures.maleDisabledToilet + item.fixtures.maleDisabledUrinal}·여 ${item.fixtures.femaleDisabledToilet}`,
    );
  }
  if (item.fixtures.maleKidsToilet + item.fixtures.maleKidsUrinal + item.fixtures.femaleKidsToilet > 0) {
    special.push(`어린이용 남 ${item.fixtures.maleKidsToilet + item.fixtures.maleKidsUrinal}·여 ${item.fixtures.femaleKidsToilet}`);
  }
  return (
    <>
      <div className="flex items-start gap-2">
        <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-full" style={{ backgroundColor: LIFE_TOILET_COLOR }} />
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight">{item.name}</h2>
          <p className="text-xs text-muted-foreground">
            {item.kind}
            {distM !== null ? ` · 내 위치에서 ${formatDistanceM(distM)}` : ''}
          </p>
        </div>
      </div>
      {badges.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {badges.map((b) => (
            <span key={b.key} className="rounded-full border px-2 py-0.5 text-[11px]">
              {b.label}
            </span>
          ))}
        </div>
      )}
      <dl className="mt-3 divide-y">
        <Row label="개방시간">{openLabel(item.openType, item.openDetail, item.open24)}</Row>
        <Row label="변기">
          {fixtures ?? '정보 없음'}
          {special.length > 0 && <span className="block text-xs text-muted-foreground">{special.join(' / ')}</span>}
        </Row>
        {item.bell && <Row label="비상벨">{item.bellPlace ?? '설치'}</Row>}
        {item.diaper && <Row label="기저귀교환대">{item.diaperPlace ?? '있음'}</Row>}
        <Row label="입구 CCTV">{item.entranceCctv ? '있음' : '없음'}</Row>
        <Row label="관리기관">
          {item.orgName}
          {item.phone && (
            <span className="block">
              <PhoneLink phone={item.phone} />
            </span>
          )}
        </Row>
        <Row label="주소">
          {item.roadAddr ?? item.lotAddr ?? '-'}
          {item.roadAddr && item.lotAddr && <span className="block text-xs text-muted-foreground">{item.lotAddr}</span>}
        </Row>
        <Row label="소유·처리">
          {item.ownerType}
          {item.disposal ? ` · ${item.disposal}` : ''}
        </Row>
        {(item.installedYm || item.remodeledYm) && (
          <Row label="설치·개보수">
            {formatLifeYm(item.installedYm) ?? '-'}
            {item.remodeledYm ? ` · 리모델링 ${formatLifeYm(item.remodeledYm)}` : ''}
          </Row>
        )}
        <Row label="기준일">{item.baseDate || '-'}</Row>
      </dl>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        {item.geoSource
          ? `위치는 ${item.geoSource === 'road' ? '도로명' : '지번'} 주소를 VWorld 지오코더로 변환한 값이라 실제 입구와 수십 m 차이 날 수 있습니다.`
          : '주소를 좌표로 변환하지 못해 지도에는 표시되지 않습니다.'}
      </p>
    </>
  );
};

// baseDate — 레이어 기준일(항목에는 없다). null 이면 줄을 뺀다.
const HospitalDetail = ({
  item,
  distM,
  baseDate,
}: {
  item: Extract<LifeMapItemType, { layer: 'hospital' }>;
  distM: number | null;
  baseDate: string | null;
}) => (
  <>
    <div className="flex items-start gap-2">
      <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-full" style={{ backgroundColor: LIFE_HOSPITAL_COLOR }} />
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-tight">{item.name}</h2>
        <p className="text-xs text-muted-foreground">
          {item.kindName}
          {distM !== null ? ` · 내 위치에서 ${formatDistanceM(distM)}` : ''}
        </p>
      </div>
    </div>
    <dl className="mt-3 divide-y">
      <Row label="종별">{item.kindName}</Row>
      <Row label="주소">
        {item.addr ?? '-'}
        {item.postNo && <span className="block text-xs text-muted-foreground">우편번호 {item.postNo}</span>}
      </Row>
      {item.phone && (
        <Row label="전화">
          <PhoneLink phone={item.phone} />
        </Row>
      )}
      {item.url && (
        <Row label="홈페이지">
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline"
          >
            <span className="truncate">{item.url.replace(/^https?:\/\//, '')}</span>
            <ExternalLink className="size-3 shrink-0" />
          </a>
        </Row>
      )}
      <Row label="개설일">{item.openedDate ?? '-'}</Row>
      <Row label="총의사수">{item.doctorCount !== null ? `${item.doctorCount}명` : '-'}</Row>
      {baseDate && <Row label="기준일">{baseDate}</Row>}
    </dl>
    <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
      출처: 건강보험심사평가원 병원정보서비스(요양기관 신고 기준 — 실제 운영·진료시간과 다를 수 있습니다).
      {item.geoSource === 'road' || item.geoSource === 'parcel'
        ? ' 위치는 주소를 지오코더로 변환한 값이라 실제 입구와 차이 날 수 있습니다.'
        : item.geoSource === null
          ? ' 좌표가 없어 지도에는 표시되지 않습니다.'
          : ''}
    </p>
  </>
);

const StoreDetail = ({
  item,
  distM,
  baseDate,
}: {
  item: Extract<LifeMapItemType, { layer: 'store' }>;
  distM: number | null;
  baseDate: string | null;
}) => (
  <>
    <div className="flex items-start gap-2">
      <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-full" style={{ backgroundColor: LIFE_STORE_COLOR }} />
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-tight">{lifeStoreDisplayName(item.name, item.branch)}</h2>
        <p className="text-xs text-muted-foreground">
          {isLifeStoreKind(item.kind) ? LIFE_STORE_KIND_LABEL[item.kind] : item.kind}
          {item.sclsName !== (isLifeStoreKind(item.kind) ? LIFE_STORE_KIND_LABEL[item.kind] : '') ? ` · ${item.sclsName}` : ''}
          {distM !== null ? ` · 내 위치에서 ${formatDistanceM(distM)}` : ''}
        </p>
      </div>
    </div>
    <dl className="mt-3 divide-y">
      <Row label="업종">
        {item.sclsName}
        {item.ksicName && <span className="block text-xs text-muted-foreground">표준산업분류 {item.ksicName}</span>}
      </Row>
      {item.branch && <Row label="지점">{item.branch}</Row>}
      <Row label="주소">
        {item.roadAddr ?? item.lotAddr ?? '-'}
        {item.roadAddr && item.lotAddr && <span className="block text-xs text-muted-foreground">{item.lotAddr}</span>}
      </Row>
      {(item.bldName || item.floor) && (
        <Row label="건물·층">
          {item.bldName ?? ''}
          {item.floor ? `${item.bldName ? ' ' : ''}${item.floor}층` : ''}
        </Row>
      )}
      <Row label="지역">
        {item.sggName}
        {item.umdName ? ` ${item.umdName}` : ''}
      </Row>
      <Row label="업소번호">
        <span className="font-mono text-xs">{item.id}</span>
      </Row>
      {baseDate && <Row label="기준일">{baseDate}</Row>}
    </dl>
    <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
      출처: 소상공인시장진흥공단 상가(상권)정보(분기 갱신, 사업자 등록 기준 — 상호가 간판과 다르거나 폐업 반영이 늦을 수 있습니다).
    </p>
  </>
);

const CctvDetail = ({ item, distM }: { item: Extract<LifeMapItemType, { layer: 'cctv' }>; distM: number | null }) => (
  <>
    <div className="flex items-start gap-2">
      <span
        aria-hidden
        className="mt-1.5 size-3 shrink-0 rounded-full"
        style={{ backgroundColor: LIFE_CCTV_GROUP_COLOR[lifeCctvPurposeGroup(item.purpose)] }}
      />
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-tight">{item.purpose} CCTV</h2>
        <p className="text-xs text-muted-foreground">
          {item.orgName}
          {distM !== null ? ` · 내 위치에서 ${formatDistanceM(distM)}` : ''}
        </p>
      </div>
    </div>
    <dl className="mt-3 divide-y">
      <Row label="카메라">
        {item.cameraCount !== null ? `${item.cameraCount}대` : '-'}
        {item.pixels !== null ? ` · ${item.pixels}만 화소` : ''}
      </Row>
      <Row label="촬영 방면">{item.direction ?? '-'}</Row>
      <Row label="보관일수">{item.keepDays !== null ? `${item.keepDays}일` : '-'}</Row>
      <Row label="설치연월">{formatLifeYm(item.installedYm) ?? '-'}</Row>
      <Row label="관리기관">
        {item.orgName}
        {item.phone && (
          <span className="block">
            <PhoneLink phone={item.phone} />
          </span>
        )}
      </Row>
      <Row label="주소">
        {item.roadAddr ?? item.lotAddr ?? '-'}
        {item.roadAddr && item.lotAddr && <span className="block text-xs text-muted-foreground">{item.lotAddr}</span>}
      </Row>
      <Row label="관리번호">
        <span className="font-mono text-xs">{item.id}</span>
      </Row>
      <Row label="기준일">{item.baseDate || '-'}</Row>
    </dl>
  </>
);

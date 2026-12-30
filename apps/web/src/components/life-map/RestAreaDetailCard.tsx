import { useState } from 'react';
import { ArrowLeft, Crosshair } from 'lucide-react';
import type { RestAreaDetailType, RestAreaMenuType } from '@repo/api-contract';
import {
  REST_AREA_CLOSED_COLOR,
  REST_AREA_COLOR,
  REST_AREA_CROWD_LABEL,
  REST_AREA_KIND_LABEL,
  formatDistanceM,
  restAreaClosedNotice,
  restAreaFacilityLabel,
  restAreaFuelOpen,
  restAreaTowardLabel,
  restAreaYearOf,
} from '@repo/utils';
import { Button } from '~/components/ui/button';
import { cn } from '~/lib/utils';
import { PhoneLink, Row } from './LifeDetailCard';
import { RestAreaNoticeList } from './RestAreaNotice';
import { RestPlaceLinks } from './RestPlaceLinks';
import { formatRestAreaTime, restAreaTitle } from './restAreaView';

// 휴게소 상세 — 공지(운영 중단·공사) → 메뉴(추천·인기 먼저, 나머지는 펼쳐 보기) → 유가 → 충전 → 편의시설 → 브랜드 → 주차·전화·주소.
// 오래된 값은 감추지 않고 등록 연도를 붙이되, 전부 3년 넘은 메뉴는 이름만 보인다(가격은 서버가 주지 않는다).

const MENU_FOLD = 6;

interface Props {
  item: RestAreaDetailType;
  distM: number | null;
  onBack: () => void;
  onFlyTo: (lat: number, lng: number) => void;
}

const Section = ({ title, note, children }: { title: string; note?: string | null; children: React.ReactNode }) => (
  <section className="mt-4">
    <h3 className="flex items-baseline gap-2 text-sm font-semibold">
      {title}
      {note && <span className="text-[11px] font-normal text-muted-foreground">{note}</span>}
    </h3>
    <div className="mt-1.5">{children}</div>
  </section>
);

// '2024-10' → '2024년 10월'
const surveyLabel = (ym: string): string => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;

const won = (v: number | null): string => (v === null ? '—' : `${v.toLocaleString('ko-KR')}원`);

export const RestAreaDetailCard = ({ item, distM, onBack, onFlyTo }: Props) => {
  const at = item.lat !== null && item.lng !== null ? { lat: item.lat, lng: item.lng } : null;
  const toward = restAreaTowardLabel(item.toward);
  const { total, small, large, disabled } = item.parking;
  const lots = [small && `소형 ${small}`, large && `대형 ${large}`, disabled && `장애인 ${disabled}`].filter(Boolean).join(' · ');
  const closed = restAreaClosedNotice(item.notices) !== null;
  // 제목 아래 한 줄 — 주차·붐빔의 자세한 값은 맨 아래 칸에 있어 메뉴가 긴 곳에서는 안 보인다.
  const glance = closed ? '' : [total !== null && `주차 ${total.toLocaleString('ko-KR')}면`, item.crowd && REST_AREA_CROWD_LABEL[item.crowd]].filter(Boolean).join(' · ');
  const fuelOpen = restAreaFuelOpen(item.notices);
  const evAt = formatRestAreaTime(item.ev?.statusAt ?? null);
  const fuelAt = formatRestAreaTime(item.fuelAt);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="rest-area-detail">
      <div className="border-b px-2 py-1.5">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onBack} className="h-7 gap-1 px-2 text-xs">
            <ArrowLeft className="size-3.5" /> 목록
          </Button>
          {at && (
            <Button variant="ghost" size="sm" onClick={() => onFlyTo(at.lat, at.lng)} className="ml-auto h-7 gap-1 px-2 text-xs">
              <Crosshair className="size-3.5" /> 지도 중심으로
            </Button>
          )}
        </div>
        <RestPlaceLinks item={item} name={restAreaTitle(item)} directions={!closed || fuelOpen} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="flex items-start gap-2">
          <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-full" style={{ backgroundColor: closed ? REST_AREA_CLOSED_COLOR : REST_AREA_COLOR }} />
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-tight">{restAreaTitle(item)}</h2>
            <p className="text-xs text-muted-foreground">
              {item.routeName}
              {toward ? ` · ${toward}` : ''}
              {item.kind !== 'general' ? ` · ${REST_AREA_KIND_LABEL[item.kind]} 휴게소` : ''}
              {distM !== null ? ` · 내 위치에서 ${formatDistanceM(distM)}(직선)` : ''}
            </p>
            {glance && <p className="mt-0.5 text-sm">{glance}</p>}
          </div>
        </div>
        {!at && <p className="mt-2 text-xs text-muted-foreground">위치를 확인하지 못해 지도에는 나오지 않습니다.</p>}

        <RestAreaNoticeList notices={item.notices} />

        <Menus key={item.id} item={item} />

        {item.fuels.length > 0 && (
          <Section title="주유소" note={!fuelOpen ? '지금은 이용할 수 없습니다' : fuelAt ? `${fuelAt} 받음` : null}>
            <table className="w-full text-sm tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  {item.fuels.length > 1 && <th className="py-1 text-left font-normal">방향</th>}
                  <th className="py-1 text-left font-normal">휘발유</th>
                  <th className="py-1 text-left font-normal">경유</th>
                  <th className="py-1 text-left font-normal">LPG</th>
                </tr>
              </thead>
              <tbody>
                {item.fuels.map((f, i) => (
                  <tr key={f.toward ?? i} className="border-t">
                    {item.fuels.length > 1 && <td className="py-1">{f.toward ?? '—'}</td>}
                    <td className="py-1">{won(f.gasoline)}</td>
                    <td className="py-1">{won(f.diesel)}</td>
                    <td className="py-1">{won(f.lpg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {item.ev && (
          <Section title="전기차 충전" note={evAt ? `마지막 상태 변화 ${evAt}` : null}>
            <p className="text-sm">
              {item.ev.chargers}기 중 <strong>{item.ev.available}기 비어 있음</strong>
              <span className="text-muted-foreground"> · 급속 {item.ev.fast}기</span>
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {item.evStations.map((s) => (
                <li key={s.id}>
                  {s.operator ?? s.name} — {s.chargers}기 중 {s.available}기
                </li>
              ))}
            </ul>
          </Section>
        )}

        {item.facilities.length > 0 && (
          <Section title="편의시설">
            <ul className="flex flex-wrap gap-1.5">
              {item.facilities.map((f) => (
                <li
                  key={f.code}
                  title={f.desc ?? undefined}
                  className={cn('rounded-full border px-2 py-0.5 text-[11px]', f.stale && 'border-dashed text-muted-foreground')}
                >
                  {restAreaFacilityLabel(f.code)}
                  {f.hours ? ` ${f.hours}` : ''}
                  {f.stale && restAreaYearOf(f.asOf) ? ` (${restAreaYearOf(f.asOf)} 등록)` : ''}
                </li>
              ))}
            </ul>
            {item.facilities.some((f) => f.stale) && (
              <p className="mt-1 text-[11px] text-muted-foreground">점선은 등록된 지 오래된 값이라 지금과 다를 수 있습니다.</p>
            )}
          </Section>
        )}

        {item.brands.length > 0 && (
          <Section title="매장">
            <p className="text-sm">{item.brands.map((b) => (b.hours ? `${b.name} ${b.hours}` : b.name)).join(' · ')}</p>
          </Section>
        )}

        <dl className="mt-4 divide-y border-t">
          {total !== null && (
            <Row label="주차">
              {total.toLocaleString('ko-KR')}면{lots && <span className="block text-xs text-muted-foreground">{lots}</span>}
            </Row>
          )}
          {item.traffic && item.crowd && (
            <Row label="붐빔">
              {REST_AREA_CROWD_LABEL[item.crowd]}
              <span className="block text-xs text-muted-foreground">
                하루 차량 {item.traffic.daily.toLocaleString('ko-KR')}대(주차 한 면에 {item.traffic.perLot}대) · {surveyLabel(item.traffic.surveyed)} 평일 하루 조사, 실시간 아님
              </span>
            </Row>
          )}
          {item.phone && (
            <Row label="전화">
              <PhoneLink phone={item.phone} />
            </Row>
          )}
          {item.addr && <Row label="주소">{item.addr}</Row>}
        </dl>
      </div>
    </div>
  );
};

const Menus = ({ item }: { item: RestAreaDetailType }) => {
  const [open, setOpen] = useState(false);
  if (item.menus.length === 0) return <p className="mt-4 text-sm text-muted-foreground">등록된 메뉴가 없습니다.</p>;
  if (item.menuStale) {
    return (
      <Section title="메뉴">
        <p className="text-xs text-muted-foreground">
          {restAreaYearOf(item.menuUpdatedAt) ?? '오래전'}에 등록된 뒤 바뀌지 않아 가격은 보여 드리지 않습니다. 지금과 다를 수 있습니다.
        </p>
        <p className="mt-1 text-sm">{(open ? item.menus : item.menus.slice(0, MENU_FOLD)).map((m) => m.name).join(', ')}</p>
        <FoldButton total={item.menus.length} open={open} onToggle={() => setOpen((v) => !v)} />
      </Section>
    );
  }
  return (
    <Section title="메뉴" note={item.menuUpdatedAt ? `${item.menuUpdatedAt.replaceAll('-', '.')} 갱신` : null}>
      <ul className="divide-y">
        {(open ? item.menus : item.menus.slice(0, MENU_FOLD)).map((m) => (
          <MenuRow key={m.name} menu={m} />
        ))}
      </ul>
      <FoldButton total={item.menus.length} open={open} onToggle={() => setOpen((v) => !v)} />
    </Section>
  );
};

const FoldButton = ({ total, open, onToggle }: { total: number; open: boolean; onToggle: () => void }) =>
  total <= MENU_FOLD ? null : (
    <Button variant="outline" size="sm" onClick={onToggle} aria-expanded={open} className="mt-2 h-8 w-full text-xs">
      {open ? '메뉴 접기' : `메뉴 ${total}개 모두 보기`}
    </Button>
  );

const MenuRow = ({ menu }: { menu: RestAreaMenuType }) => {
  const tags = [menu.recommended && '추천', menu.best && '인기', menu.premium && '프리미엄', menu.season === 'summer' && '여름', menu.season === 'winter' && '겨울'].filter(
    (t): t is string => Boolean(t),
  );
  return (
    <li className="py-1.5">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="min-w-0 break-words">
          {menu.name}
          {tags.map((t) => (
            <span key={t} className="ml-1 rounded border px-1 text-[10px] text-muted-foreground">
              {t}
            </span>
          ))}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">{won(menu.price)}</span>
      </div>
      {menu.desc && <p className="line-clamp-2 text-xs text-muted-foreground">{menu.desc}</p>}
    </li>
  );
};

import { resolve } from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ErrorResponseSchema, RestAreaDetail, RestAreaDetailParams, RestAreaListResult, Routes } from '@repo/api-contract';
import { env, isTest } from '../../config/env.js';
import { replyUpstreamError } from '../../lib/reply-upstream-error.js';
import { RATE } from '../../plugins/rate-limit.js';
import { REST_AREA_SNAPSHOT_FILE, RestAreaService } from './rest-area.service.js';

// 고속도로 휴게소 공개 라우트(비로그인) — 일상지도 '휴게소' 레이어. 서버가 받아 둔 한 벌만 읽는다(요청 경로의 업스트림 0콜).
// 아직 받지 못했으면 503, 없는 코드는 404(전역 error-handler 가 5xx 를 500 으로 뭉개므로 라우트가 직접 응답).

// 충전기 상태가 10분마다 바뀐다 — 1분은 엣지·브라우저가 흡수한다.
const CACHE_CONTROL = 'public, max-age=60';

const restAreaRoutes: FastifyPluginAsync = async (app) => {
  const service = new RestAreaService({
    prisma: app.prisma,
    log: app.log,
    snapshotPath: resolve(process.cwd(), REST_AREA_SNAPSHOT_FILE),
    exKey: env.EX_API_KEY,
    dataGoKrKey: env.DATA_GO_KR_API_KEY,
    cron: isTest ? '' : env.REST_AREA_CRON,
    fuelCron: isTest ? '' : env.REST_AREA_FUEL_CRON,
    noticeCron: isTest ? '' : env.REST_AREA_NOTICE_CRON,
  });
  // 실제로 포트를 열 때만 — export:openapi·inject 테스트가 업스트림을 부르지 않게. 첫 받기(약 10초)는 기동을 막지 않는다.
  app.addHook('onListen', async () => {
    void service.start();
  });
  app.addHook('onClose', async () => {
    service.stop();
  });
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(Routes.RestArea.list, {
    config: { rateLimit: RATE.lifeMapRead },
    schema: {
      tags: ['rest-area'],
      summary: '전국 고속도로 휴게소 — 위치·방향·이용 불가 공지·추천 메뉴·유가·충전기 요약과 노선 목록',
      description:
        '전국 270곳 남짓을 한 번에 준다. dirs 는 들어갈 수 있는 방향(fwd = 노선의 남쪽·동쪽으로 가는 쪽, bwd = 반대)이고 seq 는 fwd 로 갈 때 만나는 순서(bwd 는 거꾸로). ' +
        '방향 이름은 routes[].directions 에 있다. shelters 는 졸음쉼터 253곳(주차·화장실)이고 seq 를 휴게소와 함께 매겼다. 유가는 원/L, 메뉴는 하루 한 번·유가는 몇 시간마다 새로 받는다. notices 는 도로공사 실시간 안내 문장을 규칙으로 읽은 것(30분마다, kind=closed 면 지금 들를 수 없다 — from 이 있으면 그날부터). crowd 는 실시간이 아니라 평일 하루 조사 기준. 출처: 한국도로공사.',
      response: { 200: RestAreaListResult, 503: ErrorResponseSchema },
    },
    handler: async (req, reply) => {
      try {
        const out = await service.list();
        reply.header('cache-control', CACHE_CONTROL);
        return out;
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [503], '휴게소 목록 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // Routes.RestArea.detail 은 인자를 encodeURIComponent 하므로 ':id' 플레이스홀더를 decode 해 등록한다(일상지도와 같은 패턴).
  typed.get(decodeURIComponent(Routes.RestArea.detail(':id')), {
    config: { rateLimit: RATE.lifeMapRead },
    schema: {
      tags: ['rest-area'],
      summary: '휴게소 한 곳 — 메뉴 전체·유가·충전소·편의시설·브랜드·주차·전화',
      description:
        '3년 넘게 고치지 않은 메뉴만 있는 곳은 menuStale=true 이고 가격을 주지 않는다(null). 편의시설의 stale 은 등록된 지 3년이 넘은 값.',
      params: RestAreaDetailParams,
      response: { 200: RestAreaDetail, 404: ErrorResponseSchema, 503: ErrorResponseSchema },
    },
    handler: async (req, reply) => {
      try {
        const out = await service.detail(req.params.id);
        reply.header('cache-control', CACHE_CONTROL);
        return out;
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [404, 503], '휴게소 상세 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });
};

export default restAreaRoutes;

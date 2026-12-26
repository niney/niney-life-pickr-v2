import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  BusArrivalsParams,
  BusArrivalsResult,
  BusNearbyQuery,
  BusNearbyResult,
  BusPositionsParams,
  BusPositionsQuery,
  BusPositionsResult,
  BusRouteDetailParams,
  BusRouteDetailResult,
  BusStationByIdParams,
  BusStationItem,
  BusStationSearchQuery,
  BusStationSearchResult,
  ErrorResponseSchema,
  Routes,
} from '@repo/api-contract';
import { env } from '../../config/env.js';
import { replyUpstreamError } from '../../lib/reply-upstream-error.js';
import { RATE } from '../../plugins/rate-limit.js';
import { BusService } from './bus.service.js';

// error-handler 플러그인은 statusCode >= 500 을 일괄 500 으로 뭉개므로, 의미가
// 있는 502(업스트림 실패)/503(키 미설정·인증 실패·쿼터 소진)는 라우트가 직접
// 응답한다. typed 라우트는 response schema 에 없는 status 의 send() 를 타입
// 거부하므로 두 코드를 공용 ErrorResponseSchema 로 등록(로컬 중복 정의 금지).
// 응답+진단 로깅은 replyUpstreamError(lib) 단일 구현.

const busRoutes: FastifyPluginAsync = async (app) => {
  const service = new BusService(app.prisma, { serviceKey: env.DATA_GO_KR_API_KEY });
  const typed = app.withTypeProvider<ZodTypeProvider>();

  // 공개 라우트 — 맛집 공개 지도와 동일 정책(비로그인 허용). onRequest 없음. 입력하면 바로 찾는 검색(디바운스 뒤
  // 1콜)이라도 사람 한 명이 분당 60 을 넘기기 어렵다(2026-12-27 — 대부분 서버 정류소 자료에서 끝난다). 서울시 API 로
  // 보태는 길의 검색어 순회도 이 한도와 서비스의 검색 버킷이 막는다(E-1).
  typed.get(Routes.Bus.stationSearch, {
    config: { rateLimit: RATE.transitRealtime },
    schema: {
      tags: ['bus'],
      summary: '서울 버스 정류장 이름·번호 검색 — 서버 정류소 자료 우선, 못 찾으면 서울시 버스 API',
      description:
        'q 는 2~50자(NFC 정규화). 서버 정류소 자료(마스터)에서 먼저 찾는다 — 이름은 공백·문장부호·영문 대소문자를 무시하고, 정류소 번호는 5자리면 정확히·2~4자리면 앞자리로. ' +
        '순서는 번호 일치 → 이름 일치 → 이름이 그렇게 시작 → 이름에 포함 → 번호 앞자리이며, lat·lng 를 함께 주면 번호가 똑같은 정류장만 맨 앞이고 나머지는(서울시 API 로 보탠 결과는 전부) 그 지점에서 가까운 순이다. ' +
        '여기서 찾으면 source=db(서울시 API·하루 한도를 쓰지 않음). 못 찾았거나 자료가 아직 없으면 서울시 버스 API 로 보탠다 — 키워드별 30일 기억·하루 한도, ' +
        'force=true 는 그 기억을 무시하고 재조회하지만 60초 내 재요청은 기억으로 응답한다. 결과는 최대 100건(total 은 절단 전 건수).',
      querystring: BusStationSearchQuery,
      response: {
        200: BusStationSearchResult,
        502: ErrorResponseSchema,
        503: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      const { q, force, lat, lng } = req.query;
      try {
        return await service.searchStations(
          q,
          force,
          lat !== undefined && lng !== undefined ? { lat, lng } : null,
        );
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [502, 503], '버스 정류장 검색 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // 정류장 고유 ID(stId)로 한 곳(2026-12-27) — 즐겨찾기·공유 링크(/bus?stId=)로 연 정류장을 다른 기기에서도
  // 되살린다. 서버 정류소 자료만 보는 로컬 조회라(업스트림 0콜) 주변 조회처럼 별도 한도를 두지 않는다.
  typed.get(Routes.Bus.stationById(':stId'), {
    schema: {
      tags: ['bus'],
      summary: '정류장 고유 ID(stId)로 버스 정류장 한 곳 — 서버 정류소 자료',
      description:
        'stId 는 서울시 정류소 고유 ID(숫자). 서울시 API 를 부르지 않으며, 서버 자료(정류소 마스터·검색으로 받아 둔 정류장)에 없으면 404.',
      params: BusStationByIdParams,
      response: {
        200: BusStationItem,
        404: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      try {
        return await service.getStation(req.params.stId);
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [404], '버스 정류장 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // 좌표 기반 주변 정류장 — 좌표 범위(WGS84 한국)·radius 상한(1000m)은 zod 가
  // 400 으로 거절. 셀 단위 DB 30일 캐시가 지도 자동 조회를 흡수한다.
  typed.get(Routes.Bus.stationsNearby, {
    schema: {
      tags: ['bus'],
      summary: '좌표 기준 주변 버스 정류장 — 로컬 정류소 마스터, 거리순',
      description:
        'lat·lng(WGS84) 필수, radius 50~1000m(기본 500). 업스트림을 호출하지 않으며, 정류소 마스터가 적재되지 않았으면 503.',
      querystring: BusNearbyQuery,
      response: {
        200: BusNearbyResult,
        502: ErrorResponseSchema,
        503: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      try {
        return await service.getNearbyStations(req.query.lat, req.query.lng, req.query.radius);
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [502, 503], '주변 정류장 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // 정류소 실시간 도착정보 — 무캐싱 프록시. params 검증 실패(비숫자·arsId '0')
  // 의 400 은 zod 밸리데이터가 자동 응답 — 기존 파라미터 라우트들과 동일하게
  // response 에 등록하지 않는다.
  typed.get(Routes.Bus.stationArrivals(':arsId'), {
    config: { rateLimit: RATE.transitRealtime },
    schema: {
      tags: ['bus'],
      summary: '정류소 실시간 버스 도착정보 — 서울시 버스 API 프록시, 15초 캐시',
      description:
        'arsId 는 5자리 정류소번호(가상정류장 0 은 400). 업스트림 실패 시 10분 이내 마지막 성공 응답을 stale:true 로 돌려준다.',
      params: BusArrivalsParams,
      response: {
        200: BusArrivalsResult,
        502: ErrorResponseSchema,
        503: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      try {
        return await service.getArrivals(req.params.arsId);
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [502, 503], '버스 도착정보 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // 노선 실시간 버스 위치 — startOrd/endOrd 지정 시 구간(도착정보 staOrd
  // 윈도우), 둘 다 생략 시 노선 전체 차량. 페어 검증은 querystring zod 가 담당.
  typed.get(Routes.Bus.busPositions(':busRouteId'), {
    config: { rateLimit: RATE.transitRealtime },
    schema: {
      tags: ['bus'],
      summary: '노선 실시간 버스 위치 — 서울시 버스 API 프록시, 15초 캐시',
      description:
        'startOrd·endOrd 를 함께 주면 그 정류소 순번 구간의 차량만, 둘 다 생략하면 노선 전체 차량을 돌려준다.',
      params: BusPositionsParams,
      querystring: BusPositionsQuery,
      response: {
        200: BusPositionsResult,
        502: ErrorResponseSchema,
        503: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      try {
        return await service.getPositions(
          req.params.busRouteId,
          req.query.startOrd,
          req.query.endOrd,
        );
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [502, 503], '버스 위치 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });

  // 노선 상세(형상+경유 정류소+기본정보) 합본 — busRouteInfo 3콜을 서버가 한 번에
  // 수집해 DB 30일 캐싱. 비숫자 busRouteId 는 zod 가 400. 502/503 은 직접 응답. 노선 선택 때
  // 한 번 부르는 경로라 분당 60(가짜 id 순회 억제 — '노선 없음'은 서비스가 24시간 네거티브 캐싱).
  typed.get(Routes.Bus.routeDetail(':busRouteId'), {
    config: { rateLimit: RATE.transitRealtime },
    schema: {
      tags: ['bus'],
      summary: '버스 노선 상세(경로 형상·경유 정류소·기본정보) — 서울시 버스 API, DB 30일 캐시',
      description:
        '없는 노선(기본정보 0건)은 502 이고, 같은 id 는 24시간 동안 업스트림을 다시 부르지 않는다.',
      params: BusRouteDetailParams,
      response: {
        200: BusRouteDetailResult,
        502: ErrorResponseSchema,
        503: ErrorResponseSchema,
      },
    },
    handler: async (req, reply) => {
      try {
        return await service.getRouteDetail(req.params.busRouteId);
      } catch (e) {
        const sent = replyUpstreamError(req, reply, e, [502, 503], '버스 노선 상세 조회 실패');
        if (sent) return sent;
        throw e;
      }
    },
  });
};

export default busRoutes;

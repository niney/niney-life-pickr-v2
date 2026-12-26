import fp from 'fastify-plugin';
import { env } from '../config/env.js';
import { AirQualityService } from '../modules/air-quality/air-quality.service.js';

// 에어코리아 대기정보 서비스를 app 전역 singleton 으로 decorate — 대기 라우트와 등산 오늘의 조건(가까운 측정소·예보)이 같은
// 캐시·in-flight·일일 쿼터·실패 쿨다운을 공유한다(날씨 plugins/weather.ts 와 같은 까닭, C-5). DB 를 쓰지 않는다.
export default fp(
  async (app) => {
    const airQuality = new AirQualityService({ serviceKey: env.DATA_GO_KR_API_KEY });
    app.decorate('airQuality', airQuality);
    // 기동 미리 받기(공용 '전국' 측정값·측정소 목록) — 재시작이 비운 캐시를 사용자 요청 전에 긴 예산으로 채운다. 포트를 열 때만
    // (onListen — inject 시험·export:openapi 처럼 ready 만 하는 스크립트는 업스트림을 부르지 않는다). 기다리지 않는다.
    app.addHook('onListen', async () => {
      void airQuality.warmUp().then((results) => {
        for (const r of results) {
          if (r.ok) app.log.info(r, '[air] 기동 미리 받기');
          else app.log.warn(r, '[air] 기동 미리 받기 실패');
        }
      });
    });
  },
  { name: 'air-quality' },
);

declare module 'fastify' {
  interface FastifyInstance {
    airQuality: AirQualityService;
  }
}

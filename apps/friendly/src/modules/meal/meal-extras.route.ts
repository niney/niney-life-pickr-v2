import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  MEAL_EXTRAS_BATCH_MAX,
  MealExtrasBatchInput,
  MealExtrasBatchResult,
  MealExtrasPendingQuery,
  MealExtrasPendingResult,
  Routes,
} from '@repo/api-contract';
import { MealExtrasService } from './meal-extras.service.js';

// 지난 기록에 한꺼번에 답하기(2026-12-25) — 로그인 사용자 본인 것만. 영양 탭이 '기록상 부족'을 단정하지 않을 때, 곁들인 것을 다
// 모르는 지난날을 모아 반찬·우유·과일 '없음'을 한 번에 남긴다. /meals/:id 보다 정적 경로가 먼저 잡힌다.

const kstToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });

const mealExtrasRoutes: FastifyPluginAsync = async (app) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const extras = new MealExtrasService(app.prisma);

  typed.get(Routes.Meal.extrasPending, {
    onRequest: [app.authenticate],
    schema: {
      tags: ['meal'],
      summary: '같이 먹은 것 답할 날 — 최근 기간에서 반찬·우유·과일을 다 모르는 지난날',
      description:
        '영양소 점검과 같은 셈이다 — 최근 days 일(오늘까지, 7~28) 가운데 평균에 넣은 날(analyzedDays), 그중 반찬·우유·과일까지 ' +
        '아는 날(extrasKnownDays), 기록이 적어도 부족을 단정하려면 알아야 하는 날(neededDays, 평균에 넣은 날의 70%). days 는 ' +
        '평균에 넣은 지난날(오늘 빼고) 가운데 곁들인 것을 다 모르는 날이고 최근 날부터다. 날마다 반찬을 모르는 끼니(밥·국·찌개를 ' +
        '손으로 적은 끼니)와 모르는 우유·과일, 그 답을 남길 기록(dayEntryId — 그날 마지막 끼니)을 준다.',
      security: [{ bearerAuth: [] }],
      querystring: MealExtrasPendingQuery,
      response: { 200: MealExtrasPendingResult },
    },
    handler: async (req) => extras.pending(req.user.userId, kstToday(), req.query.days),
  });

  typed.post(Routes.Meal.extrasBatch, {
    onRequest: [app.authenticate],
    schema: {
      tags: ['meal'],
      summary: "같이 먹은 것 '없음' 답을 여러 기록에 한 번에 — 남기기(set)·빼기(clear)",
      description:
        `set·clear 각각 한 번에 최대 ${MEAL_EXTRAS_BATCH_MAX}개 기록. clear 를 먼저 빼고 set 을 더한다. 우유·과일은 하루에 한 번 ` +
        '묻는 것이라 그날 아무 기록에 남겨도 같다. 그 종류의 음식이 든 기록에는 답이 남지 않고(기록 수정과 같은 규칙), 내 기록이 ' +
        '아닌 id 는 건너뛴다. 둘 다 비면 400. 이번에 새로 남은 답(added)을 돌려준다 — 되돌리기는 그 목록을 clear 로 보낸다.',
      security: [{ bearerAuth: [] }],
      body: MealExtrasBatchInput,
      response: { 200: MealExtrasBatchResult },
    },
    handler: async (req) => {
      if (!req.body.set?.length && !req.body.clear?.length) throw app.httpErrors.badRequest('바꿀 답이 없습니다.');
      return extras.batch(req.user.userId, req.body);
    },
  });
};

export default mealExtrasRoutes;

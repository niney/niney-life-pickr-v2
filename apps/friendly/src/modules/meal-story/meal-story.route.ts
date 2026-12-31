import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  MealRecipeParts,
  MealStory,
  MealStoryFoodBody,
  MealStoryFoodResult,
  MealStoryImageParams,
  MealStoryListResult,
  MealStorySlugParams,
  Routes,
} from '@repo/api-contract';
import { RATE } from '../../plugins/rate-limit.js';
import { OPTIONAL_BEARER } from '../../plugins/swagger.js';
import { mealPantry, mealRecipePartsOf } from './meal-pantry.js';
import { mealStoryStore } from './meal-story.instance.js';
import { MealStoryFoodError, ensureBalanceFood, ensureMealStoryFood, mealStoryFoodIds } from './meal-story.service.js';

// 건강식단 스토리 — 누구나 보는 손수 만든 콘텐츠. 원고는 서버 파일(content/meal-stories)이라 쓰기 API 는 없고,
// [이 레시피로 기록]만 로그인해 레시피를 카탈로그 음식으로 맞춘다. 초안은 관리자에게만 보인다.

const IMAGE_TYPE: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const mealStoryRoutes: FastifyPluginAsync = async (app) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const store = mealStoryStore(app.log);
  const isAdmin = async (req: FastifyRequest): Promise<boolean> =>
    (await app.resolveOptionalUser(req))?.role === 'ADMIN';

  typed.get(Routes.MealStory.list, {
    config: { rateLimit: RATE.mealStoryRead },
    schema: {
      tags: ['meal-story'],
      summary: '건강식단 스토리 목록 — 게시한 것, 게시일 최근 순',
      description: '선택 인증 — 관리자면 초안(status draft)도 함께 준다.',
      security: OPTIONAL_BEARER,
      response: { 200: MealStoryListResult },
    },
    handler: async (req) => {
      const items = await store.list({ includeDrafts: await isAdmin(req) });
      const foods = await mealStoryFoodIds(
        app.prisma,
        items.filter((s) => s.story.recipe).map((s) => s.script.slug),
      );
      return {
        items: items.map((s) => {
          const f = foods.get(s.script.slug);
          return { ...s.listItem, recipeFoodId: f?.recipe ?? null, swapFoodIds: f?.swaps ?? [] };
        }),
      };
    },
  });

  typed.get(Routes.MealStory.detail(':slug'), {
    config: { rateLimit: RATE.mealStoryRead },
    schema: {
      tags: ['meal-story'],
      summary: '건강식단 스토리 한 편 — 장면·레시피·출처(숫자는 서버가 계산한 값)',
      description:
        '선택 인증 — 초안은 관리자만, 없거나 볼 수 없으면 404. 장면 숫자(figure)는 섭취기준·식약처 식품 표준데이터·레시피 ' +
        '합계로 서버가 계산하고, 내 기록 값(figure.my)은 value 가 null 이라 화면이 /meals/stats/nutrients 로 채운다.',
      security: OPTIONAL_BEARER,
      params: MealStorySlugParams,
      response: { 200: MealStory },
    },
    handler: async (req) => {
      const loaded = await store.get(req.params.slug, { includeDrafts: await isAdmin(req) });
      if (!loaded) throw app.httpErrors.notFound('스토리를 찾을 수 없습니다');
      return loaded.story;
    },
  });

  typed.get(Routes.MealStory.recipe(':slug'), {
    config: { rateLimit: RATE.mealStoryRead },
    schema: {
      tags: ['meal-story'],
      summary: '건강식단 레시피의 재료 — 재료마다의 1인분 값, 대신 넣을 수 있는 것, 더 넣을 흔한 재료',
      description:
        '선택 인증 — 초안은 관리자만. 기록 화면이 재료를 펼쳐 놓고 안 넣은 것·바꾼 것을 고르게 한다. 고른 것은 식단 기록 항목의 ' +
        'recipe({slug, removed, swaps, added})로 보내고 값은 서버가 센다. added 는 pantry 의 id 와 양(small·normal·large)이고, 목록에 없는 재료는 id 를 null 로 이름만 보낸다(값은 세지 않는다). 그 편을 볼 수 없거나 레시피가 없으면 404.',
      security: OPTIONAL_BEARER,
      params: MealStorySlugParams,
      response: { 200: MealRecipeParts },
    },
    handler: async (req) => {
      const loaded = await store.get(req.params.slug, { includeDrafts: await isAdmin(req) });
      const parts = loaded ? mealRecipePartsOf(loaded, await mealPantry(app.log)) : null;
      if (!parts) throw app.httpErrors.notFound('레시피를 찾을 수 없습니다');
      return parts;
    },
  });

  typed.get(Routes.MealStory.image(':slug', ':file'), {
    config: { rateLimit: RATE.mealStoryImage },
    schema: {
      tags: ['meal-story'],
      summary: '건강식단 스토리 사진',
      description: '인증 없음(<img> 가 바로 부른다). ?v=(수정 시각)가 붙은 주소는 1년 캐시, 없으면 1시간.',
      params: MealStoryImageParams,
    },
    handler: async (req, reply) => {
      const { slug, file } = req.params;
      const path = await store.imagePath(slug, file);
      const type = IMAGE_TYPE[extname(file).toLowerCase()];
      if (!path || !type) throw app.httpErrors.notFound('사진을 찾을 수 없습니다');
      const versioned = typeof (req.query as { v?: unknown }).v === 'string';
      return reply
        .type(type)
        .header('cache-control', versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600')
        .send(createReadStream(path));
    },
  });

  typed.post(Routes.MealStory.food(':slug'), {
    onRequest: [app.authenticate],
    schema: {
      tags: ['meal-story'],
      summary: '건강식단 기록 — 스토리의 레시피나 저울 음식을 카탈로그에 맞추고 그 id를 준다',
      description:
        '처음 부르면 음식(source manual)을 만들고, 원고 숫자가 바뀌었으면 고친다. 새 기록 화면이 이 foodId 로 항목을 ' +
        '채운다. 레시피 조합은 swap에 combos 키를, 단백질 저울은 balance에 음식 id를 준다. 저울은 1인분 무게(servingG)도 반환한다. ' +
        '해당 레시피나 저울 음식이 없으면 404.',
      security: [{ bearerAuth: [] }],
      params: MealStorySlugParams,
      body: MealStoryFoodBody,
      response: { 200: MealStoryFoodResult },
    },
    handler: async (req) => {
      const loaded = await store.get(req.params.slug, { includeDrafts: req.user.role === 'ADMIN' });
      if (!loaded) throw app.httpErrors.notFound('스토리를 찾을 수 없습니다');
      try {
        if (req.body && 'balance' in req.body) return await ensureBalanceFood(app.prisma, loaded, req.body.balance);
        return await ensureMealStoryFood(app.prisma, loaded, req.body?.swap);
      } catch (e) {
        if (!(e instanceof MealStoryFoodError)) throw e;
        if (e.code === 'name_taken') throw app.httpErrors.conflict(e.message);
        throw app.httpErrors.notFound(e.message);
      }
    },
  });
};

export default mealStoryRoutes;

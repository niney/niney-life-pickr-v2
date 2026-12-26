import Fastify from 'fastify';
import { validatorCompiler } from 'fastify-type-provider-zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import errorHandler, { schemaMessageOnly } from './plugins/error-handler.js';

// 공통 에러 본문 { statusCode, error, message } — 외부 사용 가이드(docs/api/README.md)의 계약.
// 레이트리밋 429 는 Error 가 아닌 평객체로 던져져 error 가 빠지던 회귀를 막는다.

describe('error-handler 본문', () => {
  const build = async (thrown: unknown) => {
    const app = Fastify({ logger: false });
    await app.register(errorHandler);
    app.get('/x', async () => {
      throw thrown;
    });
    return app;
  };

  it('레이트리밋 평객체 — error 문자열 유지', async () => {
    const app = await build({ statusCode: 429, error: 'Too Many Requests', message: '요청이 너무 많습니다. 60초 후 다시 시도해 주세요.' });
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: '요청이 너무 많습니다. 60초 후 다시 시도해 주세요.',
    });
  });

  it('Error 계열 4xx — error 는 예외 이름', async () => {
    const app = await build(Object.assign(new Error('없음'), { statusCode: 404, name: 'NotFoundError' }));
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.json()).toEqual({ statusCode: 404, error: 'NotFoundError', message: '없음' });
  });
});

// 라우트 스키마 검증(400) 문구 — 기본은 Fastify 형식(위치 + 문구, 틀린 규칙 모두). 화면에 그대로 뜨는 라우트(가입·로그인)만
// schemaErrorFormatter: schemaMessageOnly 를 골라 스키마 문구 하나를 낸다(2026-12-27).
describe('라우트 스키마 검증 문구', () => {
  const Body = z.object({
    name: z.string().min(2, '이름은 2자 이상이어야 해요'),
    age: z.number({ message: '나이는 숫자로 보내 주세요' }),
  });
  const build = async () => {
    const app = Fastify({ logger: false });
    app.setValidatorCompiler(validatorCompiler);
    await app.register(errorHandler);
    app.post('/plain', { schema: { body: Body } }, async () => ({ ok: true }));
    app.post('/message-only', { schema: { body: Body }, schemaErrorFormatter: schemaMessageOnly }, async () => ({ ok: true }));
    return app;
  };

  it('고르지 않은 라우트는 그대로 — 위치를 붙여 틀린 규칙을 모두 잇는다', async () => {
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/plain', payload: { name: 'a', age: 'x' } });
    expect(res.json()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'body/name 이름은 2자 이상이어야 해요, body/age 나이는 숫자로 보내 주세요',
    });
  });

  it('schemaMessageOnly 를 고른 라우트는 첫 문구 하나만', async () => {
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/message-only', payload: { name: 'a', age: 'x' } });
    expect(res.json()).toEqual({ statusCode: 400, error: 'Bad Request', message: '이름은 2자 이상이어야 해요' });
    const ok = await app.inject({ method: 'POST', url: '/message-only', payload: { name: '가나', age: 3 } });
    expect(ok.json()).toEqual({ ok: true });
  });
});

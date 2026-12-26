import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { AuthService } from './auth.service.js';

describe('auth routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  // 오류 문구는 웹 로그인 화면(ErrorBanner)·앱(Alert)에 그대로 보인다 — 한국어(2026-12-27, 예전엔 영어 원문).
  describe('오류 문구', () => {
    const register = (email: string, password = 'password123') =>
      app.inject({ method: 'POST', url: '/api/v1/auth/register', payload: { email, password } });
    const login = (email: string, password: string) =>
      app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });

    it('이미 가입된 이메일로 가입하면 409 — 이미 가입된 이메일이에요', async () => {
      const email = `dup-${randomUUID()}@test.local`;
      expect((await register(email)).statusCode).toBe(201);

      const again = await register(email);
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ statusCode: 409, message: '이미 가입된 이메일이에요' });
    });

    it('비밀번호가 틀려도 없는 이메일이어도 401 — 같은 문구(어느 쪽인지 드러내지 않는다)', async () => {
      const email = `login-${randomUUID()}@test.local`;
      expect((await register(email)).statusCode).toBe(201);

      const wrong = await login(email, 'wrong-password');
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json()).toMatchObject({ statusCode: 401, message: '이메일 또는 비밀번호가 맞지 않아요' });

      const unknown = await login(`none-${randomUUID()}@test.local`, 'password123');
      expect(unknown.statusCode).toBe(401);
      expect(unknown.json()).toMatchObject({ statusCode: 401, message: '이메일 또는 비밀번호가 맞지 않아요' });

      expect((await login(email, 'password123')).statusCode).toBe(200);
    });

    it('없는 계정을 찾으면 404 — 계정을 찾을 수 없어요', async () => {
      // /auth/me 는 authenticate 가 사용자 행을 먼저 확인해 401 로 막는다 — 확인 뒤 지워진 경합에서만 닿는 서비스 경로를 직접 본다.
      const service = new AuthService(app.prisma);
      await expect(service.getById(`missing-${randomUUID()}`)).rejects.toMatchObject({
        statusCode: 404,
        message: '계정을 찾을 수 없어요',
      });
    });

    // 입력 검증(400) — 스키마(@repo/api-contract auth)에 적은 문구 하나만, 위치('body/password')·영어 원문 없이(2026-12-27, 예전엔
    // 'body/password String must contain at least 8 character(s)' 가 화면에 그대로 떴다).
    const badRequest = (message: string) => ({ statusCode: 400, error: 'Bad Request', message });
    const post = (url: string, payload?: Record<string, unknown>) =>
      app.inject({ method: 'POST', url, ...(payload ? { payload } : {}) });

    it('가입 — 비밀번호가 8자보다 짧거나 100자를 넘으면 400, 그 규칙의 문구', async () => {
      const email = `pw-${randomUUID()}@test.local`;
      const short = await register(email, 'short12');
      expect(short.statusCode).toBe(400);
      expect(short.json()).toEqual(badRequest('비밀번호는 8자 이상이어야 해요'));
      expect((await register(email, 'a'.repeat(101))).json()).toEqual(badRequest('비밀번호는 100자까지만 쓸 수 있어요'));
      // 막혔으니 가입되지 않았다 — 같은 이메일로 바르게 가입하면 된다.
      expect((await register(email, 'password123')).statusCode).toBe(201);
    });

    it('이메일 형식이 틀리면 가입·로그인 모두 400 — 빈 칸도 같은 문구', async () => {
      expect((await register('not-an-email')).json()).toEqual(badRequest('이메일 주소를 확인해 주세요'));
      expect((await login('not-an-email', 'password123')).json()).toEqual(badRequest('이메일 주소를 확인해 주세요'));
      expect((await login('', 'password123')).json()).toEqual(badRequest('이메일 주소를 확인해 주세요'));
    });

    it('로그인 — 비밀번호가 비었으면 400 비밀번호를 입력해 주세요', async () => {
      const res = await login(`empty-${randomUUID()}@test.local`, '');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual(badRequest('비밀번호를 입력해 주세요'));
    });

    it('여러 칸이 틀렸으면 첫 문구 하나만 — 이메일부터', async () => {
      expect((await register('x', '1')).json()).toEqual(badRequest('이메일 주소를 확인해 주세요'));
    });

    it('칸이 빠졌거나 본문이 없어도 한국어 — 화면에서는 나지 않는 요청', async () => {
      expect((await post('/api/v1/auth/register', {})).json()).toEqual(badRequest('이메일 주소를 입력해 주세요'));
      expect((await post('/api/v1/auth/login', { email: 'a@test.local' })).json()).toEqual(badRequest('비밀번호를 입력해 주세요'));
      expect((await post('/api/v1/auth/login', { email: 'a@test.local', password: 1234 })).json()).toEqual(
        badRequest('비밀번호를 입력해 주세요'),
      );
      expect((await post('/api/v1/auth/register')).json()).toEqual(badRequest('이메일과 비밀번호를 입력해 주세요'));
    });
  });

  // 로그인 확인(plugins/jwt) 문구 — 화면(웹 ErrorBanner·토스트, 앱 Alert)에 그대로 뜬다. 한국어(2026-12-27, 예전엔 'Invalid or missing
  // token'·'Session expired'·'Admin role required'). 웹·앱은 문구가 아니라 상태 코드로 가른다.
  describe('로그인 확인 문구', () => {
    const me = (token?: string) =>
      app.inject({ method: 'GET', url: '/api/v1/auth/me', ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) });
    const signUp = async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: `jwt-${randomUUID()}@test.local`, password: 'password123' },
      });
      return res.json<{ token: string }>().token;
    };

    it('토큰이 없거나 위조면 401 로그인이 필요해요', async () => {
      for (const res of [await me(), await me('not-a-jwt')]) {
        expect(res.statusCode).toBe(401);
        expect(res.json()).toEqual({ statusCode: 401, error: 'UnauthorizedError', message: '로그인이 필요해요' });
      }
    });

    it('로그아웃한 뒤의 토큰은 401 로그인이 만료됐어요. 다시 로그인해 주세요', async () => {
      const token = await signUp();
      expect((await me(token)).statusCode).toBe(200);
      const logout = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { authorization: `Bearer ${token}` } });
      expect(logout.statusCode).toBe(204);

      const res = await me(token);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({
        statusCode: 401,
        error: 'UnauthorizedError',
        message: '로그인이 만료됐어요. 다시 로그인해 주세요',
      });
    });

    it('회원 토큰으로 어드민 API 는 403 관리자만 쓸 수 있어요', async () => {
      const token = await signUp();
      const res = await app.inject({ method: 'GET', url: '/api/v1/admin/users', headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ statusCode: 403, error: 'ForbiddenError', message: '관리자만 쓸 수 있어요' });
    });
  });
});

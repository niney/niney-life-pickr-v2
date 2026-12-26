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
  });
});

import fp from 'fastify-plugin';
import type { FastifyError, FastifySchemaValidationError } from 'fastify';
import { ZodError } from 'zod';
import { isDev } from '../config/env.js';

/**
 * 라우트 스키마 검증 문구를 스키마에 적은 문구 하나로 — 화면에 그대로 뜨는 라우트가 라우트 옵션 schemaErrorFormatter 로 골라
 * 쓴다(가입·로그인: 웹 ErrorBanner·앱 Alert, 문구는 @repo/api-contract auth 스키마). Fastify 기본 형식은 위치를 붙여 틀린
 * 규칙을 모두 잇는다('body/password String must contain at least 8 character(s)') — 고르지 않은 라우트는 그대로다(2026-12-27).
 * 여러 규칙이 틀렸으면 첫 문구만(필드 순서대로 하나씩 고치게).
 */
export const schemaMessageOnly = (errors: FastifySchemaValidationError[]): Error =>
  new Error(errors[0]?.message || '입력한 값을 확인해 주세요');

export default fp(async (app) => {
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        details: error.flatten().fieldErrors,
      });
    }

    if (error.validation) {
      return reply.status(400).send({
        statusCode: 400,
        error: 'Bad Request',
        message: error.message,
      });
    }

    if (error.statusCode && error.statusCode < 500) {
      // 레이트리밋(errorResponseBuilder)은 Error 가 아닌 { statusCode, error, message } 평객체를 던져
      // name 이 없다 — 그 경우 객체의 error 문자열을 쓴다(없으면 429 본문에서 error 가 빠졌다).
      const label = (error as { error?: unknown }).error;
      return reply.status(error.statusCode).send({
        statusCode: error.statusCode,
        error: error.name ?? (typeof label === 'string' ? label : 'Error'),
        message: error.message,
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      statusCode: 500,
      error: 'Internal Server Error',
      message: isDev ? error.message : 'Something went wrong',
    });
  });
});

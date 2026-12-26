import { z } from 'zod';
import { UserSchema } from './user.js';

// 가입·로그인 입력 검증 문구 — 웹 로그인 화면(ErrorBanner)·앱(Alert)에 그대로 뜬다. 규칙마다 한국어로 적고, 서버(friendly auth
// 라우트의 schemaErrorFormatter)는 위치('body/password')를 붙이지 않고 첫 문구 하나만 낸다(2026-12-27, 예전엔 'body/password String
// must contain at least 8 character(s)' 같은 영어 원문). 문구는 오류 메시지일 뿐 OpenAPI 스키마에는 실리지 않는다. 웹·앱은 이
// 파일을 타입으로만 쓴다(값을 import 하지 않는다 — 첫 로드에 zod 가 실리지 않게).
// message 하나로 빠짐(undefined)과 타입 틀림을 함께 덮는다. 빈 칸('')은 빠짐이 아니라 형식·길이 규칙에 걸린다.
const Email = z
  .string({ message: '이메일 주소를 입력해 주세요' })
  .email('이메일 주소를 확인해 주세요')
  .max(254, '이메일 주소가 너무 길어요');
// 본문이 객체가 아닐 때(비었거나 JSON 이 아님) — 화면에서는 나지 않는다.
const BODY = { message: '이메일과 비밀번호를 입력해 주세요' };

export const RegisterInput = z.object(
  {
    email: Email,
    password: z
      .string({ message: '비밀번호를 입력해 주세요' })
      .min(8, '비밀번호는 8자 이상이어야 해요')
      .max(100, '비밀번호는 100자까지만 쓸 수 있어요'),
  },
  BODY,
);
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.object(
  {
    email: Email,
    password: z.string({ message: '비밀번호를 입력해 주세요' }).min(1, '비밀번호를 입력해 주세요'),
  },
  BODY,
);
export type LoginInput = z.infer<typeof LoginInput>;

export const AuthResponse = z.object({
  token: z.string(),
  user: UserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponse>;

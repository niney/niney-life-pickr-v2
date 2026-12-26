import { ApiError } from '@repo/shared';

// 버스 조회 실패를 화면 한 줄로(2026-12-27). 503 은 서버가 까닭을 사람 말로 실어 보낸다 — 하루 한도 소진('내일 다시')·
// 서울시 API 가 응답하지 않아 잠시 멈춤('N초 뒤 다시')·키 미설정(bus.service). 그 문구를 그대로 보이고, 502(서울시 API
// 장애)·429(요청이 너무 잦음)는 여기서 정한 말로. 그 밖(네트워크 끊김 등)은 null — 호출부가 기본 문구만 쓴다.
// 도착정보는 30초마다 다시 받으니 502 를 '복구되면 자동으로'라고 알리고, 검색은 다시 찾아 달라고 한다.
export const busErrorText = (error: unknown, kind: 'search' | 'arrivals'): string | null => {
  if (!(error instanceof ApiError)) return null;
  if (error.statusCode === 503 && error.message) return error.message;
  if (error.statusCode === 502) {
    return kind === 'arrivals'
      ? '서울시 버스 API 장애입니다. 복구되면 자동으로 다시 표시됩니다.'
      : '서울시 버스 API 가 잠시 응답하지 않아요. 조금 뒤 다시 찾아 주세요.';
  }
  if (error.statusCode === 429) return '요청이 너무 잦아요. 잠시 뒤 다시 시도해 주세요.';
  return null;
};

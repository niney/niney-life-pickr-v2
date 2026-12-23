import { useSchemaDatabase, type IsolatedDatabase } from './schema-db.js';

export type { IsolatedDatabase } from './schema-db.js';

// 모든 테이블이 빈 격리 SQLite 를 만들고 process.env.DATABASE_URL 을 그 파일로 바꾼다. 이후 build 되는 앱의
// PrismaClient(plugins/prisma.ts 의 `new PrismaClient()`)가 이 빈 DB 에 붙는다.
//
// 왜 필요한가: 한 실행의 테스트 파일들은 기본 DB(global-db.ts) 하나를 공유하는데,
// 랭킹·글로벌 메뉴처럼 "테이블 전역"을 집계·페이지네이션하는 기능은 다른 파일이
// 남긴 행이 시드를 밀어내(페이지 컷오프) 결과가 비결정적이 된다. 이 헬퍼로
// 해당 describe 만 빈 DB 에 격리하면 시드만 남아 결정적으로 검증된다.
//
// 안전성: vitest.config.ts 의 fileParallelism:false 로 파일이 직렬 실행되고,
// 스왑/원복을 같은 describe 의 beforeAll/afterAll 로 감싸므로 전역 process.env
// 변경이 다른 테스트와 경합하지 않는다.
//
// 예전에는 dev.db 를 통째로 복사해 행을 비웠다 — 스키마가 dev.db 를 따라가, 새 마이그레이션을 dev.db 에 적용하지 않으면
// 관계없는 테스트가 깨졌다(2026-12-23). 지금은 useSchemaDatabase 와 같은 빈 원본을 복사한다.
export async function useIsolatedDatabase(): Promise<IsolatedDatabase> {
  return useSchemaDatabase();
}

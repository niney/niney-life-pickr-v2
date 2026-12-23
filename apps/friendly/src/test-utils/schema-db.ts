import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface IsolatedDatabase {
  /** 격리 DB 의 file: URL. 이미 process.env.DATABASE_URL 에 설정돼 있다. */
  url: string;
  /** process.env.DATABASE_URL 원복 + 임시 파일 삭제. afterAll 에서 호출한다. */
  restore: () => void;
}

// url 이 가리키는 빈 SQLite 에 현재 스키마(prisma/schema.prisma)를 만든다. 실행마다 한 번만 부른다(global-db.ts) —
// 나머지는 그 결과를 복사한다.
export function pushSchema(url: string): void {
  const schema = resolve(dirname(fileURLToPath(import.meta.url)), '../../prisma/schema.prisma');
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  execFileSync(process.execPath, [cli, 'db', 'push', '--schema', schema, '--skip-generate'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
    timeout: 30_000,
  });
}

/** 현재 스키마로 만든 빈 DB 의 원본 — 경로는 vitest.config.ts 가 정하고 global-db.ts 가 만든다. */
export function emptyDatabasePath(): string {
  const path = process.env.TEST_EMPTY_DB_PATH;
  if (!path) throw new Error('빈 테스트 DB 의 경로가 없습니다. vitest.config.ts 의 TEST_EMPTY_DB_PATH 를 확인하세요.');
  return path;
}

// 현재 스키마로 된 빈 임시 DB 를 만들고 process.env.DATABASE_URL 을 그리로 돌린다. 실행 처음에 만들어 둔 빈 원본을
// 복사하므로 개발 DB(dev.db)도 운영 DB 도 읽지 않는다.
export function useSchemaDatabase(): IsolatedDatabase {
  const template = emptyDatabasePath();
  if (!existsSync(template)) throw new Error(`빈 테스트 DB 가 없습니다: ${template}`);
  const folder = mkdtempSync(join(tmpdir(), 'friendly-schema-test-'));
  const file = join(folder, 'test.db');
  try {
    copyFileSync(template, file);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  const url = `file:${file.replace(/\\/g, '/')}`;
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  return {
    url,
    restore: () => {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

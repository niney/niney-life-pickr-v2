import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, sep } from 'node:path';
import { emptyDatabasePath, pushSchema } from './schema-db.js';

// vitest globalSetup — 실행마다 현재 스키마로 빈 기본 DB 를 하나 만들고 끝나면 지운다.
// 경로는 vitest.config.ts 가 정해 process.env.DATABASE_URL 에 넣어 둔다(워커가 물려받는다). 스키마를 만드는 일은 1초쯤
// 걸려 한 번만 하고, 따로 격리하는 테스트(schema-db.ts·temp-db.ts)는 여기서 떠 둔 빈 원본을 복사해 쓴다.
// 임시 폴더 밖을 가리키면 테스트를 시작하지 않는다 — 실데이터가 든 DB 에 쓰는 것보다 멈추는 편이 낫다.
export default function setup(): () => void {
  const url = process.env.DATABASE_URL ?? '';
  const file = resolve(url.replace(/^file:/, ''));
  if (!url.startsWith('file:') || !file.startsWith(resolve(tmpdir()) + sep)) {
    throw new Error('테스트 DB 가 임시 폴더 밖을 가리킵니다. vitest.config.ts 의 DATABASE_URL 설정을 확인하세요.');
  }
  const folder = dirname(file);
  const remove = () => rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  try {
    pushSchema(url);
    // 아직 아무도 쓰지 않은 지금 떠 둔다 — 기본 DB 에는 곧 여러 테스트의 행이 섞인다.
    copyFileSync(file, emptyDatabasePath());
  } catch (error) {
    remove();
    throw error;
  }
  return remove;
}

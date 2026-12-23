import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// 테스트는 .env 의 DATABASE_URL(평소 쓰는 prod.db)을 절대 쓰지 않는다 — 공유 DB 에 시드하고 지우는 테스트가
// 있고, ai.test.ts 는 LLM 제공자 설정을 통째로 비운다. 실행마다 임시 파일을 정해 두면
// src/test-utils/global-db.ts 가 현재 스키마로 만들고 끝나면 지운다. 아래 .env 적재는 이미 있는 값을 덮지
// 않으므로 이 줄이 먼저여야 한다. 셸에서 준 DATABASE_URL 도 무시한다.
const testFolder = join(tmpdir(), `friendly-test-${randomUUID()}`);
process.env.DATABASE_URL = `file:${join(testFolder, 'test.db').replace(/\\/g, '/')}`;
// 같은 스키마의 빈 원본 — 따로 격리하는 테스트가 복사해 쓴다(src/test-utils/schema-db.ts).
process.env.TEST_EMPTY_DB_PATH = join(testFolder, 'empty.db');

// Load .env into process.env for tests. tsx watch uses --env-file at runtime,
// but vitest invokes node directly so we need to populate env ourselves.
// Existing values are not overwritten — caller can shadow via shell env.
const __dirname = dirname(fileURLToPath(import.meta.url));
try {
  const content = readFileSync(resolve(__dirname, '.env'), 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    process.env[key] = value;
  }
} catch {
  // Tests that don't need env will still run; ones that do will fail loudly.
}

export default defineConfig({
  resolve: {
    // The codebase uses ESM-style `.js` imports (per moduleResolution: Bundler
    // with verbatimModuleSyntax). Tell the resolver to try `.ts` first when
    // it sees a `.js` import, so test runs can find the actual sources.
    extensionAlias: { '.js': ['.ts', '.js'] },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globalSetup: ['src/test-utils/global-db.ts'],
    // 한 실행의 파일들이 기본 DB 하나를 공유하기 때문에 파일 병렬 실행은 안전하지 않다 — 한 테스트가
    // restaurant.deleteMany 로 cascade 삭제 중일 때 다른 파일의 read 가
    // 중간 상태를 잡아 "Field review is required ... got null" 같은 오류가
    // 단속적으로 발생한다. 격리된 DB 인스턴스를 따로 안 쓰는 한 직렬화가
    // 가장 단순하고 안정적인 보호선.
    fileParallelism: false,
    // 준비 훅에서 앱 전체를 띄우는 파일이 많다 — 파일 캐시가 차가운 전체 실행에서 기본 한도 10초를 넘기지 않게
    // 훅 한도만 넉넉히 둔다.
    hookTimeout: 60_000,
    server: {
      // Inline workspace packages so the extensionAlias above also applies
      // to imports inside @repo/*. Otherwise their `*.js` re-exports stay
      // unresolved and namespace imports come back undefined.
      // @fastify/autoload uses dynamic import to load plugins/routes at
      // runtime — without inlining it goes through Node's resolver which
      // doesn't know about extensionAlias, so `import './foo.js'` fails to
      // resolve `foo.ts`. Inlining routes those imports through Vite's
      // pipeline.
      deps: { inline: [/^@repo\//, '@fastify/autoload'] },
    },
  },
});

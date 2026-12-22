import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BRAND_FOODS_FILE, MenuServingResolver, type BrandFoodFile } from './brand-food.js';

// 프랜차이즈 제공 영양정보(build:brand-foods 가 만든 파일)를 처음 쓸 때 한 번 읽는다. 작업 폴더는 apps/friendly(지오코딩 캐시와
// 같은 전제). 파일이 없거나 깨졌으면 업체 값 없이 돈다 — 조각 규칙은 파일 없이도 쓴다.
let loaded: MenuServingResolver | null = null;

export const readBrandFoods = (path = resolve(process.cwd(), BRAND_FOODS_FILE)): BrandFoodFile =>
  JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as BrandFoodFile;

export const getMenuServingResolver = (): MenuServingResolver => {
  if (loaded) return loaded;
  try {
    loaded = new MenuServingResolver(readBrandFoods());
  } catch (e) {
    console.warn(`[brand-food] ${BRAND_FOODS_FILE} 을 읽지 못해 업체 값 없이 돕니다: ${e instanceof Error ? e.message : String(e)}`);
    loaded = new MenuServingResolver({ brands: [] });
  }
  return loaded;
};

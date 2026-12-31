-- 건강식단 레시피로 적은 항목에서 실제로 뺀 재료·바꾼 재료와 그대로의 1인분 값(JSON). 기존 행은 null = 레시피 그대로.
ALTER TABLE "meal_items" ADD COLUMN "recipeJson" TEXT;

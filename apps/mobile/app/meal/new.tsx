import { Stack, useLocalSearchParams } from 'expo-router';
import { FrequentMealItem, type FrequentMealItemType, type MealSlotType } from '@repo/api-contract';
import { useTheme } from '@repo/shared';
import { MEAL_SLOTS, toLocalDateKey } from '@repo/utils';
import { MealEntryEditor } from '~/components/meal/MealEntryEditor';

// 새 식단 기록 — 화면 파일은 껍데기만, 로직은 src/components/meal/MealEntryEditor.
const parseQuick = (value: string | undefined): FrequentMealItemType | undefined => {
  if (!value) return undefined;
  try {
    return FrequentMealItem.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
};

export default function NewMealScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{
    slot?: string | string[];
    date?: string | string[];
    placeId?: string | string[];
    placeName?: string | string[];
    quick?: string | string[];
  }>();
  const slotValue = Array.isArray(params.slot) ? params.slot[0] : params.slot;
  const initialSlot = (MEAL_SLOTS as readonly string[]).includes(slotValue ?? '')
    ? (slotValue as MealSlotType)
    : undefined;
  // 지난날의 빈 끼니를 채우러 온 길(홈의 어제 묻기·'빠진 날 정리')만 날짜를 싣는다. 앞으로 올 날은 받지 않는다.
  const dateValue = Array.isArray(params.date) ? params.date[0] : params.date;
  const initialDate =
    dateValue && /^\d{4}-\d{2}-\d{2}$/.test(dateValue) && dateValue <= toLocalDateKey(new Date())
      ? dateValue
      : undefined;
  // 맛집 상세의 '여기서 먹었어요' — 그 식당을 채워 연다. 남아 있던 기록을 어떻게 할지는 입력 화면이 정한다.
  const placeId = Array.isArray(params.placeId) ? params.placeId[0] : params.placeId;
  const placeName = (Array.isArray(params.placeName) ? params.placeName[0] : params.placeName)?.trim();
  const initialPlace = placeId && placeName ? { placeId, placeName } : undefined;
  // 기록 탭의 '자주 먹은 음식' — 그 음식을 넣은 채 연다.
  const initialQuick = parseQuick(Array.isArray(params.quick) ? params.quick[0] : params.quick);
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: '식단 기록',
          headerStyle: { backgroundColor: theme.colors.bgGrouped },
        }}
      />
      <MealEntryEditor
        initialSlot={initialSlot}
        initialDate={initialDate}
        initialPlace={initialPlace}
        initialQuick={initialQuick}
      />
    </>
  );
}

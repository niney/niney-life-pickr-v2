import { useMemo } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme, type Theme } from '@repo/shared';
import { formatDistanceM } from '@repo/utils';
import type { MealNearbyPlaces } from '~/hooks/useMealNearbyPlacesNative';
import type { MealPlacePick } from './MealPlaceSearch';
import { Chip, ChipRow } from './mealUi';
import { mealFont } from './mealTokens';

// 근처 식당 줄(앱) — 사진에 찍은 곳이 있으면 묻지 않고 바로, 없으면 [근처 식당]을 눌러 지금 위치로. 후보는 고르라고
// 내놓는 것이지 정해 주는 것이 아니다. 안 되는 까닭(권한·오차·못 받음·근처에 없음)은 저마다 다른 말로 알린다 — 할 일이
// 다르다. 문구는 웹 MealPlaceSection 과 같고, 설정에서 풀리는 것에만 [설정 열기]를 붙인다.

const messageOf = (nearby: MealNearbyPlaces): string | null => {
  const { status, source, places, loading, failed, accuracyM, openSettings } = nearby;
  if (status === 'denied') {
    if (Platform.OS === 'web')
      return '위치 권한이 꺼져 있어요. 브라우저 설정에서 허용하거나 이름으로 찾아 주세요.';
    return openSettings
      ? '위치 권한이 꺼져 있어요. 설정에서 허용하거나 이름으로 찾아 주세요.'
      : '위치를 허용하지 않아 근처 식당을 찾지 못했어요. 이름으로 찾아 주세요.';
  }
  if (status === 'unavailable') return '지금 위치를 확인하지 못했어요. 이름으로 찾아 주세요.';
  if (status === 'coarse') {
    const head = `지금 위치가 정확하지 않아(오차 약 ${formatDistanceM(accuracyM ?? 0)}) 근처 식당을 고르지 못했어요.`;
    return openSettings
      ? `${head} 설정에서 ‘정확한 위치’를 켜면 찾을 수 있어요.`
      : `${head} 이름으로 찾아 주세요.`;
  }
  if (failed) return '근처 식당을 불러오지 못했어요. 다시 누르거나 이름으로 찾아 주세요.';
  if (status === 'ready' && !loading && places.length === 0)
    return source === 'photo'
      ? '사진 찍은 곳 근처에 등록된 식당이 없어요.'
      : '지금 위치 근처에 등록된 식당이 없어요.';
  return null;
};

export const MealNearbyRow = ({
  nearby,
  locked,
  onPick,
}: {
  nearby: MealNearbyPlaces;
  /** 올리기·인식·저장 중 — 고르기와 찾기를 잠근다. */
  locked: boolean;
  onPick: (place: MealPlacePick) => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { status, source, places, loading, failed, openSettings } = nearby;
  const locating = status === 'locating';
  const message = messageOf(nearby);
  return (
    <View style={styles.wrap}>
      <ChipRow style={styles.row}>
        {/* 사진이 먹은 곳을 알려 주면 지금 위치는 묻지 않는다(목록을 못 받았을 때만 다시 누를 자리를 남긴다). */}
        {source === 'photo' && !failed ? null : (
          <Chip
            icon="map-marker-outline"
            label={locating ? '위치 확인 중…' : '근처 식당'}
            accessibilityLabel={locating ? '위치 확인 중' : '근처 식당 찾기'}
            disabled={locked || locating}
            onPress={nearby.locate}
          />
        )}
        {places.map((place) => (
          <Chip
            key={place.placeId}
            label={`${place.name} ${formatDistanceM(place.distanceM)}`}
            accessibilityLabel={`${place.name}, ${formatDistanceM(place.distanceM)} 거리`}
            disabled={locked}
            onPress={() => onPick({ placeId: place.placeId, placeName: place.name })}
          />
        ))}
        {locating || loading ? <ActivityIndicator size="small" color={theme.colors.textMuted} /> : null}
      </ChipRow>
      {places.length > 0 ? (
        <Text style={styles.fine}>
          {source === 'photo' ? '사진 찍은 곳' : '지금 위치'}에서 가까운 순이에요. 먹은 곳을 눌러 주세요.
        </Text>
      ) : null}
      {message ? (
        <Text style={styles.fine} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {openSettings ? (
        <Pressable accessibilityRole="button" onPress={openSettings} hitSlop={10} style={styles.settings}>
          <Text style={styles.settingsText}>설정 열기</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    row: { alignItems: 'center' },
    fine: { fontSize: mealFont.footnote, lineHeight: 18, color: theme.colors.textMuted },
    settings: { alignSelf: 'flex-start' },
    settingsText: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.primary },
  });

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MEAL_MAX_ITEMS_PER_ENTRY, type FrequentMealItemType } from '@repo/api-contract';
import {
  ApiError,
  addQuickMealItem,
  beginMealDraftPhotoPreparation,
  draftItemToInput,
  getMealDraftIdentity,
  getMealDraftSaveFlight,
  isMealDraftChanged,
  isMealDraftIdentityCurrent,
  linkRecognizedToPlaceMenus,
  MEAL_DRAFT_MAX_PHOTOS,
  mealDraftNoExtras,
  mealDraftOpening,
  mealEatenAtFor,
  mealItemNameKey,
  mealPlaceOpening,
  mealQuickOpening,
  runMealDraftPhotoFlushSingleFlight,
  runMealDraftSaveSingleFlight,
  type MealDraftIdentity,
  type MealDraftOpening,
  type MealPlaceOpening,
  type MealQuickOpening,
  type Theme,
  useCreateMealEntry,
  useDeleteMealPhoto,
  useFrequentMealItems,
  useMealDraftStore,
  useMealEntry,
  useMealPlaceMenus,
  useMealTimePresets,
  useRecognizeMeal,
  useTheme,
  useUpdateMealEntry,
  useUploadMealPhoto,
} from '@repo/shared';
import {
  MEAL_SLOTS,
  MEAL_SLOT_LABEL,
  MEAL_TYPES,
  MEAL_TYPE_LABEL,
  daysBetween,
  exifGpsLocation,
  guessMealSlot,
  mealDateLabel,
  mealDateTitle,
  parseTimeOfDay,
  toLocalDateKey,
  type LatLng,
  type MealSlot,
  type MealType,
} from '@repo/utils';
import { Note } from '~/components/common/Cards';
import { MealExtras } from './MealExtras';
import { MealFoodSheet, type MealFoodSheetMode } from './MealFoodSheet';
import { MealItemRow } from './MealItemRow';
import { MealPhotoThumb } from './MealPhotoThumb';
import { MealPendingPhotoThumb } from './MealPendingPhotoThumb';
import { MealPlaceMenus } from './MealPlaceMenus';
import { MealPlaceSection } from './MealPlaceSection';
import { MealTimeSheet } from './MealTimeSheet';
import { Chip, ChipRow, FieldLabel, MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';
import { hapticSuccess } from '~/lib/haptics';
import {
  createUnmanagedPendingMealDraftPhoto,
  deleteMealDraftPhotoFiles,
  isMealDraftPhotoAvailable,
  stageMealDraftPhoto,
} from '~/lib/mealDraftPhotos';

// 식단 입력 — 식당 → 사진 → 인식 → 편집 → 저장. 진행 중 상태는 mealDraftStore 에 persist 해 앱이 백그라운드에서
// 종료돼도 이어서 쓸 수 있다.
//
// 구역 순서는 웹과 같다(2026-11-26): 어디서 → 사진 → 먹은 음식 → 언제 → 어떻게. 식당을 먼저 알아야 그 집 메뉴에서
// 고를 수 있고 사진 인식도 그 집 메뉴를 힌트로 쓴다(예전엔 식당이 맨 아래라 사진이 식당 없이 먼저 인식됐다).
//
// 인식은 "실패해도 흐름을 막지 않는다": 실패하면 경고만 남기고 사용자는 그대로 손으로 적는다.
// 사진 없이 손으로만 적는 경로도 같은 화면이다(추천 "이거 먹었어요" 도 여기로 들어온다).

// 'HH:MM' 표시 — eatenAt(ISO) 은 UTC 지만 표시는 로컬.
const timeLabel = (iso: string): string => {
  const d = new Date(iso);
  return `${`${d.getHours()}`.padStart(2, '0')}:${`${d.getMinutes()}`.padStart(2, '0')}`;
};

// '같이 먹은 것' 칩을 누른 뒤 음식 줄 높이가 바뀌기까지 기다리는 시간.
const EXTRA_TAP_WINDOW_MS = 500;

interface InitialPlace {
  placeId: string;
  placeName: string;
}

// 지금 시각의 빈 새 기록으로 연다. 끼니를 정해 들어왔으면(식사 알림·오늘 식단 카드) 그 끼니로, 지난날을 정해 들어왔으면
// (어제 빈 끼니·빠진 날 정리) 그날 그 끼니의 보통 시각으로. 식당을 정해 들어왔으면(맛집 상세) 그 식당을,
// 음식을 눌러 들어왔으면(기록 탭의 자주 먹은 음식) 그 음식을 채워서.
const startNewDraft = (
  slot: MealSlot | undefined,
  date: string | undefined,
  place: InitialPlace | undefined,
  quick: FrequentMealItemType | undefined,
) => {
  const now = new Date();
  const target = slot ?? guessMealSlot(now);
  const at = date && date !== toLocalDateKey(now) ? mealEatenAtFor(target, now, date) : now;
  useMealDraftStore.getState().start({
    eatenAt: at.toISOString(),
    eatenDate: toLocalDateKey(at),
    slot: target,
  });
  if (place) useMealDraftStore.getState().setPlace(place);
  if (quick) addQuickMealItem(quick);
};

// 이어서 연 기록을 알리는 말 — 언제의 어느 끼니인지('어제 점심'), 식당을 정해 들어왔으면 그 식당을 어떻게 했는지까지.
const leftoverText = (
  d: { eatenDate: string; slot: MealSlot; placeName: string | null },
  opening: MealDraftOpening | MealPlaceOpening | MealQuickOpening,
  place: InitialPlace | undefined,
  quick: FrequentMealItemType | undefined,
): string => {
  const when = `${mealDateLabel(d.eatenDate, toLocalDateKey(new Date()))} ${MEAL_SLOT_LABEL[d.slot]}`;
  if (quick) return `쓰다 둔 ${when} 기록에 ‘${quick.name}’도 넣었어요.`;
  if (opening === 'added') return `쓰다 둔 ${when} 기록에 이 식당을 넣었어요.`;
  if (opening === 'other')
    return `${when} ‘${d.placeName}’ 기록을 쓰다 둔 그대로 열었어요. ‘${place?.placeName}’에서 먹은 것은 새로 쓰기로 적어 주세요.`;
  return `${when} 기록을 쓰다 둔 그대로 열었어요.`;
};

export const MealEntryEditor = ({
  entryId,
  initialSlot,
  initialDate,
  initialPlace,
  initialQuick,
}: {
  entryId?: string | null;
  initialSlot?: MealSlot;
  /** 새 기록의 날짜('YYYY-MM-DD') — 없으면 오늘. */
  initialDate?: string;
  /** 새 기록의 식당 — 맛집 상세의 '여기서 먹었어요'. */
  initialPlace?: InitialPlace;
  /** 새 기록에 넣을 음식 — 기록 탭의 '자주 먹은 음식'. */
  initialQuick?: FrequentMealItemType;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const draft = useMealDraftStore();
  const original = useMealEntry(entryId);
  // 남아 있던 새 기록을 이어 쓸지 — 열 때 한 번만 본다. 쓰다 둔 것이면 언제의 기록인지 알리고 새로 쓸 길을 준다.
  const [opening] = useState(() =>
    entryId
      ? null
      : initialPlace
        ? mealPlaceOpening(useMealDraftStore.getState(), initialPlace)
        : initialQuick
          ? mealQuickOpening(useMealDraftStore.getState(), Date.now())
          : mealDraftOpening(useMealDraftStore.getState(), Date.now(), { slotAsked: initialSlot !== undefined }),
  );
  const [leftover, setLeftover] = useState(() =>
    opening === null || opening === 'fresh' || opening === 'handed'
      ? null
      : leftoverText(useMealDraftStore.getState(), opening, initialPlace, initialQuick),
  );
  const timePresets = useMealTimePresets();
  const frequent = useFrequentMealItems(draft.slot);
  const quickItems = frequent.data?.items ?? [];
  const chosenNames = new Set(draft.items.map((item) => mealItemNameKey(item.name)));
  const today = toLocalDateKey(new Date());
  // 시각을 크게, 날짜는 그 아래 '오늘 · 10월 25일 (일)' 처럼 작게 — 일주일 밖이면 날짜만.
  const eatenDayDiff = daysBetween(draft.eatenDate, today);
  const eatenDayText =
    eatenDayDiff !== null && eatenDayDiff >= 0 && eatenDayDiff <= 6
      ? `${mealDateLabel(draft.eatenDate, today)} · ${mealDateTitle(draft.eatenDate, today)}`
      : mealDateTitle(draft.eatenDate, today);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  // 음식 찾기 시트 — 닫는 동안(iOS 시트가 내려가는 동안)에도 내용이 남게 모드는 그대로 두고 open 만 끈다.
  // seq 는 열 때마다 올린다 — 닫히는 중에 다른 모드로 다시 열어도 시트 안 상태가 새로 시작한다.
  const [foodSheet, setFoodSheet] = useState<{ mode: MealFoodSheetMode; open: boolean; seq: number }>({
    mode: { kind: 'add' },
    open: false,
    seq: 0,
  });
  const openFoodSheet = (mode: MealFoodSheetMode) =>
    setFoodSheet((sheet) => ({ mode, open: true, seq: sheet.seq + 1 }));
  const queryClient = useQueryClient();
  // 그 집 메뉴가 뜨면 빠른 추가 칩은 접는다 — 메뉴 미리보기와 칩이 함께 있으면 넣은 음식이 한 화면 아래로 밀린다
  // (자주 먹은 음식은 음식 찾기 시트에 그대로 있다). MealPlaceMenus 와 같은 조회(캐시)다.
  const placeMenus = useMealPlaceMenus(draft.placeId);
  const hasPlaceMenus = (placeMenus.data?.menus.length ?? 0) > 0;
  const upload = useUploadMealPhoto();
  const deletePhoto = useDeleteMealPhoto();
  const recognize = useRecognizeMeal();
  const create = useCreateMealEntry();
  const update = useUpdateMealEntry();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 사진 찍은 시각으로 먹은 시각을 맞췄으면 그 시각 — 날짜가 말없이 바뀌지 않게 사진 칸에서 알린다(웹과 같다).
  const [takenAt, setTakenAt] = useState<Date | null>(null);
  // 넣은 사진을 찍은 곳 — 근처 식당 후보에만 쓰고 기록에도 서버에도 남기지 않는다. 사진을 다 빼면 버린다.
  const [photoLocation, setPhotoLocation] = useState<LatLng | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const recognizePromiseRef = useRef<{
    sessionId: string;
    promise: Promise<void>;
  } | null>(null);
  const mountedRef = useRef(true);
  // '같이 먹은 것' 칩을 누르면 음식 줄이 그 위에 생겨 칩이 밀린다 — 이어서 누를 수 있게 늘어난 만큼 화면을 옮긴다(웹과 같이).
  const scrollRef = useRef<ScrollView>(null);
  const scrollYRef = useRef(0);
  const itemListHeightRef = useRef(0);
  const extraTappedAtRef = useRef(0);
  const totalPhotoCount = draft.photos.length + draft.pendingPhotos.length;

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const isUiIdentityCurrent = (identity: MealDraftIdentity): boolean =>
    mountedRef.current && isMealDraftIdentityCurrent(identity);

  // 같은 계정 안에서 draft만 바뀐 경우에는 방금 업로드된 서버 고아를 즉시 지운다.
  // 계정까지 바뀌었으면 현재 토큰으로 다른 사용자 사진을 지울 수 없으므로 서버 GC에 맡긴다.
  const discardStaleUploadedPhoto = async (
    identity: MealDraftIdentity,
    token: string,
  ): Promise<void> => {
    const current = getMealDraftIdentity();
    if (!identity.principalId || current.principalId !== identity.principalId) return;
    await deletePhoto.mutateAsync(token).catch(() => undefined);
  };

  // 새 기록이면 이어 쓸 것이 없을 때만 지금 시각으로 draft 를 연다. 수정이면 화면(부모)이 미리 draft 를 채워 둔다.
  useEffect(() => {
    if (opening === 'fresh') startNewDraft(initialSlot, initialDate, initialPlace, initialQuick);
    else if (initialQuick && !entryId) addQuickMealItem(initialQuick);
    // 열 때 한 번만 — 끼니 값이 뒤에 바뀌어도 쓰던 것을 비우지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 뒤로 가기(헤더·밀기·Android 뒤로)로 나갈 때 저장하지 않은 수정이 있으면 묻는다 — 다시 '수정'을 누르면 서버 기록으로
  // 새로 채워 고친 것이 사라진다. 새 기록은 쓰던 것이 남으니 묻지 않는다. Expo Web 의 Alert 는 아무것도 띄우지 않아,
  // 막으면 나갈 길이 없어진다 — 앱에서만 막는다.
  const editChanged =
    !!entryId && !!original.data && isMealDraftChanged(draft, original.data);
  usePreventRemove(editChanged && Platform.OS !== 'web', ({ data }) => {
    // 저장·취소는 draft 를 비우고 곧바로 나간다 — 이 값이 다시 그려지기 전이라 지금 draft 로 한 번 더 본다.
    if (!original.data || !isMealDraftChanged(useMealDraftStore.getState(), original.data)) {
      navigation.dispatch(data.action);
      return;
    }
    Alert.alert('고친 내용 버리기', '저장하지 않고 나가면 고친 내용이 사라져요.', [
      { text: '계속 고치기', style: 'cancel' },
      {
        text: '버리고 나가기',
        style: 'destructive',
        onPress: () => {
          useMealDraftStore.getState().clear();
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  const removePhoto = (remove: () => void) => {
    remove();
    const left = useMealDraftStore.getState();
    // 사진을 다 빼면 그 사진으로 짐작한 곳도 버린다.
    if (left.photos.length + left.pendingPhotos.length === 0) setPhotoLocation(null);
  };

  const pickPhotos = async () => {
    setError(null);
    if (totalPhotoCount >= MEAL_DRAFT_MAX_PHOTOS) {
      setError(`사진은 최대 ${MEAL_DRAFT_MAX_PHOTOS}장까지 넣을 수 있어요.`);
      return;
    }
    const remaining = MEAL_DRAFT_MAX_PHOTOS - totalPhotoCount;
    const identity = getMealDraftIdentity();
    const preparation = beginMealDraftPhotoPreparation(identity);
    if (!preparation) {
      if (isUiIdentityCurrent(identity)) setError('저장이 끝난 뒤 사진을 다시 선택해 주세요.');
      return;
    }

    const fromLibrary = async () => {
      try {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.8,
          // 촬영 시각을 읽는다 — 앨범에서 고른 사진이야말로 지금 먹은 것이 아닐 때가 많다.
          exif: true,
          allowsMultipleSelection: true,
          selectionLimit: remaining,
          // iOS 앨범 원본은 HEIC(HEVC) — 서버 sharp 가 디코드 못 한다. 픽 시점에 JPEG 로.
          preferredAssetRepresentationMode:
            ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        });
        if (res.canceled || !isMealDraftIdentityCurrent(identity)) return;
        await uploadAssets(res.assets, identity, true);
      } catch (e) {
        if (isUiIdentityCurrent(identity)) {
          setError(e instanceof Error ? e.message : '사진 선택을 완료하지 못했어요.');
        }
      } finally {
        preparation.finish();
      }
    };

    // 웹(Expo Web)에는 카메라 경로가 없다 — 바로 앨범.
    if (Platform.OS === 'web') {
      await fromLibrary();
      return;
    }
    let actionChosen = false;
    try {
      Alert.alert(
        '식단 사진',
        undefined,
        [
          {
            text: '카메라',
            onPress: () => {
              actionChosen = true;
              void (async () => {
                try {
                  const perm = await ImagePicker.requestCameraPermissionsAsync();
                  if (!isMealDraftIdentityCurrent(identity)) return;
                  if (!perm.granted) {
                    if (isUiIdentityCurrent(identity)) setError('카메라 권한이 필요합니다.');
                    return;
                  }
                  const res = await ImagePicker.launchCameraAsync({
                    mediaTypes: ['images'],
                    quality: 0.8,
                    exif: true,
                  });
                  if (res.canceled || !isMealDraftIdentityCurrent(identity)) return;
                  await uploadAssets(res.assets, identity, true);
                } catch (e) {
                  if (isUiIdentityCurrent(identity)) {
                    setError(e instanceof Error ? e.message : '사진 촬영을 완료하지 못했어요.');
                  }
                } finally {
                  preparation.finish();
                }
              })();
            },
          },
          {
            text: '앨범',
            onPress: () => {
              actionChosen = true;
              void fromLibrary();
            },
          },
          {
            text: '취소',
            style: 'cancel',
            onPress: () => {
              actionChosen = true;
              preparation.finish();
            },
          },
        ],
        {
          cancelable: true,
          onDismiss: () => {
            if (!actionChosen) preparation.finish();
          },
        },
      );
    } catch (e) {
      preparation.finish();
      if (isUiIdentityCurrent(identity)) {
        setError(e instanceof Error ? e.message : '사진 선택기를 열지 못했어요.');
      }
    }
  };

  // 선택 직후 앱 소유 경로에 먼저 복사한다. 네트워크가 끊겨도
  // pendingPhotos 메타데이터와 물리 파일이 같이 남아 재시작 후 재시도할 수 있다.
  const uploadAssets = async (
    assets: ImagePicker.ImagePickerAsset[],
    identity: MealDraftIdentity,
    allowRecognitionDuringSave = false,
  ) => {
    if (!isMealDraftIdentityCurrent(identity)) return;
    const current = useMealDraftStore.getState();
    const list = assets.slice(
      0,
      MEAL_DRAFT_MAX_PHOTOS - current.photos.length - current.pendingPhotos.length,
    );
    if (list.length === 0) return;

    // 촬영 시각(EXIF)은 업로드 성공 여부와 무관하게 draft에 반영한다.
    const exifTime = firstExifTime(list);
    if (exifTime && isMealDraftIdentityCurrent(identity)) {
      const currentDraft = useMealDraftStore.getState();
      currentDraft.setField('eatenAt', exifTime.toISOString());
      currentDraft.setField('eatenDate', toLocalDateKey(exifTime));
      currentDraft.setField('slot', guessMealSlot(exifTime));
      if (isUiIdentityCurrent(identity)) setTakenAt(exifTime);
    }
    // 찍은 곳은 처음 읽히는 사진 기준 — 이미 읽어 둔 곳이 있으면 둔다.
    const shotAt = firstExifLocation(list);
    if (shotAt && isUiIdentityCurrent(identity)) setPhotoLocation((prev) => prev ?? shotAt);

    // Expo Web은 앱 문서 디렉터리가 없어 즉시 업로드를 유지한다.
    // 실패하면 재선택이 필요함을 명시하고 성공한 사진은 보존한다.
    if (Platform.OS === 'web') {
      const uploadedTokens: string[] = [];
      let failed = 0;
      if (isUiIdentityCurrent(identity)) setUploading({ done: 0, total: list.length });
      for (const [index, asset] of list.entries()) {
        if (!isMealDraftIdentityCurrent(identity)) break;
        try {
          const file = await webFile(asset);
          // Blob 변환 중 계정/draft가 바뀌면 새 계정 토큰으로 서버 업로드를 시작하지 않는다.
          if (!isMealDraftIdentityCurrent(identity)) break;
          const result = await upload.mutateAsync(file);
          if (!isMealDraftIdentityCurrent(identity)) {
            await discardStaleUploadedPhoto(identity, result.token);
            break;
          }
          useMealDraftStore.getState().addPhoto({ token: result.token, localUri: asset.uri });
          if (useMealDraftStore.getState().photos.some((photo) => photo.token === result.token)) {
            uploadedTokens.push(result.token);
          } else {
            await discardStaleUploadedPhoto(identity, result.token);
          }
        } catch {
          failed += 1;
        }
        if (isUiIdentityCurrent(identity)) {
          setUploading({ done: index + 1, total: list.length });
        }
      }
      if (isUiIdentityCurrent(identity)) setUploading(null);
      if (failed > 0 && isUiIdentityCurrent(identity)) {
        setError(`사진 ${failed}장을 올리지 못했어요. Expo Web에서는 다시 선택해 주세요.`);
      }
      if (uploadedTokens.length > 0 && isMealDraftIdentityCurrent(identity)) {
        await runRecognize(
          undefined,
          'replace-recognized',
          identity,
          allowRecognitionDuringSave,
        );
      }
      return;
    }

    if (isUiIdentityCurrent(identity)) setUploading({ done: 0, total: list.length });
    for (const [index, asset] of list.entries()) {
      if (!isMealDraftIdentityCurrent(identity)) break;
      try {
        const pending = await stageMealDraftPhoto(asset);
        if (!isMealDraftIdentityCurrent(identity)) {
          if (pending.managedLocalFile) {
            await deleteMealDraftPhotoFiles([pending.localUri]).catch(() => undefined);
          }
          break;
        }
        useMealDraftStore.getState().addPendingPhoto(pending);
        if (
          pending.managedLocalFile &&
          !useMealDraftStore
            .getState()
            .pendingPhotos.some((photo) => photo.clientId === pending.clientId)
        ) {
          await deleteMealDraftPhotoFiles([pending.localUri]).catch(() => undefined);
        }
      } catch (e) {
        if (!isMealDraftIdentityCurrent(identity)) break;
        // content:// 권한 등으로 복사가 안 되면 picker URI를 임시 폴백으로 남겨
        // 현재 세션의 재시도 기회는 보존한다. UI에는 안전 보관 실패를 표시한다.
        const reason = e instanceof Error ? e.message : '앱 소유 경로에 복사하지 못했습니다.';
        useMealDraftStore
          .getState()
          .addPendingPhoto(createUnmanagedPendingMealDraftPhoto(asset, reason));
      }
      if (isUiIdentityCurrent(identity)) {
        setUploading({ done: index + 1, total: list.length });
      }
    }
    if (isUiIdentityCurrent(identity)) setUploading(null);
    if (isMealDraftIdentityCurrent(identity)) {
      await runRecognize(
        undefined,
        'replace-recognized',
        identity,
        allowRecognitionDuringSave,
      );
    }
  };

  // 장당 1요청 순차 업로드(서버 multipart 한도 files:1). 한 장 실패가
  // 다른 장의 재시도를 막지 않고, 성공한 항목만 즉시 uploaded로 승격한다.
  const flushPendingPhotosOnce = async (identity: MealDraftIdentity): Promise<boolean> => {
    if (!isMealDraftIdentityCurrent(identity)) return false;
    const pending = [...useMealDraftStore.getState().pendingPhotos];
    if (pending.length === 0) return true;
    if (isUiIdentityCurrent(identity)) {
      setError(null);
      setUploading({ done: 0, total: pending.length });
    }
    let failed = 0;
    for (const [index, photo] of pending.entries()) {
      if (!isMealDraftIdentityCurrent(identity)) return false;
      const stillPending = useMealDraftStore
        .getState()
        .pendingPhotos.some((item) => item.clientId === photo.clientId);
      if (!stillPending) continue;
      const available = await isMealDraftPhotoAvailable(photo.localUri);
      if (!isMealDraftIdentityCurrent(identity)) return false;
      if (!available) {
        failed += 1;
        useMealDraftStore.getState().updatePendingPhoto(photo.clientId, {
          status: 'missing',
          lastError: '원본 파일을 찾을 수 없어요. 삭제한 뒤 다시 선택해 주세요.',
        });
        if (isUiIdentityCurrent(identity)) {
          setUploading({ done: index + 1, total: pending.length });
        }
        continue;
      }
      useMealDraftStore
        .getState()
        .updatePendingPhoto(photo.clientId, { status: 'pending', lastError: null });
      try {
        // RN은 Blob 대신 { uri, name, type }을 FormData에 넣어야 빈 파일이 안 된다.
        const result = await upload.mutateAsync({
          uri: photo.localUri,
          name: photo.name,
          type: photo.mimeType,
        });
        if (!isMealDraftIdentityCurrent(identity)) {
          await discardStaleUploadedPhoto(identity, result.token);
          if (photo.managedLocalFile) {
            await deleteMealDraftPhotoFiles([photo.localUri]).catch(() => undefined);
          }
          return false;
        }
        useMealDraftStore.getState().promotePendingPhoto(photo.clientId, {
          token: result.token,
          localUri: photo.localUri,
          managedLocalFile: photo.managedLocalFile,
        });
        if (!useMealDraftStore.getState().photos.some((item) => item.token === result.token)) {
          // pending이 다른 편집기/사용자 동작에서 먼저 사라졌다면 새 서버 토큰은 고아다.
          await discardStaleUploadedPhoto(identity, result.token);
          if (photo.managedLocalFile) {
            await deleteMealDraftPhotoFiles([photo.localUri]).catch(() => undefined);
          }
        }
      } catch (e) {
        if (!isMealDraftIdentityCurrent(identity)) return false;
        failed += 1;
        useMealDraftStore.getState().updatePendingPhoto(photo.clientId, {
          status: 'pending',
          lastError: e instanceof ApiError ? e.message : '사진 업로드에 실패했어요.',
        });
      }
      if (isUiIdentityCurrent(identity)) {
        setUploading({ done: index + 1, total: pending.length });
      }
    }
    if (!isMealDraftIdentityCurrent(identity)) return false;
    if (isUiIdentityCurrent(identity)) setUploading(null);
    const remaining = useMealDraftStore.getState().pendingPhotos.length;
    if (failed > 0 || remaining > 0) {
      if (isUiIdentityCurrent(identity)) {
        setError(
          `사진 ${remaining}장이 업로드 대기 중이에요. 네트워크를 확인하고 재시도해 주세요.`,
        );
      }
      return false;
    }
    return true;
  };

  const flushPendingPhotos = (identity: MealDraftIdentity): Promise<boolean> =>
    runMealDraftPhotoFlushSingleFlight(identity, () => flushPendingPhotosOnce(identity));

  const recognizeUploaded = async (
    identity: MealDraftIdentity,
    tokens?: string[],
    mode: 'append' | 'replace-recognized' = 'replace-recognized',
  ) => {
    if (!isMealDraftIdentityCurrent(identity)) return;
    const photoTokens = tokens ?? useMealDraftStore.getState().photos.map((p) => p.token);
    if (photoTokens.length === 0) return;
    if (isUiIdentityCurrent(identity)) {
      setError(null);
      setNotice(null);
    }
    try {
      const current = useMealDraftStore.getState();
      const res = await recognize.mutateAsync({
        photoTokens,
        placeId: current.placeId,
        slot: current.slot,
      });
      if (!isMealDraftIdentityCurrent(identity)) return;
      useMealDraftStore
        .getState()
        .applyRecognition(res.dishes, { model: res.model, version: res.promptVersion }, { mode });
      // 식당이 정해져 있으면 찾은 음식을 그 집 메뉴에 잇는다(이름은 표준명 그대로, 메뉴명·가격이 붙는다).
      // LLM 을 다시 부르지 않는다 — 인식 요청은 위 한 번뿐이다.
      const link = res.dishes.length > 0 ? await linkRecognizedToPlaceMenus(queryClient) : null;
      if (isUiIdentityCurrent(identity)) {
        const linkedText =
          link && link.linked > 0 ? ` ${link.linked}개는 ${link.placeName} 메뉴에 이었어요.` : '';
        setNotice(
          res.warning ??
            (res.dishes.length > 0
              ? `${res.dishes.length}개 음식을 찾았어요.${linkedText} 확인해 주세요.`
              : null),
        );
      }
    } catch (e) {
      // 인식 실패는 막다른 길이 아니다 — 손으로 적으면 된다.
      if (isUiIdentityCurrent(identity)) {
        setNotice(
          e instanceof ApiError
            ? `${e.message} 직접 입력해 주세요.`
            : '인식에 실패했어요. 직접 입력해 주세요.',
        );
      }
    }
  };

  // 재인식 전에 pending을 자동 flush해 선택한 사진 전체가 같은 인식에 들어가게 한다.
  const runRecognize = async (
    tokens?: string[],
    mode: 'append' | 'replace-recognized' = 'replace-recognized',
    identity: MealDraftIdentity = getMealDraftIdentity(),
    allowDuringSave = false,
  ): Promise<void> => {
    // 저장이 먼저 시작됐으면 저장 후 비워진 draft에 늦은 인식 응답을
    // 다시 쓰지 않도록 새 인식을 시작하지 않는다.
    const saveFlight = getMealDraftSaveFlight(identity);
    if (saveFlight && !allowDuringSave) return saveFlight;
    if (recognizePromiseRef.current?.sessionId === identity.sessionId) {
      return recognizePromiseRef.current.promise;
    }
    const running = Promise.resolve()
      .then(async () => {
        const flushed = await flushPendingPhotos(identity);
        if (!isMealDraftIdentityCurrent(identity)) return;
        if (!flushed) {
          if (isUiIdentityCurrent(identity)) {
            setNotice('대기 사진을 모두 올린 뒤 음식 인식을 시작할게요.');
          }
          return;
        }
        await recognizeUploaded(identity, tokens, mode);
      })
      .finally(() => {
        if (recognizePromiseRef.current?.promise === running) {
          recognizePromiseRef.current = null;
        }
      });
    recognizePromiseRef.current = { sessionId: identity.sessionId, promise: running };
    return running;
  };

  // 날짜는 그대로 두고 시:분만 바꾼다 — '하루' 앞뒤 버튼으로 옮겨 둔 날짜가 되돌아가면 안 된다.
  // (시각은 기기 로컬 기준으로 적용한다. 서버 프리셋은 Asia/Seoul 기준이라 국내 사용에선 같다.)
  const setTimeOfDay = (minutesOfDay: number) => {
    const d = new Date(draft.eatenAt);
    d.setHours(Math.floor(minutesOfDay / 60), minutesOfDay % 60, 0, 0);
    draft.setField('eatenAt', d.toISOString());
    draft.setField('eatenDate', toLocalDateKey(d));
  };

  const applyPreset = (slot: MealSlot, time: string) => {
    const minutes = parseTimeOfDay(time);
    if (minutes === null) return;
    setTimeOfDay(minutes);
    draft.setField('slot', slot);
  };

  // 시각 직접 입력 — '12:40' 도 '1240' 도 받는다. 형식이 틀리면 조용히 되돌린다.

  const shiftTime = (minutes: number) => {
    const d = new Date(draft.eatenAt);
    d.setMinutes(d.getMinutes() + minutes);
    draft.setField('eatenAt', d.toISOString());
    draft.setField('eatenDate', toLocalDateKey(d));
  };

  const shiftDay = (days: number) => {
    const d = new Date(draft.eatenAt);
    d.setDate(d.getDate() + days);
    draft.setField('eatenAt', d.toISOString());
    draft.setField('eatenDate', toLocalDateKey(d));
  };
  // 날짜만 바꾸고 시:분은 그대로 둔다(시트의 날짜 피커).
  const setDay = (day: Date) => {
    const d = new Date(draft.eatenAt);
    d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    draft.setField('eatenAt', d.toISOString());
    draft.setField('eatenDate', toLocalDateKey(d));
  };
  const setNow = () => {
    const now = new Date();
    draft.setField('eatenAt', now.toISOString());
    draft.setField('eatenDate', toLocalDateKey(now));
    draft.setField('slot', guessMealSlot(now));
  };

  const onItemListLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    const grown = height - itemListHeightRef.current;
    itemListHeightRef.current = height;
    // 칩을 누른 직후에 바뀐 높이만 — 다른 이유(음식 찾기·줄 지우기)로 바뀐 것은 옮기지 않는다.
    if (Date.now() - extraTappedAtRef.current > EXTRA_TAP_WINDOW_MS) return;
    extraTappedAtRef.current = 0;
    scrollRef.current?.scrollTo({ y: scrollYRef.current + grown, animated: false });
  };

  const items = draft.items.filter((it) => it.name.trim().length > 0);
  const busy = uploading !== null || upload.isPending || recognize.isPending;
  const actionBusy = busy || create.isPending || update.isPending;
  const canSave = items.length > 0 && !actionBusy;

  const saveOnce = async (identity: MealDraftIdentity): Promise<void> => {
    if (actionBusy) return;
    // 재인식이 먼저 시작된 극시간 이중 탭에서는 그 응답까지 기다려
    // recognition snapshot을 저장하고, 저장 후 ghost draft가 다시 생기지 않게 한다.
    if (recognizePromiseRef.current?.sessionId === identity.sessionId) {
      await recognizePromiseRef.current.promise;
    }
    if (!isMealDraftIdentityCurrent(identity)) return;
    if (isUiIdentityCurrent(identity)) setError(null);
    if (useMealDraftStore.getState().items.every((item) => item.name.trim().length === 0)) {
      if (isUiIdentityCurrent(identity)) setError('음식을 하나 이상 적어 주세요.');
      return;
    }
    // 저장 전에도 pending을 자동 flush한다. 선택한 사진 일부를 조용히
    // 빼고 기록하지 않도록 한 장이라도 남으면 저장을 멈춘다.
    const flushed = await flushPendingPhotos(identity);
    if (!flushed || !isMealDraftIdentityCurrent(identity)) return;
    const current = useMealDraftStore.getState();
    const currentItems = current.items.filter((item) => item.name.trim().length > 0);
    const payload = {
      eatenAt: new Date(current.eatenAt).toISOString(),
      eatenDate: current.eatenDate || toLocalDateKey(new Date(current.eatenAt)),
      slot: current.slot,
      mealType: current.mealType,
      placeId: current.placeId,
      placeName: current.placeName,
      memo: current.memo.trim() ? current.memo.trim() : null,
      items: currentItems.map(draftItemToInput),
      noExtras: mealDraftNoExtras(current),
      photoTokens: current.photos.map((p) => p.token),
    };
    try {
      let createdId: string | null = null;
      if (entryId) {
        await update.mutateAsync({
          id: entryId,
          input: payload,
          expectedPrincipalId: identity.principalId,
        });
      } else {
        const created = await create.mutateAsync({
          input: {
            ...payload,
            source: current.originRecommendationId
              ? 'recommendation'
              : current.recognition || current.photos.length > 0
                ? 'photo'
                : 'manual',
            originRecommendationId: current.originRecommendationId,
            recognition: current.recognition,
          },
          expectedPrincipalId: identity.principalId,
        });
        createdId = created.id;
      }
      if (!isMealDraftIdentityCurrent(identity)) return;
      const cleared = useMealDraftStore.getState().clear(identity.sessionId);
      if (!cleared || !mountedRef.current) return;
      hapticSuccess();
      // 새 기록은 방금 만든 기록의 상세로(입력 화면 자리를 바꾼다). 들어온 화면으로 돌아가면 상세의
      // "같은 메뉴로 새 기록"을 눌렀을 때 원래 기록이 그대로 보여 저장이 안 된 것처럼 보였다(웹과 같이).
      if (createdId) router.replace(`/meal/${createdId}` as never);
      else router.back();
    } catch (e) {
      if (isUiIdentityCurrent(identity)) {
        setError(e instanceof ApiError ? e.message : '저장에 실패했어요.');
      }
    }
  };

  const save = (): Promise<void> => {
    const identity = getMealDraftIdentity();
    return runMealDraftSaveSingleFlight(identity, () => saveOnce(identity));
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <ScrollView
        ref={scrollRef}
        onScroll={(event) => {
          scrollYRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        style={{ flex: 1, backgroundColor: theme.colors.bgGrouped }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}
        keyboardShouldPersistTaps="handled"
      >
        {leftover ? (
          <Note
            tone="muted"
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="쓰다 둔 기록을 비우고 새로 쓰기"
                disabled={actionBusy}
                hitSlop={8}
                onPress={() => {
                  startNewDraft(initialSlot, initialDate, initialPlace, initialQuick);
                  setLeftover(null);
                  setNotice(null);
                  setTakenAt(null);
                  setPhotoLocation(null);
                  setError(null);
                }}
              >
                <Text style={[styles.leftoverAction, { opacity: actionBusy ? 0.5 : 1 }]}>새로 쓰기</Text>
              </Pressable>
            }
          >
            {leftover}
          </Note>
        ) : null}

        {/* 식당을 먼저 — 등록 식당이면 아래 '먹은 음식'에 그 집 메뉴가 뜨고, 사진 인식도 그 집 메뉴를 힌트로 쓴다.
            올리기·인식·저장 중에는 잠근다(인식 요청이 떠 있는 사이 식당이 바뀌면 다른 식당의 힌트로 인식한 결과가 돌아온다). */}
        <MealPlaceSection
          // 새 기록으로 갈아 끼우면(새로 쓰기) 앞 기록에서 메뉴를 이은 알림이 남지 않게 처음부터 그린다.
          key={draft.draftSessionId}
          locked={actionBusy}
          addOnOpen={opening === 'added' && leftover ? initialPlace : undefined}
          isNew={!entryId}
          photoLocation={photoLocation}
          recognizeAgain={
            totalPhotoCount > 0 && !actionBusy
              ? () => void runRecognize(undefined, 'replace-recognized')
              : undefined
          }
        />

        {/* 사진 */}
        <MealSection>
          <MealSectionTitle title="사진" sub={`최대 ${MEAL_DRAFT_MAX_PHOTOS}장`} />
          <View style={styles.photoRow}>
            {draft.photos.map((p) => (
              <MealPhotoThumb
                key={p.token}
                token={p.token}
                localUri={p.localUri}
                onRemove={busy ? undefined : () => removePhoto(() => draft.removePhoto(p.token))}
              />
            ))}
            {draft.pendingPhotos.map((photo) => (
              <MealPendingPhotoThumb
                key={photo.clientId}
                photo={photo}
                onRemove={busy ? undefined : () => removePhoto(() => draft.removePendingPhoto(photo.clientId))}
                onMissing={() =>
                  draft.updatePendingPhoto(photo.clientId, {
                    status: 'missing',
                    lastError: '원본 파일을 찾을 수 없어요. 삭제한 뒤 다시 선택해 주세요.',
                  })
                }
              />
            ))}
            {totalPhotoCount < MEAL_DRAFT_MAX_PHOTOS ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="사진 추가"
                onPress={() => void pickPhotos()}
                disabled={busy}
                style={[
                  styles.addPhoto,
                  totalPhotoCount === 0 ? styles.addPhotoEmpty : null,
                  {
                    backgroundColor: `${theme.colors.primary}14`,
                    borderColor: `${theme.colors.primary}66`,
                    opacity: busy ? 0.5 : 1,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="camera-plus-outline"
                  size={totalPhotoCount === 0 ? 28 : 24}
                  color={theme.colors.primary}
                />
                {totalPhotoCount === 0 ? (
                  <View style={styles.addPhotoText}>
                    <Text style={[styles.addPhotoTitle, { color: theme.colors.text }]}>사진 찍기 · 앨범에서 고르기</Text>
                    <Text style={styles.busyText}>음식을 자동으로 찾아 채워 줘요</Text>
                  </View>
                ) : null}
              </Pressable>
            ) : null}
          </View>
          {uploading ? (
            <View style={styles.busyRow}>
              <ActivityIndicator size="small" color={theme.colors.textMuted} />
              <Text style={styles.busyText}>
                사진 올리는 중… {uploading.done}/{uploading.total}
              </Text>
            </View>
          ) : recognize.isPending ? (
            <View style={styles.busyRow}>
              <ActivityIndicator size="small" color={theme.colors.textMuted} />
              <Text style={styles.busyText}>음식을 찾는 중…</Text>
            </View>
          ) : draft.pendingPhotos.length > 0 ? (
            <View style={styles.pendingActions}>
              <Text style={styles.busyText}>
                {draft.pendingPhotos.length}장 업로드 대기 · 앱을 닫아도 다시 시도할 수 있어요
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="대기 사진 업로드 재시도"
                onPress={() => void runRecognize(undefined, 'replace-recognized')}
                style={styles.linkBtn}
              >
                <Text style={{ color: theme.colors.primary, fontSize: mealFont.footnote }}>업로드 재시도</Text>
              </Pressable>
              {draft.pendingPhotos.some((photo) => photo.status === 'missing') ? (
                <Text style={[styles.pendingError, { color: theme.colors.danger }]}>
                  원본이 없는 사진은 삭제한 뒤 다시 선택해 주세요.
                </Text>
              ) : null}
              {draft.pendingPhotos.some((photo) => !photo.managedLocalFile) ? (
                <Text style={[styles.pendingError, { color: theme.colors.danger }]}>
                  ‘임시 원본’은 앱 종료 후 없어질 수 있어요. 현재 앱에서 업로드를 재시도해 주세요.
                </Text>
              ) : null}
            </View>
          ) : draft.photos.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void runRecognize(undefined, 'replace-recognized')}
              style={styles.linkBtn}
            >
              <Text style={{ color: theme.colors.primary, fontSize: mealFont.footnote }}>다시 인식하기</Text>
            </Pressable>
          ) : null}
          {takenAt ? (
            <Text style={styles.busyText}>
              사진 찍은 시각({mealDateTitle(toLocalDateKey(takenAt), today)} {timeLabel(takenAt.toISOString())})으로 먹은
              시각을 맞췄어요.
            </Text>
          ) : null}
          {notice ? <Note tone="warn">{notice}</Note> : null}
        </MealSection>

        {/* 음식 */}
        <MealSection>
          <MealSectionTitle title="먹은 음식" sub="음식 추가로 여러 개를 넣고, 이름을 누르면 바꿀 수 있어요" />
          {/* 그 집 메뉴 — 앞의 몇 줄만. 나머지와 고르는 묶음이 있는 메뉴(코스)는 음식 찾기 시트에서. */}
          <MealPlaceMenus
            onOpenAll={() => openFoodSheet({ kind: 'add', allMenus: true })}
            onOpenMenu={(menuName) => openFoodSheet({ kind: 'add', openMenu: menuName })}
          />
          {/* 빠른 추가 — 자주 먹는 음식(고른 끼니 우선)과 기본 목록. 누르면 넣고, 이미 있으면 뺀다.
              반찬은 반찬으로 들어간다(주식이면 통상 1인분으로 커진다). 그 집 메뉴가 떠 있으면 접는다. */}
          {quickItems.length > 0 && !hasPlaceMenus ? (
            <ChipRow style={styles.quickRow}>
              {quickItems.map((quick) => (
                <Chip
                  key={quick.name}
                  label={quick.name}
                  selected={chosenNames.has(mealItemNameKey(quick.name))}
                  onPress={() => draft.toggleQuickItem(quick)}
                />
              ))}
            </ChipRow>
          ) : null}
          {draft.items.length === 0 ? (
            <Text style={styles.emptyText}>사진을 넣거나 직접 추가해 주세요.</Text>
          ) : (
            <View style={styles.itemList} onLayout={onItemListLayout}>
              {draft.items.map((item) => (
                <MealItemRow
                  key={item.clientId}
                  item={item}
                  onChange={(patch) => draft.updateItem(item.clientId, patch)}
                  onRemove={() => draft.removeItem(item.clientId)}
                  // 빈 줄은 이어서 여러 개 넣는 '찾기', 이름 있는 줄은 그 줄만 바꾸는 '바꾸기'(웹과 같다).
                  onOpenSearch={() =>
                    openFoodSheet(
                      item.name.trim() ? { kind: 'replace', clientId: item.clientId } : { kind: 'add' },
                    )
                  }
                />
              ))}
            </View>
          )}
          {draft.items.length < MEAL_MAX_ITEMS_PER_ENTRY ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => openFoodSheet({ kind: 'add' })}
              style={styles.addItemBtn}
            >
              <MaterialCommunityIcons name="plus" size={18} color={theme.colors.primary} />
              <Text style={{ color: theme.colors.primary, fontSize: mealFont.callout, fontWeight: '600' }}>
                음식 추가
              </Text>
            </Pressable>
          ) : null}
          <MealExtras
            onItemsChange={() => {
              extraTappedAtRef.current = Date.now();
            }}
          />
        </MealSection>

        {/* 언제 */}
        <MealSection>
          <MealSectionTitle title="언제 먹었나요" />
          {/* 시각은 한 줄로 보이고, 누르면 시트에서 날짜·시각·끼니별 보통 시각·±30분을 고른다. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`먹은 시각 ${timeLabel(draft.eatenAt)}, ${eatenDayText}. 눌러서 바꾸기`}
            onPress={() => setTimeSheetOpen(true)}
            style={({ pressed }) => [
              styles.whenButton,
              { backgroundColor: theme.colors.surfaceAlt, opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <MaterialCommunityIcons name="clock-outline" size={22} color={theme.colors.primary} />
            <View style={styles.whenBody}>
              <Text style={styles.whenText}>{timeLabel(draft.eatenAt)}</Text>
              <Text style={styles.whenDate} numberOfLines={1}>
                {eatenDayText}
              </Text>
            </View>
            <Text style={styles.whenChange}>바꾸기</Text>
            <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.textMuted} />
          </Pressable>

          <FieldLabel>끼니</FieldLabel>
          <ChipRow>
            {MEAL_SLOTS.map((s: MealSlot) => (
              <Chip
                key={s}
                label={MEAL_SLOT_LABEL[s]}
                selected={draft.slot === s}
                onPress={() => draft.setField('slot', s)}
              />
            ))}
          </ChipRow>
        </MealSection>

        {/* 어떻게 */}
        <MealSection>
          <MealSectionTitle title="어떻게 먹었나요" />
          <FieldLabel>식사 방식</FieldLabel>
          <ChipRow>
            {MEAL_TYPES.map((t: MealType) => (
              <Chip
                key={t}
                label={MEAL_TYPE_LABEL[t]}
                selected={draft.mealType === t}
                onPress={() => draft.setField('mealType', draft.mealType === t ? null : t)}
              />
            ))}
          </ChipRow>

          <FieldLabel>메모</FieldLabel>
          <TextInput
            value={draft.memo}
            onChangeText={(v) => draft.setField('memo', v)}
            placeholder="선택 — 같이 먹은 사람, 기분 등"
            placeholderTextColor={theme.colors.textMuted}
            style={styles.memo}
            multiline
          />
        </MealSection>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            paddingBottom: insets.bottom + 10,
          },
        ]}
      >
        {/* 오류는 저장 단추 바로 위에 — 스크롤 맨 끝에 두면 위쪽을 보는 중엔 저장이 왜 안 됐는지 안 보였다. */}
        {error ? (
          <Text
            style={[styles.footerError, { color: theme.colors.danger }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}
        <View style={styles.footerRow}>
          {/* 취소는 쓰던 내용을 지우고 닫는다 — 저장과 같은 크기로 나란히 두지 않는다(뒤로 가기는 쓰던 것을 남긴다). */}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              draft.clear();
              router.back();
            }}
            disabled={actionBusy}
            style={[
              styles.footerBtn,
              styles.footerCancel,
              { borderColor: theme.colors.border, opacity: actionBusy ? 0.5 : 1 },
            ]}
          >
            <Text style={{ color: theme.colors.textMuted, fontSize: mealFont.body }}>취소</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void save()}
            disabled={!canSave}
            style={[
              styles.footerBtn,
              styles.footerSave,
              {
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.primary,
                opacity: canSave ? 1 : 0.5,
              },
            ]}
          >
            <Text style={{ color: theme.colors.primaryText, fontSize: mealFont.body, fontWeight: '600' }}>
              {create.isPending || update.isPending ? '저장 중…' : '저장'}
            </Text>
          </Pressable>
        </View>
      </View>

      <MealFoodSheet
        open={foodSheet.open}
        openKey={foodSheet.seq}
        mode={foodSheet.mode}
        slot={draft.slot}
        onClose={() => setFoodSheet((sheet) => ({ ...sheet, open: false }))}
      />

      <MealTimeSheet
        open={timeSheetOpen}
        onClose={() => setTimeSheetOpen(false)}
        eatenAt={draft.eatenAt}
        eatenDate={draft.eatenDate}
        presets={timePresets.data?.presets ?? []}
        onShiftDay={shiftDay}
        onShiftTime={shiftTime}
        onSetTime={setTimeOfDay}
        onSetDate={setDay}
        onPreset={applyPreset}
        onNow={setNow}
      />
    </KeyboardAvoidingView>
  );
};

// Expo Web 에서만 쓰이는 경로 — 픽커가 준 uri 를 Blob 으로 바꿔 올린다(웹은 Blob 이 정상).
const webFile = async (asset: ImagePicker.ImagePickerAsset): Promise<Blob> => {
  const res = await fetch(asset.uri);
  return res.blob();
};

// 촬영 시각(EXIF DateTimeOriginal, 'YYYY:MM:DD HH:MM:SS') → Date. 없으면 null.
const firstExifTime = (assets: ImagePicker.ImagePickerAsset[]): Date | null => {
  for (const a of assets) {
    const raw = (a.exif?.['DateTimeOriginal'] ?? a.exif?.['DateTime']) as string | undefined;
    if (typeof raw !== 'string') continue;
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
    if (!m) continue;
    const d = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6]),
    );
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
};

// 찍은 곳(EXIF GPS). 위치를 지운 사진·카메라로 바로 찍은 사진(iOS)·Android 앨범 사진에는 없을 때가 많다 — 그때는 null.
const firstExifLocation = (assets: ImagePicker.ImagePickerAsset[]): LatLng | null => {
  for (const a of assets) {
    const location = exifGpsLocation(a.exif);
    if (location) return location;
  }
  return null;
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    leftoverAction: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.primary },
    content: { padding: 16, gap: 12 },
    photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    addPhoto: {
      width: 72,
      height: 72,
      borderRadius: mealRadius.control,
      borderWidth: 1,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'center',
    },
    // 사진이 없을 땐 줄 전체를 차지하는 큰 버튼 — 이 화면의 주 흐름(사진 → 인식)이 먼저 눈에 띄게.
    addPhotoEmpty: {
      width: '100%',
      height: 'auto',
      flexDirection: 'row',
      justifyContent: 'flex-start',
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 18,
    },
    addPhotoText: { flex: 1, gap: 2 },
    addPhotoTitle: { fontSize: mealFont.body, fontWeight: '700' },
    busyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    busyText: { fontSize: mealFont.footnote, color: theme.colors.textMuted },
    linkBtn: { paddingVertical: 4 },
    pendingActions: { gap: 4 },
    pendingError: { fontSize: mealFont.caption, lineHeight: 17 },
    quickRow: { marginBottom: 10 },
    itemList: { gap: 8 },
    emptyText: { fontSize: mealFont.footnote, color: theme.colors.textMuted },
    addItemBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8 },
    whenButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      borderRadius: mealRadius.control,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    whenBody: { flex: 1, minWidth: 0 },
    whenText: {
      fontSize: mealFont.title,
      fontWeight: '700',
      color: theme.colors.text,
      fontVariant: ['tabular-nums'],
    },
    whenDate: { fontSize: mealFont.caption, color: theme.colors.textMuted, marginTop: 1 },
    whenChange: { fontSize: mealFont.footnote, color: theme.colors.textMuted },
    memo: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.small,
      padding: 10,
      minHeight: 56,
      color: theme.colors.text,
      fontSize: mealFont.callout,
      textAlignVertical: 'top',
    },
    footer: {
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    footerError: { fontSize: mealFont.footnote, lineHeight: 18 },
    footerRow: { flexDirection: 'row', gap: 10 },
    footerBtn: {
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: mealRadius.control,
      paddingVertical: 12,
      alignItems: 'center',
    },
    footerCancel: { paddingHorizontal: 22 },
    footerSave: { flex: 1 },
  });

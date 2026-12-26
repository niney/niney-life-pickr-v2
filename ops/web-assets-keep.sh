#!/usr/bin/env bash
#
# 웹 배포 때 옛 해시 조각(apps/web/dist/assets/*)을 14일 남겨 둔다(2026-12-27).
#
# 사용 — 저장소 최상위에서(deploy.sh 의 build_web 과 별도 배포 스크립트가 같은 두 줄로 부른다):
#   bash ops/web-assets-keep.sh save      # 웹 빌드 전: 지금 서비스 중인 빌드의 조각을 보관함에 복사하고 시각을 지금으로
#   pnpm --filter web build
#   bash ops/web-assets-keep.sh restore   # 웹 빌드 뒤: 14일 지난 보관분을 지우고, 새 빌드에 없는 나머지를 dist/assets 로 되돌린다
#
# 왜: vite build 는 dist 를 비우고 새로 쓴다. 배포 전에 열어 둔 탭은 옛 index.html 이 가리키는 옛 해시 조각을 화면을 옮길
# 때마다 받는데, 지워졌으면 nginx 가 404 를 줘 화면이 하얗게 남았다. 웹은 이제 한 번 새로고침해 회복하지만
# (apps/web/src/components/chunkReload.ts) 보던 화면이 처음부터 다시 그려진다 — 옛 조각이 남아 있으면 열린 탭이 그대로 돈다.
# 해시 이름이라 새 빌드와 이름이 겹치면 내용도 같다(그래서 되돌릴 때 덮어쓰지 않는다).
#
# 보관 기준 — 보관함 사본의 수정 시각 = 그 조각이 마지막으로 '서비스 중인 빌드의 것'이었던 시각. 거기서 14일.
#   - save 는 dist/assets 중 이번 빌드가 쓴 파일(보관함에 없거나 보관함 사본보다 새것)만 복사하고 시각을 지금으로 찍는다.
#     지난번 restore 가 되돌려 놓은 옛 조각은 보관함 사본과 시각이 같아(되돌릴 때 시각째 옮긴다) 건너뛴다 — 건너뛰지 않으면
#     배포할 때마다 시각이 새로 찍혀 옛 조각이 영영 지워지지 않는다.
#   - restore 는 먼저 14일 넘게 시각이 안 바뀐 보관함 파일을 지우고(dist 에도 다시 안 놓는다), 남은 것 중 새 빌드에 없는
#     이름만 보관함과 같은 시각으로 되돌려 놓는다.
#
# 경로·기간은 환경 변수로 바꿀 수 있다(시험용):
#   WEB_ASSETS_DIR        기본 <저장소>/apps/web/dist/assets
#   WEB_ASSETS_ARCHIVE    기본 <저장소>/apps/web/.assets-archive (git 밖 — .gitignore)
#   WEB_ASSETS_KEEP_DAYS  기본 14

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSETS="${WEB_ASSETS_DIR:-$ROOT/apps/web/dist/assets}"
ARCHIVE="${WEB_ASSETS_ARCHIVE:-$ROOT/apps/web/.assets-archive}"
KEEP_DAYS="${WEB_ASSETS_KEEP_DAYS:-14}"

if [[ ! "$KEEP_DAYS" =~ ^[0-9]+$ ]]; then
  echo "WEB_ASSETS_KEEP_DAYS 는 0 이상의 정수여야 합니다: '$KEEP_DAYS'" >&2
  exit 2
fi

count_files() {
  if [[ -d "$1" ]]; then find "$1" -type f | wc -l | tr -d ' '; else echo 0; fi
}

save() {
  if [[ ! -d "$ASSETS" ]]; then
    echo "  옛 조각 보관: $ASSETS 없음 — 건너뜀(첫 빌드)"
    return 0
  fi
  mkdir -p "$ARCHIVE"
  local f rel dst added=0 refreshed=0 kept=0
  while IFS= read -r -d '' f; do
    rel="${f#"$ASSETS"/}"
    dst="$ARCHIVE/$rel"
    # -nt: 보관함에 없거나 보관함 사본보다 새것 = 이번 빌드가 쓴 파일. 되돌려 둔 옛 조각은 시각이 같아 여기 안 걸린다.
    if [[ "$f" -nt "$dst" ]]; then
      if [[ -e "$dst" ]]; then refreshed=$((refreshed + 1)); else added=$((added + 1)); fi
      mkdir -p "$(dirname "$dst")"
      cp -f "$f" "$dst"
      touch "$dst"   # 마지막으로 서비스한 시각 = 지금
    else
      kept=$((kept + 1))
    fi
  done < <(find "$ASSETS" -type f -print0)
  echo "  옛 조각 보관: 새로 ${added}개 · 시각 갱신 ${refreshed}개 · 되돌려 둔 옛 조각 ${kept}개는 시각 그대로 (보관함 $(count_files "$ARCHIVE")개)"
}

restore() {
  local f rel dst removed=0 restored=0
  if [[ -d "$ARCHIVE" ]]; then
    # 14일 넘게 시각이 안 바뀐 것 = 그동안 서비스 중인 빌드에 없던 옛 조각. 되돌리기 전에 지워 dist 에도 남기지 않는다.
    removed="$(find "$ARCHIVE" -type f -mmin +$((KEEP_DAYS * 24 * 60)) -print -delete | wc -l | tr -d ' ')"
    find "$ARCHIVE" -mindepth 1 -type d -empty -delete
  fi
  if [[ ! -d "$ASSETS" ]]; then
    echo "  옛 조각 되돌리기: $ASSETS 없음 — 건너뜀 · 14일 지나 지움 ${removed}개 (보관함 $(count_files "$ARCHIVE")개)"
    return 0
  fi
  if [[ -d "$ARCHIVE" ]]; then
    while IFS= read -r -d '' f; do
      rel="${f#"$ARCHIVE"/}"
      dst="$ASSETS/$rel"
      [[ -e "$dst" ]] && continue   # 새 빌드에도 있는 이름 — 해시가 같으니 내용도 같다. 덮어쓰지 않는다.
      mkdir -p "$(dirname "$dst")"
      cp "$f" "$dst"
      touch -r "$f" "$dst"          # 보관함 사본과 같은 시각 — 다음 save 가 '이번 빌드 것이 아님'을 알아본다.
      restored=$((restored + 1))
    done < <(find "$ARCHIVE" -type f -print0)
  fi
  echo "  옛 조각 되돌리기: ${restored}개 · 14일 지나 지움 ${removed}개 (보관함 $(count_files "$ARCHIVE")개)"
}

case "${1:-}" in
  save) save ;;
  restore) restore ;;
  *)
    echo "사용: bash ops/web-assets-keep.sh save|restore  (save: 웹 빌드 전, restore: 웹 빌드 뒤)" >&2
    exit 2
    ;;
esac

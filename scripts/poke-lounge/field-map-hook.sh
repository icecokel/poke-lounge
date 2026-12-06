#!/bin/sh
# Claude Code hook (.claude/settings.json, PostToolUse): after a tool call that changed the field
# map or its tile atlas (a build from the map editor, usually), runs check:field-map and hands any broken
# rule from FIELD_LAYERS.md straight back to Claude. Reads the hook's JSON on stdin.
cwd=$(jq -r '.cwd // empty' 2>/dev/null)
root=$(git -C "${cwd:-.}" rev-parse --show-toplevel 2>/dev/null) || exit 0
check="$root/scripts/poke-lounge/check-field-map.mjs"
[ -f "$check" ] || exit 0
stamp="$(git -C "$root" rev-parse --absolute-git-dir)/field-map-hook.stamp"
if [ ! -f "$stamp" ]; then
  touch "$stamp"
  exit 0
fi
changed=$(find "$root/apps/web/public/maps" "$root/apps/web/public/assets/poke-lounge/world" \
  "$root/scripts/poke-lounge" -type f -newer "$stamp" \
  \( -name '*.json' -o -name '*.png' -o -name '*.py' -o -name '*.mjs' \) 2>/dev/null | head -1)
[ -n "$changed" ] || exit 0
touch "$stamp"
if ! output=$(node "$check" 2>&1); then
  {
    echo "필드 지도가 FIELD_LAYERS.md 규칙을 어겼습니다. 지형은 칸 단위로 정하고(자유 곡선 금지), 고친 뒤 다음 작업으로 넘어가세요."
    echo "$output" | head -40
  } >&2
  exit 2
fi

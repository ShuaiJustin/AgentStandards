#!/usr/bin/env bash
set -euo pipefail

payload="$(cat)"
stop_hook_active="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(raw.replace(/^\uFEFF/, "")).stop_hook_active ? "true" : "false"); } catch (_) { process.stdout.write("false"); }
});
' 2>/dev/null || printf 'false')"

[[ "$stop_hook_active" != "true" ]] || exit 0

find_repo_root() {
  # Prefer nearest harness project root over parent monorepo git root.
  local start="${CODEX_WORKSPACE_ROOT:-${GROK_WORKSPACE_ROOT:-${CLAUDE_PROJECT_DIR:-${ROOT_HYGIENE_ROOT:-$(pwd)}}}}"
  if command -v realpath >/dev/null 2>&1; then
    start="$(realpath "$start" 2>/dev/null || printf '%s' "$start")"
  else
    start="$(cd "$start" 2>/dev/null && pwd || printf '%s' "$start")"
  fi
  local dir="$start"
  local i=0
  while [ "$i" -lt 16 ]; do
    if { [ -f "$dir/AGENTS.md" ] && [ -d "$dir/.grok/hooks" ]; } \
      || { [ -f "$dir/AGENTS.md" ] && [ -d "$dir/.agents" ]; } \
      || { [ -f "$dir/CLAUDE.md" ] && [ -d "$dir/.claude" ]; } \
      || { [ -f "$dir/AGENTS.md" ] && [ -d "$dir/.codex" ]; }; then
      printf '%s' "$dir"
      return 0
    fi
    local parent
    parent="$(dirname "$dir")"
    [ "$parent" = "$dir" ] && break
    dir="$parent"
    i=$((i + 1))
  done
  git -C "$start" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$start"
}
ROOT="$(find_repo_root)"
FLAG="$ROOT/.claude/evolution/review-needed.flag"
[[ -f "$FLAG" ]] || exit 0
if cmp -s "$FLAG" "$FLAG.notified" 2>/dev/null; then exit 0; fi
cp "$FLAG" "$FLAG.notified"

FLAG_PATH="$FLAG" node -e '
process.stdout.write(JSON.stringify({
  decision: "block",
  reason: `代码变更尚未完成独立审查：${process.env.FLAG_PATH}`,
}));
'

#!/usr/bin/env bash
set -euo pipefail

if [[ "${CLAUDE_AUTO_PUSH:-0}" != "1" ]]; then
  exit 0
fi

payload="$(cat)"
command="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(raw.replace(/^\uFEFF/, "")).tool_input?.command || ""); } catch (_) {}
});
' 2>/dev/null || true)"

if ! COMMAND_TEXT="$command" node -e '
const argument = "(?:\"[^\"]*\"|\\x27[^\\x27]*\\x27|\\S+)";
const valueOption = `(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\\s+|=)${argument}`;
const flagOption = "(?:-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks)";
const pattern = new RegExp(`(^|[;&|]\\s*|\\s)git(?:\\.exe)?(?:\\s+(?:${valueOption}|${flagOption}))*\\s+commit(?:\\s|$)`, "i");
const contextOverride = /(^|[;&|]\\s*|\\s)git(?:\\.exe)?[^\\r\\n;&|]*(?:\\s-C(?:\\s|=)|\\s--git-dir(?:\\s|=)|\\s--work-tree(?:\\s|=))/i;
const command = process.env.COMMAND_TEXT || "";
process.exit(pattern.test(command) && !contextOverride.test(command) ? 0 : 1);
'; then
  exit 0
fi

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
[[ -n "$ROOT" ]] || exit 0
cd "$ROOT"

branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
case "$branch" in
  main|master|production|release)
    echo "[claude 钩子] 保护分支不自动推送：$branch"
    exit 0
    ;;
  ""|HEAD)
    exit 0
    ;;
esac

git push


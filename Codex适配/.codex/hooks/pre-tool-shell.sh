#!/usr/bin/env bash
set -euo pipefail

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
cd "$ROOT"

VERIFY_CMD="${CODEX_VERIFY_CMD:-}"
payload="$(cat)"
command_text="${1:-}"

if [[ -n "$payload" ]]; then
  command_text="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(raw.replace(/^\uFEFF/, "")).tool_input?.command || ""); } catch (_) {}
});
' 2>/dev/null || printf '%s' "$command_text")"
fi

if [[ -z "$VERIFY_CMD" ]]; then
  exit 0
fi

if ! COMMAND_TEXT="$command_text" node -e '
const argument = "(?:\"[^\"]*\"|\\x27[^\\x27]*\\x27|\\S+)";
const valueOption = `(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\\s+|=)${argument}`;
const flagOption = "(?:-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks)";
const pattern = new RegExp(`(^|[;&|]\\s*|\\s)git(?:\\.exe)?(?:\\s+(?:${valueOption}|${flagOption}))*\\s+commit(?:\\s|$)`, "i");
process.exit(pattern.test(process.env.COMMAND_TEXT || "") ? 0 : 1);
'; then
  exit 0
fi

echo "[codex 钩子] 提交前运行验证：$VERIFY_CMD"
set +e
bash -lc "$VERIFY_CMD"
verify_exit=$?
set -e
if [[ "$verify_exit" -ne 0 ]]; then
  printf '[codex hook] Verification failed with exit code %s. Commit blocked.\n' "$verify_exit" >&2
  exit 2
fi

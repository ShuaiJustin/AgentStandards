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
SIGNALS="${CODEX_EVOLUTION_SIGNALS:-$ROOT/.codex/evolution/signals.jsonl}"

msg="${CODEX_USER_MESSAGE:-${1:-}}"
payload="$(cat)"

if [[ -z "$msg" && -n "$payload" ]]; then
  msg="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(raw.replace(/^\uFEFF/, "")).prompt || ""); } catch (_) {}
});
' 2>/dev/null || true)"
fi

msg="$(SIGNAL_MESSAGE="$msg" node -e '
const value = process.env.SIGNAL_MESSAGE || "";
process.stdout.write(value.replace(/[\r\n\t\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 500));
')"
[[ -n "$msg" ]] || exit 0

if printf '%s' "$msg" | grep -E '不对|不是这样|你没看|错了|漏了|以后要|下次|没有按规则|没按规则|根本没有|不起作用|没起作用' >/dev/null; then
  mkdir -p "$(dirname "$SIGNALS")"
  SIGNAL_MESSAGE="$msg" node -e '
const record = {
  time: new Date().toISOString(),
  source: "user",
  message: process.env.SIGNAL_MESSAGE || "",
};
process.stdout.write(`${JSON.stringify(record)}\n`);
' >> "$SIGNALS"
fi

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

if [[ -s "$SIGNALS" ]]; then
  count="$(wc -l < "$SIGNALS" | tr -d ' ')"
  printf '%s' "[codex 钩子] 待处理进化信号：$count。请使用 evolution-engine 审阅。" | node -e 'let text="";process.stdin.setEncoding("utf8");process.stdin.on("data",x=>text+=x);process.stdin.on("end",()=>process.stdout.write(JSON.stringify({continue:true,hookSpecificOutput:{hookEventName:"SessionStart",additionalContext:text}})));'
fi

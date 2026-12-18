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
payload="$(cat)"
file_path="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(raw.replace(/^\uFEFF/, "")).tool_input || {};
    process.stdout.write(input.file_path || input.notebook_path || "");
  } catch (_) {}
});
' 2>/dev/null || true)"
code_pattern='\.(c|h|cc|hh|cpp|hpp|cxx|hxx|m|mm|swift|kt|kts|java|cs|fs|fsx|vb|go|rs|py|pyi|js|jsx|mjs|cjs|ts|tsx|vue|svelte|php|rb|scala|sc|sh|bash|zsh|fish|ps1|psm1|psd1|sql|graphql|gql|proto|css|scss|sass|less|html|htm|xml|xaml|razor|cshtml|toml|yaml|yml)$|(^|[[:space:]/\\])(Dockerfile|Containerfile|Makefile|CMakeLists\.txt|Jenkinsfile)$'

if printf '%s' "$file_path" | grep -Ei "$code_pattern" >/dev/null || git -C "$ROOT" status --short 2>/dev/null | grep -Ei "$code_pattern" >/dev/null; then
  mkdir -p "$ROOT/.claude/evolution"
  printf '需要审查：代码变更于 %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$ROOT/.claude/evolution/review-needed.flag"
fi


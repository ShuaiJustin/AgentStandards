#!/usr/bin/env bash
set -euo pipefail

if [[ "${CODEX_AUTO_PUSH:-0}" != "1" ]]; then
  exit 0
fi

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

if ! COMMAND_TEXT="$command_text" node -e '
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

evidence="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try {
    const response = JSON.parse(raw.replace(/^\uFEFF/, "")).tool_response;
    const text = typeof response === "string" ? response : JSON.stringify(response ?? "");
    const codes = [...text.matchAll(/(?:Process exited with code|Exit code:)\s*(-?\d+)/g)];
    let exitCode = codes.length ? Number(codes[codes.length - 1][1]) : null;
    if (response && typeof response === "object") {
      for (const key of ["exit_code", "exitCode", "status_code", "statusCode"]) {
        if (Number.isInteger(Number(response[key]))) exitCode = Number(response[key]);
      }
      if (exitCode === null && typeof response.success === "boolean") exitCode = response.success ? 0 : 1;
    }
    const commit = text.match(/^\[[^\]\r\n]*\s+([0-9a-f]{7,40})\]\s/im);
    process.stdout.write(`${exitCode !== null && exitCode !== 0 ? "failure" : "ok"}\t${commit?.[1] || ""}`);
  } catch (_) { process.stdout.write("failure\t"); }
});
' 2>/dev/null || printf 'failure\t')"
IFS=$'\t' read -r response_status commit_hash <<< "$evidence"
[[ "$response_status" == "ok" && -n "$commit_hash" ]] || exit 0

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

head="$(git rev-parse HEAD 2>/dev/null || true)"
[[ -n "$head" && "$head" == "$commit_hash"* ]] || exit 0

branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
case "$branch" in
  main|master|production|release)
    echo "[codex 钩子] 保护分支不自动推送：$branch"
    exit 0
    ;;
  ""|HEAD)
    exit 0
    ;;
esac

git push

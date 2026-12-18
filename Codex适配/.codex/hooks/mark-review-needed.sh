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
[[ -n "$payload" ]] || exit 0

tool_name="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(raw.replace(/^\uFEFF/, "")).tool_name || ""); } catch (_) {}
});
' 2>/dev/null || true)"
command_text="$(printf '%s' "$payload" | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try {
    const command = JSON.parse(raw.replace(/^\uFEFF/, "")).tool_input?.command || "";
    function mutationText(text, dialect = "bash", depth = 0) {
      const singleQuote = String.fromCharCode(39);
      const words = [];
      const masked = [];
      let word = "", quote = "", active = false;
      const pushWord = () => {
        if (active) words.push(word);
        word = "";
        active = false;
      };
      for (let i = 0; i < text.length; i += 1) {
        const character = text[i], next = text[i + 1];
        const escape = (dialect === "powershell" && character === "`" && quote !== singleQuote) ||
          (dialect !== "powershell" && character === "\\" && quote !== singleQuote);
        if (escape && next !== undefined) {
          masked.push(character, next === ">" ? " " : next);
          word += next;
          active = true;
          i += 1;
          continue;
        }
        if (quote) {
          if (character === quote) {
            if (dialect === "powershell" && quote === singleQuote && next === singleQuote) {
              masked.push(character, next);
              word += character;
              i += 1;
            } else {
              masked.push(character);
              quote = "";
            }
          } else {
            masked.push(character === ">" ? " " : character);
            word += character;
          }
          continue;
        }
        if (character === singleQuote || character === "\"") {
          quote = character;
          active = true;
          masked.push(character);
          continue;
        }
        if (/\s/.test(character) || ";|&(){}<>".includes(character)) {
          pushWord();
          if (!/\s/.test(character)) words.push(character);
          masked.push(character);
          continue;
        }
        active = true;
        word += character;
        masked.push(character);
      }
      pushWord();
      let result = masked.join("");
      if (depth < 4) for (let s = 0; s < words.length; s += 1) {
        const shell = words[s].replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
        if (!/^(powershell|pwsh|cmd|bash|sh|zsh|dash|ksh)$/.test(shell)) continue;
        const childDialect = /^(powershell|pwsh)$/.test(shell) ? "powershell" : shell === "cmd" ? "cmd" : "bash";
        for (let j = s + 1; j + 1 < words.length; j += 1) {
          if (/^[;|&(){}<>]$/.test(words[j])) break;
          const option = childDialect === "powershell" ? /^-(command|c)$/i.test(words[j]) :
            childDialect === "cmd" ? /^\/c$/i.test(words[j]) : /^-[a-zA-Z]*c[a-zA-Z]*$/.test(words[j]);
          if (option) {
            result += "\n" + mutationText(words[j + 1], childDialect, depth + 1);
            break;
          }
        }
      }
      return result.replace(/(?:\d+|\*)?>&\d+(?=$|[\s;|&)\]}])/g, "");
    }
    // Ignore redirects inside argument strings, but inspect explicit child shells.
    process.stdout.write(mutationText(command));
  } catch (_) {}
});
' 2>/dev/null || true)"

code_pattern='\.(c|h|cc|hh|cpp|hpp|cxx|hxx|m|mm|swift|kt|kts|java|cs|fs|fsx|vb|go|rs|py|pyi|js|jsx|mjs|cjs|ts|tsx|vue|svelte|php|rb|scala|sc|sh|bash|zsh|fish|ps1|psm1|psd1|sql|graphql|gql|proto|css|scss|sass|less|html|htm|xml|xaml|razor|cshtml|toml|yaml|yml)([^[:alnum:]_]|$)|(^|[[:space:]/\\])(Dockerfile|Containerfile|Makefile|CMakeLists\.txt|Jenkinsfile)([^[:alnum:]_]|$)'
shell_mutation_pattern='sed[[:space:]]+-i|perl[[:space:]]+-pi|git[[:space:]]+(apply|checkout|restore|reset|clean|mv|rm)|(^|[;&|()[:space:]])(move|mv|copy|cp|remove-item|set-content|add-content|out-file|tee|tee-object)([[:space:]]|$)|>>?|npm[[:space:]]+run[[:space:]]+(format|fix)|pnpm.*(format|fix)'

should_mark=0
if [[ "$tool_name" == "apply_patch" ]] && printf '%s' "$command_text" | grep -Ei "$code_pattern" >/dev/null; then
  should_mark=1
elif [[ "$tool_name" == "Bash" ]] && printf '%s' "$command_text" | grep -E "$code_pattern" >/dev/null && printf '%s' "$command_text" | grep -Ei "$shell_mutation_pattern" >/dev/null; then
  should_mark=1
fi

[[ "$should_mark" == "1" ]] || exit 0

if [[ "$tool_name" == "apply_patch" ]]; then
  helper="$(dirname "${BASH_SOURCE[0]}")/patch-outside-root.cjs"
  if decision="$(printf '%s' "$payload" | node "$helper" "$ROOT" 2>/dev/null)" && [[ "$decision" == "outside" ]]; then
    exit 0
  fi
fi

FLAG="${CODEX_REVIEW_NEEDED_FLAG:-$ROOT/.codex/evolution/review-needed.flag}"
mkdir -p "$(dirname "$FLAG")"
printf '需要审查：本次代码写入发生于 %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$FLAG"

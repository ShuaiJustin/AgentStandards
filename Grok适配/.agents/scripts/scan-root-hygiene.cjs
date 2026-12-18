#!/usr/bin/env node
/**
 * Root hygiene scanner/guard for AI harness 3.5.1
 * Modes:
 *   scan   - list root pollution (default; exit 0)
 *   guard  - PreToolUse: block creating root temp/pollution files (exit 2)
 * Env:
 *   ROOT_HYGIENE_ROOT - override repo root
 *   ROOT_HYGIENE_MODE - scan|guard
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function repoRoot(start) {
  const fromEnv =
    process.env.ROOT_HYGIENE_ROOT ||
    process.env.GROK_WORKSPACE_ROOT ||
    process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv && fs.existsSync(fromEnv)) return path.resolve(fromEnv);
  const cwd = path.resolve(start || process.cwd());
  // Prefer nearest harness project over parent monorepo git root.
  let dir = cwd;
  for (let i = 0; i < 16; i += 1) {
    if (
      fs.existsSync(path.join(dir, ".grok", "hooks")) ||
      (fs.existsSync(path.join(dir, "AGENTS.md")) && fs.existsSync(path.join(dir, ".agents"))) ||
      (fs.existsSync(path.join(dir, "CLAUDE.md")) && fs.existsSync(path.join(dir, ".claude"))) ||
      (fs.existsSync(path.join(dir, "AGENTS.md")) && fs.existsSync(path.join(dir, ".codex")))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  return cwd;
}

const ALLOW_ROOT_EXACT = new Set([
  "agents.md", "claude.md", "readme.md", "readme", "license", "license.md", "licence",
  "makefile", "dockerfile", "containerfile", "cmakelists.txt", "package.json",
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb",
  "go.mod", "go.sum", "cargo.toml", "cargo.lock", "pyproject.toml", "poetry.lock",
  "requirements.txt", "setup.py", "setup.cfg", "pipfile", "pipfile.lock",
  "composer.json", "composer.lock", "gemfile", "gemfile.lock", "build.gradle",
  "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "pom.xml",
  "tsconfig.json", "jsconfig.json", "vite.config.ts", "vite.config.js",
  "vitest.config.ts", "vitest.config.js", "playwright.config.ts", "playwright.config.js",
  "eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", ".eslintrc.js",
  "tailwind.config.js", "tailwind.config.ts", "postcss.config.js", "next.config.js",
  "next.config.mjs", "nuxt.config.ts", "astro.config.mjs", "svelte.config.js",
  "webpack.config.js", "rollup.config.js", "babel.config.js", "jest.config.js",
  "jest.config.ts", "turbo.json", "nx.json", "lerna.json", "docker-compose.yml",
  "docker-compose.yaml", "compose.yml", "compose.yaml", "codecov.yml", "codecov.yaml",
  "product-spec.md", "product-spec-changelog.md", "design-brief.md", "dev-plan.md",
  "使用说明.md", "ponytail-after-install.md", "ponytail-license", "caveman-license",
  ".gitignore", ".gitattributes", ".dockerignore", ".editorconfig", ".npmrc",
  ".nvmrc", ".node-version", ".python-version", ".env", ".env.example",
  ".env.local", ".env.development", ".env.production", ".env.dev",
  ".env.production.example", "index.html", "main.go", "main.py", "app.py",
]);

const ALLOW_ROOT_PREFIX = [
  "readme", "license", "licence", "changelog", "contributing", "security",
  "code_of_conduct", "authors", "notice", "copying", "third_party",
];

const POLLUTION_NAME = /^(?:_ux_|_e2e_|_tmp|_temp|_scratch|_debug|_scan|_fix_|tmp_|temp_|debug_|scratch_|test_out|vitest-out|jest-out|pytest-out|npm-debug|yarn-error)/i;
const POLLUTION_EXT = /\.(?:tmp|bak|orig|swp|swo|log|out|pid|coverage)$/i;
const NUMBERED_SCAN = /^(?:_?[a-z]+_scan|_scan)\d+\.(?:py|js|ts|mjs|cjs|ps1|sh)$/i;
const ROOT_TEMP_CODE = /^(?:_.*|tmp.*|temp.*|scratch.*|debug.*)\.(?:py|js|ts|tsx|jsx|mjs|cjs|ps1|sh|rb|go|java|cs)$/i;

function isHidden(name) {
  return name.startsWith(".");
}

function isAllowedRootFile(name) {
  if (isHidden(name)) return true;
  const lower = name.toLowerCase();
  if (ALLOW_ROOT_EXACT.has(lower)) return true;
  if (ALLOW_ROOT_PREFIX.some((p) => lower === p || lower.startsWith(p + ".") || lower.startsWith(p + "-"))) return true;
  if (/^readme(\.|$)/i.test(name)) return true;
  if (/^license/i.test(name) || /^licence/i.test(name)) return true;
  if (/^dockerfile/i.test(name) || /^docker-compose/i.test(name)) return true;
  if (/^\.env(\.|$)/i.test(name)) return true;
  return false;
}

function isPollutionName(name) {
  if (isAllowedRootFile(name)) return false;
  if (POLLUTION_NAME.test(name)) return true;
  if (POLLUTION_EXT.test(name)) return true;
  if (NUMBERED_SCAN.test(name)) return true;
  if (ROOT_TEMP_CODE.test(name)) return true;
  // numbered one-off scripts like foo2.py at root that start with underscore
  if (/^_.*\d+\.(?:py|js|ts|mjs|cjs)$/i.test(name)) return true;
  return false;
}

function isRootRelative(filePath, root) {
  if (!filePath) return false;
  const normalized = path.normalize(String(filePath).replace(/\\/g, "/"));
  // reject absolute outside later; treat bare filename as root
  const abs = path.isAbsolute(normalized)
    ? path.normalize(normalized)
    : path.normalize(path.join(root, normalized));
  const rel = path.relative(root, abs).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  if (rel.includes("/")) return false;
  return true;
}

function extractPathsFromPatch(text) {
  const paths = [];
  if (!text) return paths;
  const patterns = [
    /^\+\+\+\s+[ab]\/(.+)$/gm,
    /^\*\*\*\s+Add File:\s*(.+)$/gm,
    /^\*\*\*\s+Update File:\s*(.+)$/gm,
    /^\*\*\*\s+Delete File:\s*(.+)$/gm,
    /^diff --git a\/(.+?) b\/(.+)$/gm,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[2]) paths.push(m[2].trim());
      else if (m[1]) paths.push(m[1].trim());
    }
  }
  return paths;
}

function extractPathsFromShell(command) {
  const paths = [];
  if (!command) return paths;
  const patterns = [
    /(?:Set-Content|Add-Content|Out-File|New-Item|ni|echo|cat|tee|touch|printf)\s+(?:-LiteralPath\s+|Path\s+|>)?\s*['"]?([^'"\s|;&]+)/gi,
    />\s*['"]?([^'"\s|;&]+)/g,
    /(?:cp|copy|mv|move|install)\s+[^\r\n]*\s+['"]?([^'"\s|;&]+)/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(command)) !== null) {
      if (m[1]) paths.push(m[1]);
    }
  }
  return paths;
}

function scanRoot(root) {
  const findings = [];
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return findings;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (isPollutionName(name)) {
      findings.push({ name, reason: "temp-or-debug-root-file" });
      continue;
    }
    // loose root code/docs that are not allowlisted entrypoints
    // Only treat clearly temporary/debug root scripts as pollution beyond name heuristics.
    if (!isAllowedRootFile(name) && /^(?:_|tmp|temp|scratch|debug|scan|fix[_-])/i.test(name) && /\.(?:py|js|ts|tsx|jsx|mjs|cjs|ps1|sh|rb)$/i.test(name)) {
      findings.push({ name, reason: "unplaced-root-script" });
    }
  }
  return findings;
}

function readPayload() {
  try {
    const raw = fs.readFileSync(0, "utf8");
    if (!raw.trim()) return {};
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
}

function modeFromArgv() {
  return (process.env.ROOT_HYGIENE_MODE || process.argv[2] || "scan").toLowerCase();
}

function reportScan(findings, root) {
  if (!findings.length) {
    process.stdout.write("[root-hygiene] OK: no root pollution detected.\n");
    return;
  }
  const names = findings.slice(0, 30).map((f) => f.name);
  const extra = findings.length > 30 ? ` (+${findings.length - 30} more)` : "";
  process.stdout.write(
    `[root-hygiene] WARN: ${findings.length} root pollution file(s) in ${root}: ${names.join(", ")}${extra}. ` +
      `Use project-hygiene: move to scripts/tests/docs or delete temps; do not add more root one-offs.\n`
  );
}

function guard(payload, root) {
  const tool = String(payload.tool_name || payload.toolName || "");
  const input = payload.tool_input || payload.toolInput || {};
  const candidates = [];

  const direct =
    input.file_path ||
    input.filePath ||
    input.path ||
    input.notebook_path ||
    input.notebookPath ||
    "";
  if (direct) candidates.push(String(direct));

  const patchText = [input.input, input.patch, input.command, input.content]
    .filter(Boolean)
    .map(String)
    .join("\n");
  candidates.push(...extractPathsFromPatch(patchText));

  if (/bash|shell|powershell|cmd/i.test(tool) || input.command) {
    candidates.push(...extractPathsFromShell(String(input.command || "")));
  }

  const blocked = [];
  for (const candidate of candidates) {
    if (!isRootRelative(candidate, root)) continue;
    const base = path.basename(candidate);
    if (isPollutionName(base) || ROOT_TEMP_CODE.test(base) || /^(?:_|tmp|temp|scratch|debug)/i.test(base)) {
      if (!isAllowedRootFile(base)) blocked.push(base);
    } else if (!isAllowedRootFile(base) && /\.(?:log|tmp|bak|out)$/i.test(base)) {
      blocked.push(base);
    } else if (!isAllowedRootFile(base) && /^(?:_|tmp|temp|scratch|debug|scan|fix[_-]).*\.(?:py|js|ts|mjs|cjs|ps1|sh|md|txt)$/i.test(base)) {
      blocked.push(base);
    }
  }

  if (!blocked.length) return 0;
  const unique = [...new Set(blocked)];
  const msg =
    `[root-hygiene] BLOCKED root pollution write: ${unique.join(", ")}. ` +
    `Put scripts in scripts/ or tools/, tests in tests/, docs in Docs/docs/, temps in OS temp. ` +
    `Root only allows entry files (README, package.json, AGENTS.md, Product-Spec, etc.).`;
  process.stderr.write(msg + "\n");
  // Claude decision JSON if useful
  try {
    process.stdout.write(JSON.stringify({
      decision: "block",
      reason: msg,
      systemMessage: msg,
    }));
  } catch {
    // ignore
  }
  return 2;
}

function main() {
  const mode = modeFromArgv();
  const payload = mode === "guard" ? readPayload() : {};
  const cwd = path.resolve(
    typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd()
  );
  const root = repoRoot(cwd);

  if (mode === "guard") {
    process.exit(guard(payload, root));
  }

  const findings = scanRoot(root);
  reportScan(findings, root);
  process.exit(0);
}

main();
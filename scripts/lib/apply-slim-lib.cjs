#!/usr/bin/env node
/**
 * Shared slim-layout apply logic for Grok / Codex / Claude-Code / WorkBuddy / DeepSeek Harness / Antigravity.
 * Used by apply-to-project.cjs and per-adapter wrappers.
 */
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { spawnSync } = require("child_process");

const DOC_NAMES = [
  "使用说明.md",
  "Product-Spec.md",
  "Product-Spec-CHANGELOG.md",
  "Design-Brief.md",
  "DEV-PLAN.md",
  "ponytail-after-install.md",
  "PONYTAIL-LICENSE",
  "CAVEMAN-LICENSE",
];

const EXCLUDE_BLOCK = `
# --- AI harness local (apply-to-project; do not commit) ---
**/AGENTS.md
**/CLAUDE.md
**/.agents/
**/.grok/
**/.codex/
**/.claude/
**/.workbuddy/
**/.dsh/README.md
**/.codex-plugin/
**/.claude-plugin/
**/docs/ai-harness/
**/docs/AI-DOCS.md
**/docs/grok-harness-使用说明.md
`;

function parseArgs(argv) {
  const args = argv.slice();
  const values = new Set(["--target", "--source", "--adapters"]);
  const flags = new Set(["--dry-run", "--with-docs", "--no-clean", "--keep-agents-md", "--keep-claude-md", "--no-exclude", "--no-validate"]);
  for (let i = 0; i < args.length; i++) {
    if (values.has(args[i])) {
      if (!args[i + 1] || !args[i + 1].trim() || args[i + 1].startsWith("-")) throw new Error(`Missing value for ${args[i]}`);
      i++;
    } else if (!flags.has(args[i])) throw new Error(`Unknown option: ${args[i]}`);
  }
  function flag(name) {
    return args.includes(name);
  }
  function opt(name, fallback) {
    const i = args.indexOf(name);
    if (i >= 0 && args[i + 1] && !String(args[i + 1]).startsWith("-")) return args[i + 1];
    return fallback;
  }
  return {
    dryRun: flag("--dry-run"),
    withDocs: flag("--with-docs"),
    noClean: flag("--no-clean"),
    keepAgentsMd: flag("--keep-agents-md"),
    keepClaudeMd: flag("--keep-claude-md"),
    noExclude: flag("--no-exclude"),
    noValidate: flag("--no-validate"),
    source: opt("--source", ""),
    target: opt("--target", ""),
    adapters: String(opt("--adapters", "all"))
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  };
}

function note(msg) {
  console.log(msg);
}

function ensureDir(dir, dry) {
  if (dry) {
    note(`mkdir ${dir}`);
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dst, dry, label, sync, content) {
  if (sync) {
    const key = path.relative(sync.target, dst).split(path.sep).join("/");
    const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    const incomingHash = content === undefined ? hash(src) : createHash('sha256').update(content).digest('hex');
    if (fs.existsSync(dst)) {
      const currentHash = hash(dst);
      if (currentHash !== incomingHash && currentHash !== sync.files[key]) {
        sync.conflicts.add(key);
        const candidate = path.join(sync.target, ".agents", "incoming", key);
        ensureDir(path.dirname(candidate), dry);
        if (!dry && (!fs.existsSync(candidate) || hash(candidate) !== incomingHash)) {
          if (content === undefined) fs.copyFileSync(src, candidate);
          else fs.writeFileSync(candidate, content, 'utf8');
        }
        note(`[conflict] kept ${key}; template staged in .agents/incoming/${key}`);
        return;
      }
    }
    sync.files[key] = incomingHash;
    if (fs.existsSync(dst) && hash(dst) === incomingHash) return;
  }
  ensureDir(path.dirname(dst), dry);
  if (dry) {
    note(`copy ${label || src} → ${dst}`);
    return;
  }
  if (content === undefined) fs.copyFileSync(src, dst);
  else fs.writeFileSync(dst, content, 'utf8');
  note(`copy → ${path.basename(path.dirname(dst))}/${path.basename(dst)}`);
}

function copyDir(src, dst, dry, { skipNames = new Set(), sync } = {}) {
  if (!fs.existsSync(src)) return;
  ensureDir(dst, dry);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skipNames.has(ent.name)) continue;
    if (ent.name === "node_modules" || ent.name === ".git") continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d, dry, { skipNames, sync });
    else if (ent.isFile()) copyFile(s, d, dry, ent.name, sync);
  }
  if (!dry) note(`sync dir → ${path.basename(dst)}`);
}

function backupIfExists(filePath, backupDir, dry) {
  if (!fs.existsSync(filePath)) return null;
  ensureDir(backupDir, dry);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(backupDir, `${path.basename(filePath)}.${stamp}.bak`);
  if (dry) {
    note(`backup ${filePath}`);
    return dest;
  }
  fs.copyFileSync(filePath, dest);
  note(`backup → ${path.basename(dest)}`);
  return dest;
}

function writeText(filePath, text, dry) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath).equals(Buffer.from(text, 'utf8'))) return;
  ensureDir(path.dirname(filePath), dry);
  if (dry) {
    note(`write ${filePath} (${text.length}b)`);
    return;
  }
  fs.writeFileSync(filePath, text, "utf8");
  note(`write ${path.basename(filePath)}`);
}

function findGitRoot(start) {
  let dir = start;
  for (let i = 0; i < 16; i++) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function ensureExclude(gitRoot, target, dry, noExclude) {
  if (noExclude || !gitRoot) return;
  const result = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"], {
    cwd: gitRoot, encoding: "utf8", windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`Cannot resolve git exclude: ${result.stderr || result.error}`);
  const excludePath = result.stdout.trim();
  ensureDir(path.dirname(excludePath), dry);
  let cur = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, "utf8") : "";
  if (cur.includes("apply-to-project") || cur.includes("AI harness local")) {
    const missing = ['**/.workbuddy/', '**/.dsh/README.md'].filter(rule => !cur.split(/\r?\n/).includes(rule));
    if (missing.length) {
      if (dry) note(`append adapter excludes ${excludePath}`);
      else fs.appendFileSync(excludePath, (cur.endsWith('\n') ? '' : '\n') + missing.join('\n') + '\n', 'utf8');
    }
    note("exclude already has AI harness block");
    return;
  }
  if (!cur.endsWith("\n") && cur.length) cur += "\n";
  if (dry) {
    note(`append exclude ${excludePath}`);
    return;
  }
  fs.writeFileSync(excludePath, cur + EXCLUDE_BLOCK.trimStart(), "utf8");
  note("updated .git/info/exclude");
}

function writeAiDocsIndex(target, dry) {
  const text = `# AI 过程文档索引

本项目由 \`apply-to-project\`（六端统一精简安装）安装/更新。

## 运行时（点目录）

| 路径 | 用途 |
| --- | --- |
| \`AGENTS.md\` | Grok / Codex / WorkBuddy / DeepSeek Harness 主规则 |
| \`CLAUDE.md\` | Claude Code 主规则（若安装） |
| \`.agents/\` | 共享技能与脚本（唯一技能正文） |
| \`.grok/\` | Grok hooks / agents / commands |
| \`.codex/\` | Codex 运行时 |
| \`.claude/\` | Claude 运行时 |
| \`.workbuddy/\` | WorkBuddy 技能入口与状态（客户端会话数据同目录共存） |
| \`.dsh/README.md\` | DeepSeek Harness 适配说明 |
| \`.agents/AGENTS.md\` | Antigravity 完整原生持续规则 |
| \`.agents/antigravity.json\` | Antigravity 受管映射账本（非客户端配置） |

## 过程文档

\`docs/ai-harness/\` — Product-Spec、Design-Brief、DEV-PLAN、使用说明、许可证等

## 禁止再出现在根目录

- \`skills/\` → \`.agents/skills/\`
- \`commands/\` → \`.grok/commands/\` 或 \`.codex/commands/\`
- \`hooks/\` → 各端 \`.xxx/hooks/\`
- 模板品牌 \`assets/\`
`;
  writeText(path.join(target, "docs", "AI-DOCS.md"), text, dry);
}

function detectAdapterRoot(kind, explicit, kitRoot) {
  if (explicit) {
    if (!fs.existsSync(explicit) || !fs.statSync(explicit).isDirectory()) throw new Error(`Invalid explicit source: ${explicit}`);
    return path.resolve(explicit);
  }
  const map = {
    grok: "Grok适配",
    codex: "Codex适配",
    claude: "Claude-Code适配",
    workbuddy: "WorkBuddy适配",
    dsh: "DeepSeek-Harness适配",
    antigravity: "Antigravity适配",
  };
  const name = map[kind];
  if (!name) throw new Error(`unknown adapter ${kind}`);
  const candidate = path.join(kitRoot, name);
  if (fs.existsSync(candidate)) return candidate;
  return null;
}

function markerOk(kind, root) {
  if (!root || !fs.existsSync(root)) return false;
  if (kind === "antigravity") {
    try {
      return ['AGENTS.md', 'AGENTS-entry.md'].every(file => fs.statSync(path.join(root, file), {throwIfNoEntry:false})?.isFile()) &&
        JSON.parse(fs.readFileSync(path.join(root, 'adapter.json'), 'utf8')).adapter === 'antigravity';
    } catch { return false; }
  }
  if (kind === "grok") return fs.existsSync(path.join(root, ".grok"));
  if (kind === "codex") return fs.existsSync(path.join(root, ".codex"));
  if (kind === "claude")
    return (
      fs.existsSync(path.join(root, ".claude")) ||
      fs.existsSync(path.join(root, "CLAUDE.md"))
    );
  if (kind === "workbuddy") return fs.existsSync(path.join(root, ".workbuddy"));
  if (kind === "dsh") {
    return [".dsh/README.md", "AGENTS.md"].every(rel =>
      fs.statSync(path.join(root, rel), {throwIfNoEntry:false})?.isFile());
  }
  return false;
}

// Names alone do not establish ownership. Only migrate byte-identical template files.
function cleanFatRoot(target, dry, noClean, sources = []) {
  if (noClean) return;
  const equal = (a, b) => fs.existsSync(a) && fs.existsSync(b) &&
    fs.lstatSync(a).isFile() && fs.lstatSync(b).isFile() &&
    fs.readFileSync(a).equals(fs.readFileSync(b));
  for (const dir of ["skills", "commands", "hooks", "assets", ".codex-plugin", ".claude-plugin"]) {
    const root = path.join(target, dir);
    if (!fs.existsSync(root) || !fs.lstatSync(root).isDirectory()) continue;
    function visit(current) {
      for (const entry of fs.readdirSync(current, {withFileTypes: true})) {
        const file = path.join(current, entry.name);
        if (entry.isDirectory()) { visit(file); continue; }
        if (!entry.isFile()) continue;
        const rel = path.relative(target, file);
        if (!sources.some(source => equal(file, path.join(source, rel)))) continue;
        const dest = path.join(target, "docs", "ai-harness", "legacy-root", rel);
        // Preserve prior archives as well as current files if they differ.
        if (fs.existsSync(dest) && !equal(file, dest)) continue;
        if (dry) note(`archive ${rel} → ${dest}`);
        else { ensureDir(path.dirname(dest), false); fs.copyFileSync(file, dest); fs.unlinkSync(file); }
      }
      if (!dry && fs.readdirSync(current).length === 0) fs.rmdirSync(current);
    }
    visit(root);
  }
  for (const name of DOC_NAMES) {
    const file = path.join(target, name);
    if (!sources.some(source => equal(file, path.join(source, name)))) continue;
    const dest = path.join(target, "docs", "ai-harness", name);
    if (fs.existsSync(dest) && !equal(file, dest)) continue;
    if (dry) note(`move ${name} → docs/ai-harness/`);
    else { ensureDir(path.dirname(dest), false); fs.copyFileSync(file, dest); fs.unlinkSync(file); }
  }
}

function installRules(src, dst, kind, backupDir, dry) {
  if (!fs.existsSync(src)) return;
  const start = `<!-- ai-harness:${kind}:start -->`;
  const end = `<!-- ai-harness:${kind}:end -->`;
  const template = fs.readFileSync(src, "utf8").replace(/^\uFEFF/, "");
  const block = `${start}\n${template.trim()}\n${end}`;
  let current = fs.existsSync(dst) ? fs.readFileSync(dst, "utf8") : "";
  const first = current.indexOf(start), last = current.indexOf(end);
  if ((first >= 0) !== (last >= 0) || (first >= 0 && last < first)) throw new Error(`Broken managed rule markers: ${dst}`);
  const merged = first >= 0
    ? current.slice(0, first) + block + current.slice(last + end.length)
    : current + (current.endsWith("\n") || !current ? "" : "\n") + "\n" + block + "\n";
  if (merged === current) return;
  backupIfExists(dst, backupDir, dry);
  writeText(dst, merged, dry);
}

function applyDocs(source, target, dry, withDocs) {
  const aiHarness = path.join(target, "docs", "ai-harness");
  if (withDocs) {
    ensureDir(aiHarness, dry);
    for (const name of DOC_NAMES) {
      const s = path.join(source, name);
      if (fs.existsSync(s) && !fs.existsSync(path.join(aiHarness, name))) copyFile(s, path.join(aiHarness, name), dry, name);
    }
    if (!fs.existsSync(path.join(target, "docs", "AI-DOCS.md"))) writeAiDocsIndex(target, dry);
    return;
  }
  if (!fs.existsSync(path.join(target, "docs", "AI-DOCS.md"))) {
    writeAiDocsIndex(target, dry);
  }
  const hasUsage =
    fs.existsSync(path.join(target, "使用说明.md")) ||
    fs.existsSync(path.join(aiHarness, "使用说明.md")) ||
    fs.existsSync(path.join(target, "docs", "grok-harness-使用说明.md"));
  if (!hasUsage && fs.existsSync(path.join(source, "使用说明.md"))) {
    ensureDir(aiHarness, dry);
    copyFile(
      path.join(source, "使用说明.md"),
      path.join(aiHarness, "使用说明.md"),
      dry,
      "使用说明.md"
    );
  }
}

/**
 * @param {'grok'|'codex'|'claude'|'workbuddy'|'dsh'|'antigravity'} kind
 * @param {string} source adapter template root
 * @param {string} target project root
 * @param {object} opts
 */
function applyAdapter(kind, source, target, opts) {
  const dry = !!opts.dryRun;
  const backupDir = opts.backupDir || path.join(target, ".agents", "backups");
  ensureDir(backupDir, dry);

  note(`[apply-${kind}] source=${source}`);
  note(`[apply-${kind}] target=${target}`);

  // shared .agents
  const localAgents = path.join(source, ".agents");
  // The adapters' identically named validator scripts check different full
  // source packages. A slim project gets one installed-layout compatibility
  // entry below, rather than whichever adapter happens to be copied last.
  const skipNames = new Set(["backups", "incoming", "install-manifest.json", "validate-template.mjs"]);
  // Source wrappers and generated project redirectors have different bodies.
  // Install the final project form once below, without transient replacements.
  if (opts.projectRedirectors) {
    for (const name of ['apply-to-project.cjs', 'apply-codex-template.cjs', 'apply-claude-template.cjs',
      'apply-grok-template.cjs', 'apply-workbuddy-template.cjs', 'apply-dsh-template.cjs', 'apply-antigravity-template.cjs']) skipNames.add(name);
  }
  if (fs.existsSync(localAgents)) {
    copyDir(localAgents, path.join(target, ".agents"), dry, { skipNames, sync: opts.sync });
  } else if ((kind === "dsh" || kind === "antigravity") && opts.sharedSource) {
    // Reuse the common skill bodies and tooling from the kit's canonical source.
    const shared = path.join(opts.sharedSource, ".agents");
    for (const name of ["plugins", "apply-codex-template.cjs", "validate-template.mjs"]) skipNames.add(name);
    copyDir(shared, path.join(target, ".agents"), dry, { skipNames, sync: opts.sync });
  }
  ensureDir(backupDir, dry);

  if (kind === "grok") {
    const srcAgents = path.join(source, "AGENTS.md");
    const dstAgents = path.join(target, "AGENTS.md");
    if (fs.existsSync(srcAgents) && !opts.keepAgentsMd) {
      installRules(srcAgents, dstAgents, kind, backupDir, dry);
    } else if (opts.keepAgentsMd) note("keep AGENTS.md");

    copyDir(path.join(source, ".grok"), path.join(target, ".grok"), dry, { sync: opts.sync });
    // commands md → .grok/commands
    const srcCmd = path.join(source, "commands");
    const dstCmd = path.join(target, ".grok", "commands");
    if (fs.existsSync(srcCmd)) {
      ensureDir(dstCmd, dry);
      for (const name of fs.readdirSync(srcCmd)) {
        if (name.endsWith(".md")) {
          copyFile(path.join(srcCmd, name), path.join(dstCmd, name), dry, name, opts.sync);
        }
      }
    }
  }

  if (kind === "codex") {
    const srcAgents = path.join(source, "AGENTS.md");
    const dstAgents = path.join(target, "AGENTS.md");
    // Each adapter owns its marked block; project rules remain outside it.
    if (fs.existsSync(srcAgents) && !opts.keepAgentsMd) {
      installRules(srcAgents, dstAgents, kind, backupDir, dry);
    }

    copyDir(path.join(source, ".codex"), path.join(target, ".codex"), dry, { sync: opts.sync });
    // Standalone plugin manifests reference root skills/hooks/assets. They belong
    // to the source package, not the slim project-runtime installation.
    const srcCmd = path.join(source, "commands");
    const dstCmd = path.join(target, ".codex", "commands");
    if (fs.existsSync(srcCmd)) {
      ensureDir(dstCmd, dry);
      for (const name of fs.readdirSync(srcCmd)) {
        if (name.endsWith(".toml") || name.endsWith(".md")) {
          copyFile(path.join(srcCmd, name), path.join(dstCmd, name), dry, name, opts.sync);
        }
      }
    }
    // Do NOT copy root hooks/ or skills/ or assets/
  }

  if (kind === "claude") {
    const srcClaude = path.join(source, "CLAUDE.md");
    const dstClaude = path.join(target, "CLAUDE.md");
    if (fs.existsSync(srcClaude) && !opts.keepClaudeMd) {
      installRules(srcClaude, dstClaude, kind, backupDir, dry);
    } else if (opts.keepClaudeMd) note("keep CLAUDE.md");

    copyDir(path.join(source, ".claude"), path.join(target, ".claude"), dry, { sync: opts.sync });
    // Claude root commands are often .toml (codex-compat); park under .claude/commands
    const srcCmd = path.join(source, "commands");
    const dstCmd = path.join(target, ".claude", "commands");
    if (fs.existsSync(srcCmd)) {
      ensureDir(dstCmd, dry);
      for (const name of fs.readdirSync(srcCmd)) {
        if (name.endsWith(".toml") || name.endsWith(".md")) {
          copyFile(path.join(srcCmd, name), path.join(dstCmd, name), dry, name, opts.sync);
        }
      }
    }
  }

  if (kind === "workbuddy") {
    const srcAgents = path.join(source, "AGENTS.md");
    const dstAgents = path.join(target, "AGENTS.md");
    if (fs.existsSync(srcAgents) && !opts.keepAgentsMd) {
      installRules(srcAgents, dstAgents, kind, backupDir, dry);
    } else if (opts.keepAgentsMd) note("keep AGENTS.md");

    // .workbuddy may already hold client session data (memory/); the installer
    // only adds/updates template files (skills/, state/, README.md) and never
    // deletes or rewrites anything else inside it.
    copyDir(path.join(source, '.workbuddy/skills'), path.join(target, '.workbuddy/skills'), dry, { sync: opts.sync });
    for (const rel of ['state/active-task.schema.json', 'README.md']) {
      const src = path.join(source, '.workbuddy', rel);
      if (fs.existsSync(src)) copyFile(src, path.join(target, '.workbuddy', rel), dry, rel, opts.sync);
    }
  }

  if (kind === "dsh") {
    if (!opts.keepAgentsMd) {
      installRules(path.join(source, "AGENTS.md"), path.join(target, "AGENTS.md"), kind, backupDir, dry);
    }
    const readme = ".dsh/README.md";
    copyFile(path.join(source, readme), path.join(target, readme), dry, readme, opts.sync);
  }

  if (kind === 'antigravity') {
    // Keep the shared root file small when upgrading the five-adapter combination.
    // Both AGENTS.md and .agents/AGENTS.md are official native always-on entries.
    if (!opts.keepAgentsMd) installRules(path.join(source, 'AGENTS-entry.md'), path.join(target, 'AGENTS.md'), kind, backupDir, dry);
    copyFile(path.join(source, 'AGENTS.md'), path.join(target, '.agents/AGENTS.md'), dry, 'Antigravity native rules', opts.sync);
    // .agents/skills is already the native discovery path. Do not mirror bodies.
    // No personal configs, legacy workflows, hooks, plugins or MCP configs copied.
    const {RULE_ROUTES, ruleEntry, createDiscovery} = require('./antigravity-layout.cjs');
    for (const route of RULE_ROUTES) copyFile(null, path.join(target, route.destination), dry,
      route.destination, opts.sync, ruleEntry(route));
    if (!dry) copyFile(null, path.join(target, '.agents/antigravity.json'), false,
      'antigravity.json', opts.sync, JSON.stringify(createDiscovery(target), null, 2) + '\n');
    else note('generate .agents/antigravity.json source mapping');
  }

  applyDocs(source, target, dry, opts.withDocs);
  if ((kind === "dsh" || kind === "antigravity") && opts.sharedSource && opts.withDocs) {
    applyDocs(opts.sharedSource, target, dry, true);
  }


  note(`[apply-${kind}] adapter sync done`);
  return true;
}

function runValidate(kind, target, dry, noValidate, opts = {}) {
  if (noValidate || dry) return true;
  const scripts = [];
  if (kind === "grok" || kind === "all") {
    const v = path.join(target, ".agents", "scripts", "validate-grok-template.mjs");
    const c = path.join(target, ".agents", "scripts", "check-grok-harness.cjs");
    const argv = opts.keepAgentsMd ? [target, '--skip-rule-content'] : [target];
    if (fs.existsSync(v)) scripts.push([v, argv]);
    if (fs.existsSync(c)) scripts.push([c, argv]);
  }
  const {validateInstallation} = require('./check-installed-layout.cjs');
  const layout = validateInstallation(target, [kind]);
  for (const error of layout.errors) note(`[validate] ERROR ${error}`);

  let ok = layout.ok;
  for (const [script, argv] of scripts) {
    note(`[validate] ${path.basename(script)}`);
    const r = spawnSync(process.execPath, [script, ...argv], {
      encoding: "utf8",
      windowsHide: true,
      cwd: target,
    });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if (r.status !== 0) {
      note(`[validate] ERROR ${path.basename(script)} exit=${r.status}: ${r.error?.message || ''}`);
      ok = false;
    }
  }
  return ok;
}

function resolveKitRoot(fromFile) {
  // scripts/lib/*.cjs -> kit root ; scripts/*.cjs -> kit root
  const dir = path.dirname(path.resolve(fromFile));
  if (path.basename(dir) === "lib" && path.basename(path.dirname(dir)) === "scripts") {
    return path.resolve(dir, "..", "..");
  }
  if (path.basename(dir) === "scripts") {
    return path.resolve(dir, "..");
  }
  return path.resolve(dir, "..", "..");
}

function normalizeAdapters(list) {
  if (!Array.isArray(list) || !list.length) throw new Error("At least one adapter is required");
  const out = [];
  for (const a of list) {
    if (a === "all") out.push("grok", "codex", "claude", "workbuddy", "dsh", "antigravity");
    else if (a === "claude-code") out.push("claude");
    else if (["grok", "codex", "claude", "workbuddy", "dsh", "antigravity"].includes(a)) out.push(a);
    else throw new Error(`Unknown adapter: ${a}`);
  }
  return [...new Set(out)];
}

// Reject junctions/symlinks in write destinations before any mutation.
function assertNoLinks(file, recursive = true) {
  let stat;
  try { stat = fs.lstatSync(file); } catch (e) { if (e.code === "ENOENT") return; throw e; }
  if (stat.isSymbolicLink()) throw new Error(`Linked install destination is not supported: ${file}`);
  if (recursive && stat.isDirectory()) for (const name of fs.readdirSync(file)) assertNoLinks(path.join(file, name));
}

/**
 * Apply one or more adapters.
 * @param {object} options
 */
function applyToProject(options) {
  const opts = { ...options };
  if (!opts.target || !String(opts.target).trim()) throw new Error("target is required");
  const target = path.resolve(opts.target);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`target missing or not found: ${opts.target}`);
  }

  const kitRoot = path.resolve(
    opts.kitRoot || process.env.HARNESS_KIT_ROOT || resolveKitRoot(__filename)
  );
  let adapters = normalizeAdapters(opts.adapters || ["all"]);

  if (opts.source && adapters.length !== 1) throw new Error("--source requires exactly one adapter");

  const realTarget = fs.realpathSync(target);
  const assertSeparate = source => {
    const realSource = fs.realpathSync(source);
    const contains = (parent, child) => {
      const rel = path.relative(parent, child);
      return !rel || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
    };
    if (contains(realSource, realTarget) || contains(realTarget, realSource)) throw new Error("Source and target overlap");
  };

  // resolve sources
  const sources = {};
  for (const kind of adapters) {
    const envKey = kind.toUpperCase() + "_TEMPLATE_ROOT";
    const src = detectAdapterRoot(
      kind,
      opts[`source_${kind}`] || opts.source || process.env[envKey],
      kitRoot
    );
    if (!markerOk(kind, src)) {
      throw new Error(`Cannot locate ${kind} template under ${kitRoot} (got ${src})`);
    }
    assertSeparate(src);
    sources[kind] = src;
  }
  const sharedConsumer = ['dsh', 'antigravity'].find(kind => adapters.includes(kind) && !fs.existsSync(path.join(sources[kind], '.agents')));
  if (sharedConsumer) {
    const sharedSource = detectAdapterRoot("codex", undefined, kitRoot);
    if (!sharedSource || !fs.existsSync(path.join(sharedSource, ".agents"))) {
      throw new Error(`Cannot locate the shared .agents template for ${sharedConsumer}`);
    }
    assertSeparate(sharedSource);
    opts.sharedSource = sharedSource;
  }

  for (const rel of [".agents", ".codex", ".claude", ".grok", ".workbuddy", ".codex-plugin", ".claude-plugin", "AGENTS.md", "CLAUDE.md", "docs"]) {
    assertNoLinks(path.join(target, rel));
  }
  if (adapters.includes("dsh")) {
    assertNoLinks(path.join(target, ".dsh"), false);
    assertNoLinks(path.join(target, ".dsh/README.md"));
  }
  // Optional external backups, shared by CLI and all adapter redirectors.
  // Resolve and check every existing ancestor before the first project write.
  if (process.env.HARNESS_BACKUP_ROOT) {
    const backupRoot = path.resolve(process.env.HARNESS_BACKUP_ROOT);
    for (let dir = backupRoot;; dir = path.dirname(dir)) {
      assertNoLinks(dir, false);
      if (path.dirname(dir) === dir) break;
    }
    const rel = path.relative(realTarget, backupRoot);
    if (!rel || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))) throw new Error('HARNESS_BACKUP_ROOT must be outside the target');
    opts.backupDir = path.join(backupRoot, createHash('sha256').update(realTarget).digest('hex').slice(0, 16));
    assertNoLinks(opts.backupDir);
  }
  note(`[apply-to-project] kit=${kitRoot}`);
  note(`[apply-to-project] target=${target}`);
  note(`[apply-to-project] adapters=${adapters.join(",")}`);
  note(
    `[apply-to-project] dryRun=${!!opts.dryRun} withDocs=${!!opts.withDocs} clean=${!opts.noClean}`
  );

  // Stable shared-file precedence. Project-local changes remain protected by hashes.
  const ALL_ADAPTERS = ["codex", "claude", "grok", "workbuddy", "dsh", "antigravity"];
  const order = ALL_ADAPTERS.filter((k) => adapters.includes(k));
  const missingAdapters = ALL_ADAPTERS.filter((k) => !order.includes(k));
  opts.adapters = order;
  if (missingAdapters.length) {
    note(`[apply-to-project] WARNING: partial install (${order.length}/${ALL_ADAPTERS.length}); missing=${missingAdapters.join(",")}. For new projects use --adapters all (omit --adapters).`);
  }

  const manifestPath = path.join(target, ".agents", "install-manifest.json");
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {files: {}};
  if (!manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) throw new Error("Invalid install manifest");
  opts.sync = { target, files: {...manifest.files}, conflicts: new Set() };
  opts.projectRedirectors = fs.existsSync(path.join(kitRoot, 'scripts/apply-to-project.cjs'));
  for (const kind of order) {
    applyAdapter(kind, sources[kind], target, opts);
  }

  // Project-owned canonical Skills also need native discovery metadata. Never
  // replace an existing client entry: it may carry project-specific policy.
  for (const kind of ['claude', 'workbuddy'].filter(k => order.includes(k))) {
    const skillsRoot = path.join(target, '.agents/skills');
    if (!fs.existsSync(skillsRoot)) continue;
    for (const entry of fs.readdirSync(skillsRoot, {withFileTypes:true})) {
      if (!entry.isDirectory() || entry.name === '_template') continue;
      const sourceFile = path.join(skillsRoot, entry.name, 'SKILL.md');
      const dest = path.join(target, `.${kind}/skills`, entry.name, 'SKILL.md');
      if (!fs.existsSync(sourceFile) || fs.existsSync(dest)) continue;
      const body = fs.readFileSync(sourceFile, 'utf8').replace(/^\uFEFF/, '');
      const front = body.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
      if (!front) continue; // Metadata validation still reports invalid Skills.
      const content = front[0].trimEnd() + `\n\n# ${kind === 'claude' ? 'Claude Code' : 'WorkBuddy'} skill adapter\n\nRead and follow \`../../../.agents/skills/${entry.name}/SKILL.md\` completely. Resolve scripts, references, assets, and relative paths from that canonical skill directory.\n`;
      copyFile(null, dest, !!opts.dryRun, 'project Skill discovery entry', opts.sync, content);
    }
  }

  // final clean once
  cleanFatRoot(target, !!opts.dryRun, !!opts.noClean, Object.values(sources));

  const gitRoot = findGitRoot(target);
  ensureExclude(gitRoot, target, !!opts.dryRun, !!opts.noExclude);

  copyFile(path.join(__dirname, 'check-installed-layout.cjs'),
    path.join(target, '.agents/scripts/check-installed-layout.cjs'), !!opts.dryRun, undefined, opts.sync);
  copyFile(path.join(__dirname, 'validate-installed-compat.mjs'),
    path.join(target, '.agents/scripts/validate-template.mjs'), !!opts.dryRun, undefined, opts.sync);
  for (const name of ['detect-project-checks.cjs', 'audit-skill-triggers.cjs', 'client-smoke.cjs', 'antigravity-layout.cjs']) {
    copyFile(path.join(__dirname, name), path.join(target, '.agents/scripts', name), !!opts.dryRun, undefined, opts.sync);
  }
  const {detectProjectChecks} = require('./detect-project-checks.cjs');
  const detected = detectProjectChecks(target);
  copyFile(null, path.join(target, '.agents/project-checks.json'), !!opts.dryRun,
    'project-checks.json', opts.sync, JSON.stringify(detected, null, 2) + '\n');
  note(`[project-checks] ${detected.commands.length} candidate(s), ${detected.warnings.length} warning(s); not executed`);
  let skillTriggersOk = true;
  if (!opts.dryRun && !opts.noValidate) {
    const audit = require('./audit-skill-triggers.cjs').auditSkillTriggers(target);
    // Minimal explicit source fixtures need not contain skills; real templates do.
    if (fs.existsSync(path.join(target, '.agents/skills')) && !audit.ok) {
      skillTriggersOk = false;
      note(`[skill-triggers] ERROR ${[...audit.errors, ...audit.duplicates.map(d=>d.skills.join(', '))].join('; ')}`);
    }
    if (audit.overlaps.length) note(`[skill-triggers] ${audit.overlaps.length} possible overlap(s); review with audit-skill-triggers.cjs`);
  }

  // ensure apply script available inside project for future updates
  const projScript = path.join(target, ".agents", "scripts", "apply-to-project.cjs");
  const kitApply = path.join(kitRoot, "scripts", "apply-to-project.cjs");
  if (fs.existsSync(kitApply)) {
    // thin redirector so project can re-run without full kit path knowledge
    const makeRedirect = kind => `#!/usr/bin/env node
/** Update through the source kit; set HARNESS_KIT_ROOT if the kit moves. */
const path = require("path");
const { spawnSync } = require("child_process");
const kit = process.env.HARNESS_KIT_ROOT || ${JSON.stringify(kitRoot)};
const entry = path.join(kit, "scripts", "apply-to-project.cjs");
const args = process.argv.slice(2);
${kind ? `if (!args.includes('--adapters')) args.push('--adapters', '${kind}');` : ''}
const r = spawnSync(process.execPath, [entry, ...args], {
  stdio: "inherit",
  windowsHide: true,
});
process.exit(r.status == null ? 1 : r.status);
`;
    copyFile(kitApply, projScript, !!opts.dryRun, undefined, opts.sync, makeRedirect());
    for (const kind of order) {
      const filename = kind === 'grok' ? 'apply-grok-template.cjs' : `apply-${kind}-template.cjs`;
      copyFile(kitApply, path.join(target, '.agents/scripts', filename),
        !!opts.dryRun, undefined, opts.sync, makeRedirect(kind));
    }
  }

  let ok = skillTriggersOk;
  for (const kind of order) ok = runValidate(kind, target, !!opts.dryRun, !!opts.noValidate, opts) && ok;

  if (!opts.dryRun) writeText(manifestPath, JSON.stringify({version: 1, files: opts.sync.files}, null, 2) + "\n", false);
  if (opts.sync.conflicts.size) note(`[apply-to-project] ${opts.sync.conflicts.size} conflict(s): originals preserved; review .agents/incoming/`);
  if (!ok) {
    const err = new Error("validation failed");
    err.code = "VALIDATE";
    throw err;
  }
  note(`[apply-to-project] DONE (slim ${missingAdapters.length ? `partial ${order.length}/${ALL_ADAPTERS.length}` : "six-adapter"} layout: ${order.join(",")})`);
  return { target, adapters: order, sources, conflicts: [...opts.sync.conflicts] };
}

module.exports = {
  parseArgs,
  applyAdapter,
  applyToProject,
  detectAdapterRoot,
  resolveKitRoot,
  normalizeAdapters,
  DOC_NAMES,
  EXCLUDE_BLOCK,
};

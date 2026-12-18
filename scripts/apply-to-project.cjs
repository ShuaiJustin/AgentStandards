#!/usr/bin/env node
/**
 * Unified slim install/update for Grok + Codex + Claude-Code + WorkBuddy + DeepSeek Harness + Antigravity adapters.
 *
 * When user says 「应用到项目」/「更新到项目」— run this, never full-folder copy.
 *
 * Usage:
 *   node scripts/apply-to-project.cjs --target <projectRoot>
 *   node scripts/apply-to-project.cjs --target <projectRoot> --adapters grok
 *   node scripts/apply-to-project.cjs --target <projectRoot> --adapters grok,codex,claude
 *   node scripts/apply-to-project.cjs --target <projectRoot> --adapters workbuddy
 *   node scripts/apply-to-project.cjs --target <projectRoot> --adapters all --with-docs
 *   node scripts/apply-to-project.cjs --target <projectRoot> --dry-run
 *
 * Default --adapters: all (grok,codex,claude,workbuddy,dsh,antigravity)
 *
 * Env:
 *   HARNESS_KIT_ROOT     path to AgentStandards
 *   GROK_TEMPLATE_ROOT / CODEX_TEMPLATE_ROOT / CLAUDE_TEMPLATE_ROOT / WORKBUDDY_TEMPLATE_ROOT / DSH_TEMPLATE_ROOT / ANTIGRAVITY_TEMPLATE_ROOT
 */
const path = require("path");
const {
  parseArgs,
  applyToProject,
  resolveKitRoot,
} = require("./lib/apply-slim-lib.cjs");

const opts = parseArgs(process.argv.slice(2));

if (!opts.target) {
  console.error(`Usage: node apply-to-project.cjs --target <projectRoot> [options]

Options:
  --adapters all|grok,codex,claude,workbuddy,dsh,antigravity   default: all
  --with-docs                        copy Spec/使用说明/licenses → docs/ai-harness/
  --dry-run                          preview only
  --no-clean                         keep fat root leftovers
  --keep-agents-md / --keep-claude-md
  --no-exclude / --no-validate
  --source <dir>                     single adapter root (when one adapter)
`);
  process.exit(1);
}

const kitRoot = process.env.HARNESS_KIT_ROOT || resolveKitRoot(__filename);

try {
  applyToProject({
    target: opts.target,
    adapters: opts.adapters,
    dryRun: opts.dryRun,
    withDocs: opts.withDocs,
    noClean: opts.noClean,
    keepAgentsMd: opts.keepAgentsMd,
    keepClaudeMd: opts.keepClaudeMd,
    noExclude: opts.noExclude,
    noValidate: opts.noValidate,
    source: opts.source,
    kitRoot,
  });
  process.exit(0);
} catch (e) {
  console.error("[apply-to-project] FAILED:", e.message || e);
  process.exit(e.code === "VALIDATE" ? 2 : 1);
}

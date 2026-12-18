#!/usr/bin/env node
/**
 * Grok harness integrity check (full 3.5.1 alignment).
 * Usage: node .agents/scripts/check-grok-harness.cjs [project-root]
 */
const fs = require("fs");
const path = require("path");

function findRoot() {
  if (process.argv[2]) return path.resolve(process.argv[2]);

  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (
      fs.existsSync(path.join(dir, "AGENTS.md")) &&
      fs.existsSync(path.join(dir, ".agents")) &&
      fs.existsSync(path.join(dir, ".grok"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const fromScript = path.resolve(__dirname, "../..");
  if (
    fs.existsSync(path.join(fromScript, "AGENTS.md")) &&
    fs.existsSync(path.join(fromScript, ".agents")) &&
    fs.existsSync(path.join(fromScript, ".grok"))
  ) {
    return fromScript;
  }

  return process.cwd();
}

const root = findRoot();
const required = [
  "AGENTS.md",
  ".agents/skills",
  ".agents/scripts/scan-root-hygiene.cjs",
  ".agents/scripts/enable-optional-skills.cjs",
  ".agents/scripts/check-grok-harness.cjs",
  ".agents/scripts/validate-grok-template.mjs",
  ".agents/KNOWLEDGE_INDEX.md",
  ".agents/task-skill-mapping.json",
  ".agents/capability-architecture.json",
  ".agents/mcp/catalog.json",
  ".grok/hooks/harness.json",
  ".grok/hooks/hook-runner.cjs",
  ".grok/hooks/task-state.cjs",
  ".grok/state/active-task.schema.json",
  ".grok/evolution/proposals.md",
  ".grok/EVOLUTION.md",
  ".grok/rules/safety.md",
  ".grok/agents/code-reviewer.md",
  ".grok/agents/evolution-runner.md",
  ".grok/agents/database-reviewer.md",
  ".grok/agents/browser-qa.md",
  ".grok/agents/release-verifier.md",
  ".grok/agents/cavecrew-builder.md",
  ".grok/agents/cavecrew-investigator.md",
  ".grok/agents/cavecrew-reviewer.md",
];

const missing = required.filter((rel) => !fs.existsSync(path.join(root, rel)));
const usageOk =
  fs.existsSync(path.join(root, "使用说明.md")) ||
  fs.existsSync(path.join(root, "docs", "ai-harness", "使用说明.md")) ||
  fs.existsSync(path.join(root, "docs", "grok-harness-使用说明.md"));
if (!usageOk) missing.push("使用说明.md (or docs/ai-harness/使用说明.md)");
if (missing.length) {
  console.error("[grok-harness] root:", root);
  console.error("[grok-harness] MISSING:");
  for (const m of missing) console.error(" -", m);
  console.error("Re-apply from AgentStandards/Grok适配");
  process.exit(2);
}

const skillsDir = path.join(root, ".agents/skills");
const skills = fs
  .readdirSync(skillsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name !== "_template")
  .map((e) => e.name);

const withoutSkillMd = skills.filter(
  (name) => !fs.existsSync(path.join(skillsDir, name, "SKILL.md"))
);
if (withoutSkillMd.length) {
  console.error("[grok-harness] skills missing SKILL.md:", withoutSkillMd.join(", "));
  process.exit(2);
}

const agentsDir = path.join(root, ".grok/agents");
const agents = fs
  .readdirSync(agentsDir)
  .filter((n) => n.endsWith(".md"))
  .map((n) => n.replace(/\.md$/, ""));
if (agents.length < 8) {
  console.error(`[grok-harness] expected >= 8 agents, found ${agents.length}`);
  process.exit(2);
}

const hooks = fs.readFileSync(path.join(root, ".grok/hooks/harness.json"), "utf8");
for (const needle of [
  "SessionStart",
  "PreToolUse",
  "PostToolUse",
  "Stop",
  "UserPromptSubmit",
  "hook-runner.cjs",
  "stop-gate",
  "guard-root-write",
]) {
  if (!hooks.includes(needle)) {
    console.error(`[grok-harness] harness.json missing: ${needle}`);
    process.exit(2);
  }
}

const agentsMd = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
if (!process.argv.includes('--skip-rule-content') && !agentsMd.includes(".grok")) {
  console.error("[grok-harness] AGENTS.md should document .grok/ paths");
  process.exit(2);
}

console.log(
  `[grok-harness] OK: root=${root}, skills=${skills.length}, agents=${agents.length}, hooks=full harness`
);
process.exit(0);

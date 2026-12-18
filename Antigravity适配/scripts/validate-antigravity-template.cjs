#!/usr/bin/env node
// Source maintenance only. The native client is never launched here.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const kit = path.resolve(root, '..');
const {RULE_ROUTES, ruleEntry} = require(path.join(kit, 'scripts/lib/antigravity-layout.cjs'));
const {auditSkillTriggers} = require(path.join(kit, 'scripts/lib/audit-skill-triggers.cjs'));
const errors = [];
try {
  const profile = JSON.parse(fs.readFileSync(path.join(root, 'adapter.json'), 'utf8'));
  for (const [key, value] of Object.entries({adapter:'antigravity', version:1,
    shared_source:'Codex适配/.agents', native_rule_entry:'AGENTS.md', native_rule_body:'.agents/AGENTS.md', native_rule_directory:'.agents/rules',
    native_skill_directory:'.agents/skills', hook_runtime:false, mcp_config_installed:false, legacy_workflows_installed:false})) {
    if (profile[key] !== value) errors.push(`adapter.json: invalid ${key}`);
  }
  const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  for (const phrase of ['.agents/KNOWLEDGE_INDEX.md', '.agents/task-skill-mapping.json', '.agents/incoming/', '权限', '外部', '按需', '未验证', 'model_decision', '不安装或启用 MCP']) {
    if (!agents.includes(phrase)) errors.push(`AGENTS.md: missing ${phrase}`);
  }
  if (Buffer.byteLength(agents) > 24000 || agents.startsWith('\uFEFF')) errors.push('AGENTS.md: invalid native size or UTF-8 BOM');
  for (const file of ['AGENTS-entry.md', '使用说明.md', 'scripts/apply-antigravity-template.cjs']) if (!fs.statSync(path.join(root, file), {throwIfNoEntry:false})?.isFile()) errors.push(`missing ${file}`);
  // One shared source, no independent Skills tree in this adapter.
  if (fs.existsSync(path.join(root, '.agents/skills')) || fs.existsSync(path.join(root, '.agent'))) errors.push('duplicate or legacy native source tree');
  const shared = path.join(kit, 'Codex适配');
  const audit = auditSkillTriggers(shared);
  errors.push(...audit.errors);
  if (!audit.ok) errors.push('canonical Skill trigger audit failed');
  if (audit.skills.length !== 29) errors.push(`expected 29 canonical core skills, got ${audit.skills.length}`);
  for (const route of RULE_ROUTES) {
    const file = path.join(shared, route.source);
    if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) errors.push(`missing shared rule ${route.source}`);
    else if (fs.statSync(file).size > 24000) errors.push(`shared rule too large: ${route.source}`);
    if (!ruleEntry(route).startsWith('---\ntrigger: model_decision\n')) errors.push(`invalid native entry ${route.destination}`);
  }
  const catalog = JSON.parse(fs.readFileSync(path.join(shared, '.agents/mcp/catalog.json'), 'utf8'));
  if (catalog.default_enabled !== false || !Array.isArray(catalog.servers) || catalog.servers.length !== 0) errors.push('Portable MCP catalog must stay empty and disabled');
  const optional = JSON.parse(fs.readFileSync(path.join(shared, '.agents/skills-optional/manifest.json'), 'utf8'));
  if (optional.default_enabled !== false) errors.push('optional Skills must stay disabled');
} catch(e) { errors.push(e.message); }
for (const error of errors) console.error(`[antigravity-source] ${error}`);
if (!errors.length) console.log('[antigravity-source] OK: native AGENTS, five rule routes, 29 single-source Skills; no Hook/MCP/workflow installation');
process.exitCode = errors.length ? 2 : 0;

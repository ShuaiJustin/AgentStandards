#!/usr/bin/env node
// Project-runtime validation. Source-package validation remains validate-template.mjs.
const fs = require('node:fs');
const path = require('node:path');

function validateInstallation(root, adapters, options = {}) {
  root = path.resolve(root);
  const errors = [];
  const warnings = [];
  const exists = rel => fs.existsSync(path.join(root, rel));
  const requireFile = rel => {
    if (!exists(rel) || !fs.statSync(path.join(root, rel)).isFile()) errors.push(`missing file: ${rel}`);
  };
  const readJson = rel => {
    requireFile(rel);
    if (!exists(rel)) return null;
    try {
      const value = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8').replace(/^\uFEFF/, ''));
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        errors.push(`${rel}: expected a JSON object`);
        return null;
      }
      return value;
    }
    catch (e) { errors.push(`${rel}: ${e.message}`); return null; }
  };
  const supported = ['codex', 'claude', 'grok', 'workbuddy', 'dsh', 'antigravity'];
  if (!adapters) {
    const rules = path.join(root, 'AGENTS.md');
    const dshInstalled = exists('.dsh/README.md') || (
      fs.statSync(rules, {throwIfNoEntry:false})?.isFile() &&
      fs.readFileSync(rules, 'utf8').includes('<!-- ai-harness:dsh:start -->')
    );
    const antigravityInstalled = exists('.agents/antigravity.json') || (
      fs.statSync(rules, {throwIfNoEntry:false})?.isFile() &&
      fs.readFileSync(rules, 'utf8').includes('<!-- ai-harness:antigravity:start -->')
    );
    adapters = supported.filter(k => k === 'dsh' ? dshInstalled : k === 'antigravity' ? antigravityInstalled : exists(`.${k}`));
  }
  if (adapters.includes('all')) adapters = supported;
  if (!adapters.length) errors.push('no installed adapters');
  const missing = supported.filter(k => !adapters.includes(k));
  if (adapters.length && missing.length) {
    const msg = `partial installation (${adapters.length}/${supported.length}): missing ${missing.join(',')}`;
    if (options.requireAll) errors.push(msg);
    else warnings.push(msg);
  }
  for (const rel of ['.agents/KNOWLEDGE_INDEX.md', '.agents/rules/ponytail.md']) requireFile(rel);
  for (const rel of ['.agents/task-skill-mapping.json', '.agents/capability-architecture.json', '.agents/mcp/catalog.json']) readJson(rel);
  const skills = path.join(root, '.agents/skills');
  if (!exists('.agents/skills') || !fs.statSync(skills).isDirectory()) errors.push('missing directory: .agents/skills');
  else {
    const names = fs.readdirSync(skills, {withFileTypes:true}).filter(e => e.isDirectory() && e.name !== '_template');
    if (!names.length) errors.push('no canonical skills');
    for (const entry of names) {
      const rel = `.agents/skills/${entry.name}/SKILL.md`;
      requireFile(rel);
      // Native Codex 0.177.4 skills/list rejects a leading UTF-8 BOM as
      // missing frontmatter. Do not silently rewrite project-owned content.
      if (adapters.includes('codex') && exists(rel)) {
        const raw = fs.readFileSync(path.join(root, rel));
        if (raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) errors.push(`${rel}: Codex requires YAML frontmatter at byte zero; UTF-8 BOM must be reviewed and removed`);
      }
    }
  }
  for (const kind of adapters) {
    if (!supported.includes(kind)) { errors.push(`unknown adapter: ${kind}`); continue; }
    requireFile(kind === 'claude' ? 'CLAUDE.md' : 'AGENTS.md');
    const dir = `.${kind}`;
    if (kind === 'antigravity') {
      errors.push(...require('./antigravity-layout.cjs').validateAntigravity(root));
      continue;
    }
    if (kind === 'dsh') {
      requireFile('.dsh/README.md');
      continue;
    }
    if (kind === 'workbuddy') {
      // WorkBuddy: no hook runtime; validate skill entry stubs and state schema instead.
      requireFile(`${dir}/README.md`);
      readJson(`${dir}/state/active-task.schema.json`);
      if (exists('.agents/skills')) {
        for (const e of fs.readdirSync(skills, {withFileTypes:true})) {
          if (e.isDirectory() && e.name !== '_template') {
            const rel = `${dir}/skills/${e.name}/SKILL.md`;
            requireFile(rel);
            if (exists(rel)) {
              const body = fs.readFileSync(path.join(root, rel), 'utf8');
              if (!body.includes(`../../../.agents/skills/${e.name}/SKILL.md`)) errors.push(`${rel}: must delegate to the canonical skill body`);
            }
          }
        }
      }
      continue;
    }
    const config = {codex:'.codex/hooks.json', claude:'.claude/settings.json', grok:'.grok/hooks/harness.json'}[kind];
    const hooks = readJson(config);
    if (hooks) {
      for (const event of ['SessionStart','PreToolUse','PostToolUse','Stop']) {
        const entries = hooks.hooks?.[event];
        const valid = Array.isArray(entries) && entries.some(entry =>
          Array.isArray(entry?.hooks) && entry.hooks.some(hook =>
            hook && typeof hook.type === 'string' &&
            (hook.type === 'command'
              ? typeof hook.command === 'string' && hook.command.trim().length > 0
              : typeof hook.prompt === 'string' && hook.prompt.trim().length > 0)));
        if (!valid) errors.push(`${config}: missing valid hooks event ${event}`);
      }
      // Check script references, without executing hooks or project commands.
      const strings = [];
      const collect = value => {
        if (typeof value === 'string') strings.push(value);
        else if (Array.isArray(value)) value.forEach(collect);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
      };
      collect(hooks);
      for (const value of strings) for (const match of value.matchAll(/\.(?:codex|claude|grok)\/hooks\/[\w.-]+\.(?:cjs|js|ps1|sh)/g)) requireFile(match[0]);
    }
    readJson(`${dir}/state/active-task.schema.json`);
    for (const name of ['code-reviewer','browser-qa','database-reviewer','release-verifier']) {
      requireFile(`${dir}/agents/${name}.${kind === 'codex' ? 'toml' : 'md'}`);
    }
    if (kind === 'codex') {
      requireFile('.codex/config.toml');
      requireFile('.codex/rules/safety.rules');
    } else requireFile(`${dir}/hooks/hook-runner.cjs`);
    if (kind === 'claude' && exists('.agents/skills')) {
      for (const e of fs.readdirSync(skills, {withFileTypes:true})) {
        if (e.isDirectory() && e.name !== '_template') requireFile(`.claude/skills/${e.name}/SKILL.md`);
      }
    }
  }
  return {ok:errors.length === 0, errors, warnings, adapters};
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const requireAll = args.includes('--require-all');
  const pos = args.filter(a => a !== '--require-all');
  const root = pos[0] || path.resolve(__dirname, '../..');
  const result = validateInstallation(root, pos[1]?.split(','), {requireAll});
  for (const warning of result.warnings || []) console.warn(`[installed-layout] WARN ${warning}`);
  for (const error of result.errors) console.error(`[installed-layout] ${error}`);
  if (result.ok) console.log(`[installed-layout] OK: ${result.adapters.join(',')}`);
  process.exitCode = result.ok ? 0 : 2;
}
module.exports = {validateInstallation};

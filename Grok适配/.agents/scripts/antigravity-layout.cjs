// Native Antigravity discovery, verified against official docs on 2026-12-14.
// Bodies remain in the shared .agents source; these are metadata/include routes.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {readSkill} = require('./audit-skill-triggers.cjs');

// Exact core identifiers: extra project Skills must not hide a missing core.
const CORE_SKILLS = ["backend-api-engineering", "bug-fixer", "cavecrew", "caveman", "caveman-commit", "caveman-compress", "caveman-help", "caveman-review", "code-review", "database-change-safety", "delivery-operations", "design-brief-builder", "design-maker", "dev-builder", "dev-planner", "evolution-engine", "frontend-engineering", "goal-creator", "ponytail", "ponytail-audit", "ponytail-debt", "ponytail-gain", "ponytail-help", "ponytail-review", "product-spec-builder", "project-hygiene", "release-builder", "skill-builder", "test-engineering"];

const RULE_ROUTES = [
  ['ponytail', '编写、修改或审查代码时选择最小正确实现。'],
  ['capability-routing', '跨系统、API、MCP 或 Agent 协作时选择最小充分能力与信任边界。'],
  ['domain-engineering', '前端、后端、数据库、测试或交付任务需要检测技术栈并选择领域技能时。'],
  ['delivery-safety', '数据库、生产环境、发布或交付变更需要核对权限、影响与回滚时。'],
  ['mcp', '需要评估 MCP 或外部能力、来源、许可、权限及会话隔离时。'],
].map(([name, description]) => ({
  source: `.agents/rules/${name}.md`,
  destination: `.agents/rules/antigravity-${name}.md`,
  trigger: 'model_decision', description,
}));

function ruleEntry(route) {
  return `---\ntrigger: ${route.trigger}\ndescription: ${JSON.stringify(route.description)}\n---\n\n<!-- Generated Antigravity route; edit the canonical shared rule. -->\n@[Shared rule](${path.posix.basename(route.source)})\n`;
}
const hashFile = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function createDiscovery(root) {
  const optionalManifest = path.join(root, '.agents/skills-optional/manifest.json');
  const optionalNames = new Set(fs.existsSync(optionalManifest)
    ? Object.values(JSON.parse(fs.readFileSync(optionalManifest, 'utf8')).packs || {}).flatMap(pack => pack.skills || []) : []);
  const skills = fs.readdirSync(path.join(root, '.agents/skills'), {withFileTypes:true})
    .filter(e => e.isDirectory() && e.name !== '_template' && !optionalNames.has(e.name)).map(e => e.name).sort();
  return {
    version: 1, adapter: 'antigravity', verified_on: '2026-12-14',
    rule_entry: 'AGENTS.md', rule_body: '.agents/AGENTS.md', rule_body_sha256: hashFile(path.join(root, '.agents/AGENTS.md')), skill_root: '.agents/skills',
    hooks_installed: false, mcp_config_installed: false,
    // Template bookkeeping only; Antigravity does not load this manifest.
    rules: RULE_ROUTES.map(route => ({...route, source_sha256: hashFile(path.join(root, route.source))})),
    skills: skills.map(name => ({name, path: `.agents/skills/${name}/SKILL.md`, sha256: hashFile(path.join(root, '.agents/skills', name, 'SKILL.md'))})),
  };
}

function validateAntigravity(root) {
  const errors = [];
  const read = rel => {
    const file = path.join(root, rel);
    if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) { errors.push(`missing file: ${rel}`); return null; }
    return fs.readFileSync(file, 'utf8');
  };
  const agents = read('AGENTS.md');
  const native = read('.agents/AGENTS.md');
  const start = '<!-- ai-harness:antigravity:start -->', end = '<!-- ai-harness:antigravity:end -->';
  const block = agents?.slice(agents.indexOf(start) + start.length, agents.indexOf(end)) || '';
  if (agents && (!agents.includes(start) || !agents.includes(end) || !['.agents/KNOWLEDGE_INDEX.md', '.agents/task-skill-mapping.json', '.agents/incoming/', '权限', '外部', '验证'].every(value => block.includes(value)))) errors.push('AGENTS.md: missing Antigravity managed entry or required rule/routing content');
  if (native && !['## 执行原则', '## 文件、权限与外部数据', '## 按需技能路由', '.agents/rules/antigravity-', '未验证'].every(value=>native.includes(value))) errors.push('.agents/AGENTS.md: missing native principles or routing content');
  for (const [rel, text] of [['AGENTS.md', agents], ['.agents/AGENTS.md', native]]) if (text && Buffer.byteLength(text)>24000) errors.push(`${rel}: exceeds Antigravity native rule limit`);
  const text = read('.agents/antigravity.json');
  let manifest;
  try { if (text) manifest = JSON.parse(text); } catch(e) { errors.push(`.agents/antigravity.json: ${e.message}`); }
  if (manifest) {
    if (manifest.version !== 1 || manifest.adapter !== 'antigravity' || manifest.rule_entry !== 'AGENTS.md' || manifest.rule_body !== '.agents/AGENTS.md' || manifest.skill_root !== '.agents/skills' || manifest.hooks_installed !== false || manifest.mcp_config_installed !== false) errors.push('.agents/antigravity.json: invalid native discovery contract');
    if (native && manifest.rule_body_sha256 !== hashFile(path.join(root, '.agents/AGENTS.md'))) errors.push('.agents/AGENTS.md: native source mapping hash differs');
    if (!Array.isArray(manifest.rules) || manifest.rules.some(r => !r || typeof r !== 'object') || JSON.stringify(manifest.rules.map(({source_sha256, ...route}) => route)) !== JSON.stringify(RULE_ROUTES)) errors.push('.agents/antigravity.json: shared rule routes do not match');
  }
  for (const route of RULE_ROUTES) {
    const entry = read(route.destination), body = read(route.source);
    if (entry !== null && entry !== ruleEntry(route)) errors.push(`${route.destination}: invalid trigger, description or canonical include`);
    if (body !== null && Buffer.byteLength(body) > 24000) errors.push(`${route.source}: exceeds native rule include limit`);
    const recorded = Array.isArray(manifest?.rules) ? manifest.rules.find(r => r?.source === route.source)?.source_sha256 : null;
    if (body !== null && recorded !== hashFile(path.join(root, route.source))) errors.push(`${route.source}: source mapping hash differs; regenerate with the installer after review`);
  }
  if (!Array.isArray(manifest?.skills) || new Set(manifest.skills.map(s=>s?.name)).size !== manifest.skills.length || !CORE_SKILLS.every(name => manifest.skills.some(s => s?.name === name))) errors.push('.agents/antigravity.json: expected complete inventory of 29 canonical core Skills');
  for (const skill of Array.isArray(manifest?.skills) ? manifest.skills : []) {
    if (!skill || typeof skill.name !== 'string') { errors.push('invalid Antigravity skill mapping'); continue; }
    const expected = `.agents/skills/${skill.name}/SKILL.md`;
    // Do not resolve untrusted manifest paths before validating them.
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name) || skill.path !== expected) { errors.push('invalid Antigravity skill mapping'); continue; }
    if (read(expected) !== null && skill.sha256 !== hashFile(path.join(root, expected))) errors.push(`${expected}: source mapping hash differs; regenerate after review`);
  }
  const skillsDir = path.join(root, '.agents/skills');
  if (fs.statSync(skillsDir, {throwIfNoEntry:false})?.isDirectory()) {
    for (const entry of fs.readdirSync(skillsDir, {withFileTypes:true})) {
      if (!entry.isDirectory() || entry.name === '_template') continue;
      const file = path.join(skillsDir, entry.name, 'SKILL.md');
      if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) continue; // common validator reports this
      let parsed;
      try { parsed = readSkill(file); } catch (e) { errors.push(`.agents/skills/${entry.name}/SKILL.md: ${e.message}`); continue; }
      if (typeof parsed.name !== 'string' || typeof parsed.description !== 'string') { errors.push(`.agents/skills/${entry.name}/SKILL.md: native metadata must be strings`); continue; }
      if (parsed.name !== entry.name || !parsed.description.trim()) errors.push(`.agents/skills/${entry.name}/SKILL.md: invalid native name/description`);
      if (parsed.name.length > 64 || parsed.description.length > 1024) errors.push(`.agents/skills/${entry.name}/SKILL.md: exceeds portable metadata bounds`);
      if (fs.readFileSync(file, 'utf8').split(/\r?\n/).length > 800 || fs.statSync(file).size > 46080) errors.push(`.agents/skills/${entry.name}/SKILL.md: exceeds native single-read limit`);
    }
  }
  return errors;
}
module.exports = {CORE_SKILLS, RULE_ROUTES, ruleEntry, createDiscovery, validateAntigravity};

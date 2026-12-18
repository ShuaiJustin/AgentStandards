const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {detectProjectChecks} = require('../lib/detect-project-checks.cjs');
const {auditSkillTriggers} = require('../lib/audit-skill-triggers.cjs');
const {prepareSmoke, gradeSmoke, extractFinalText, buildClientArgs, findClient, runClient, diagnoseClient} = require('../lib/client-smoke.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'harness-devtools-'));
  t.after(()=>{
    const resolved = fs.realpathSync(root);
    assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('harness-devtools-'));
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  return root;
}
function put(root,rel,body) { const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body); }
function skill(root,dir,name,description) {put(root,`.agents/skills/${dir}/SKILL.md`,`---\nname: ${name}\ndescription: ${description}\n---\n# Skill\n`);}

test('detects package scripts and lockfile manager without executing scripts',t=>{
  const root=fixture(t);
  put(root,'package.json',JSON.stringify({scripts:{build:'vite build',test:'node -e "throw Error()"',lint:'eslint .',dev:'vite', 'test:watch':'vitest --watch'}}));
  put(root,'pnpm-lock.yaml','lockfileVersion: 9');
  const result=detectProjectChecks(root);
  assert.deepEqual(result.commands.map(c=>[c.kind,c.executable,c.args]),[
    ['build','pnpm',['run','build']],['test','pnpm',['run','test']],['lint','pnpm',['run','lint']]
  ]);
  assert.ok(result.commands.every(c=>c.source==='package.json' && c.status==='unverified'));
  assert.deepEqual(fs.readdirSync(root).sort(),['package.json','pnpm-lock.yaml']);
});
test('detects monorepo checks and ignores dependencies and links',t=>{
  const root=fixture(t),outside=fixture(t);
  put(root,'apps/web/package.json','{"scripts":{"test":"vitest run"}}');
  put(root,'node_modules/fake/package.json','{"scripts":{"test":"bad"}}');
  put(outside,'package.json','{"scripts":{"test":"outside"}}');
  fs.symlinkSync(outside,path.join(root,'linked'),'junction');
  const result=detectProjectChecks(root);
  assert.deepEqual(result.commands.map(c=>c.cwd),['apps/web']);
});
test('only proposes Python checks backed by config and respects uv lockfile',t=>{
  const root=fixture(t);put(root,'pyproject.toml','[project]\nname="demo"');
  assert.deepEqual(detectProjectChecks(root).commands,[]);
  put(root,'pytest.ini','[pytest]');put(root,'uv.lock','version=1');
  assert.deepEqual(detectProjectChecks(root).commands[0].args,['run','pytest']);
});
test('detects .NET, Go and Rust commands with manifest evidence',t=>{
  const root=fixture(t);put(root,'app.csproj','<Project/>');put(root,'go.mod','module demo');put(root,'Cargo.toml','[package]');
  const result=detectProjectChecks(root);
  assert.ok(result.commands.some(c=>c.executable==='dotnet'&&c.kind==='build'));
  assert.ok(result.commands.some(c=>c.executable==='go'&&c.kind==='test'));
  assert.ok(result.commands.some(c=>c.executable==='cargo'&&c.kind==='test'));
});
test('ambiguous package managers and malformed manifests are reported, not guessed',t=>{
  const root=fixture(t);put(root,'package.json','{"scripts":{"test":"vitest run"}}');
  put(root,'yarn.lock','');put(root,'pnpm-lock.yaml','');
  assert.equal(detectProjectChecks(root).commands.length,0);
  assert.ok(detectProjectChecks(root).warnings.length);
  put(root,'package.json','{broken');
  assert.ok(detectProjectChecks(root).warnings.some(w=>w.includes('package.json')));
});
test('no manifest portable-role no fabricated commands',t=>{
  const root=fixture(t);const result=detectProjectChecks(root);
  assert.deepEqual(result.commands,[]);assert.equal(result.status,'unresolved');
});
test('workspace packageManager declaration is inherited without a lockfile',t=>{
  const root=fixture(t);put(root,'package.json','{"packageManager":"pnpm@10.0.0","workspaces":["apps/*"]}');
  put(root,'apps/web/package.json','{"scripts":{"test":"vitest run"}}');
  assert.equal(detectProjectChecks(root).commands[0].executable,'pnpm');
});

test('skill audit flags duplicate names/descriptions and ignores Claude adapters',t=>{
  const root=fixture(t);skill(root,'one','one','Use when adding a schema migration.');
  skill(root,'two','two','Use when adding a schema migration!');
  put(root,'.claude/skills/one/SKILL.md','same adapter metadata');
  let result=auditSkillTriggers(root);
  assert.equal(result.skills.length,2);assert.equal(result.duplicates.length,1);assert.equal(result.ok,false);
  skill(root,'two','one','Use when diagnosing a rendering fault.');
  result=auditSkillTriggers(root);assert.ok(result.errors.some(e=>e.includes('duplicate name')));
});
test('skill audit supports folded descriptions and reports near overlap without deleting',t=>{
  const root=fixture(t);
  skill(root,'one','one','>\n  当需要审查数据库迁移安全时使用。\n  包括回填和回滚。');
  skill(root,'two','two','>\n  当需要审查数据库迁移安全时使用。\n  包括回填和恢复。');
  const result=auditSkillTriggers(root);
  assert.ok(result.overlaps.length);assert.equal(result.ok,true);
  assert.ok(fs.existsSync(path.join(root,'.agents/skills/two/SKILL.md')));
});
test('skill audit finds shared explicit triggers even when descriptions differ',t=>{
  const root=fixture(t);skill(root,'one','one','用户说“审查过度工程”时检查当前 diff。');
  skill(root,'two','two','用户说“审查过度工程”时盘点全仓依赖和抽象。');
  assert.ok(auditSkillTriggers(root).overlaps.some(pair=>pair.sharedTriggers?.includes('审查过度工程')));
});
test('skill audit recognizes shared triggers in ASCII quotes',t=>{
  const root=fixture(t);skill(root,'one','one','Use when the user says "release audit" to verify production infrastructure changes.');
  skill(root,'two','two','Answer "release audit" by investigating typography, colors, illustrations, and animations.');
  assert.ok(auditSkillTriggers(root).overlaps.some(p=>p.sharedTriggers?.includes('release audit')));
});
test('shipped review skills have distinct triggering boundaries',()=>{
  const {readSkill}=require('../lib/audit-skill-triggers.cjs');
  const base=path.resolve(__dirname,'../../Codex适配/.agents/skills');
  const concise=readSkill(path.join(base,'caveman-review/SKILL.md')).description;
  assert.match(concise,/明确要求/);
  assert.doesNotMatch(concise,/触发词：code review/);
  assert.ok(!auditSkillTriggers(path.resolve(base,'../..')).overlaps.some(p=>p.sharedTriggers?.includes('审查过度工程')));
});

test('smoke needs actual rule, skill, and hook evidence; echoing the prompt is insufficient',()=>{
  const expected={rule:'RULE_123',skill:'SKILL_456',hook:'HOOK_789'};
  assert.equal(gradeSmoke({exitCode:0,finalText:'OK',expected}).status,'incomplete');
  assert.equal(gradeSmoke({exitCode:0,finalText:Object.values(expected).join(' '),expected}).status,'incomplete');
  assert.equal(gradeSmoke({exitCode:0,finalText:Object.values(expected).join(' '),expected,hookEvidence:{token:expected.hook,event:'SessionStart'}}).status,'passed');
  assert.equal(gradeSmoke({exitCode:1,finalText:Object.values(expected).join(' '),expected,hookEvidence:{token:expected.hook,event:'SessionStart'}}).status,'failed');
});
test('smoke extracts only final assistant output, not echoed input or tool logs',()=>{
  assert.equal(extractFinalText('codex','{"type":"item.completed","item":{"type":"command_execution","aggregated_output":"secret"}}\n{"type":"item.completed","item":{"type":"agent_message","text":"final"}}'),'final');
  assert.equal(extractFinalText('claude','{"type":"result","result":"final"}'),'final');
  assert.equal(extractFinalText('grok','{"result":"final"}'),'final');
  assert.equal(extractFinalText('codex','RULE_123 SKILL_456 HOOK_789'),'');
});
test('smoke diagnoses model/account errors from structured stdout without exposing logs',()=>{
  const stdout=JSON.stringify({type:'error',message:'The configured model is not supported when using Codex with a ChatGPT account.'});
  assert.equal(diagnoseClient({stdout,stderr:''}),'configured_model_unavailable');
});
test('smoke client arguments never bypass trust or permissions',()=>{
  for(const adapter of ['codex','claude','grok']) {
    const args=buildClientArgs(adapter,'probe prompt');
    assert.ok(args.includes('probe prompt'));
    assert.doesNotMatch(args.join(' '),/dangerously|bypass|always-approve|acceptEdits/);
  }
  assert.throws(()=>buildClientArgs('unknown','prompt'));
  assert.equal(findClient('definitely-missing-client',[]),null);
});
test('smoke bounds real child process execution and reports a timeout',async t=>{
  const root=fixture(t);
  const result=await runClient(process.execPath,['-e','setTimeout(()=>{},10000)'],{cwd:root,timeout:150});
  assert.equal(result.error.code,'ETIMEDOUT');
  assert.equal(result.status,null);
});
test('smoke preparation isolates probes and does not mutate source project',t=>{
  const root=fixture(t),base=fixture(t);
  put(root,'AGENTS.md','# Project rules');
  put(root,'.codex/hooks.json','{"hooks":{"SessionStart":[]}}');
  skill(root,'original','original','Use for original task.');
  const probe=prepareSmoke(root,'codex',{tempBase:base});
  assert.equal(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),'# Project rules');
  assert.equal(fs.existsSync(path.join(root,'.agents/skills/harness-client-smoke')),false);
  assert.ok(fs.readFileSync(path.join(probe.directory,'AGENTS.md'),'utf8').includes(probe.expected.rule));
  assert.ok(fs.readFileSync(path.join(probe.directory,'.agents/skills/harness-client-smoke/SKILL.md'),'utf8').includes(probe.expected.skill));
  assert.equal(fs.existsSync(path.join(probe.directory,'.agents/smoke-hook-evidence.json')),false);
});
test('shared development tools stay byte-identical across adapters',()=>{
  for(const name of ['detect-project-checks.cjs','audit-skill-triggers.cjs','client-smoke.cjs','check-installed-layout.cjs']) {
    const canonical=fs.readFileSync(path.resolve(__dirname,'../lib',name));
    for(const folder of ['Codex适配','Claude-Code适配','Grok适配','WorkBuddy适配']) assert.ok(fs.readFileSync(path.resolve(__dirname,'../..',folder,'.agents/scripts',name)).equals(canonical),folder+'/'+name);
  }
});

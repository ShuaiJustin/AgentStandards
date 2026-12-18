'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {applyToProject,parseArgs}=require('../lib/apply-slim-lib.cjs');
const {validateInstallation}=require('../lib/check-installed-layout.cjs');
const kit=path.resolve(__dirname,'../..');
const adapters=['codex','claude','grok','workbuddy','dsh','antigravity'];

function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'harness-portable-'));
  t.after(()=>{
    const resolved=fs.realpathSync(root);
    assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('harness-portable-'));
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  return root;
}
function put(root,rel,text) {const p=path.join(root,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,text);}
function snapshot(root) {
  const rows={};
  function walk(dir) {
    for(const e of fs.readdirSync(dir,{withFileTypes:true})) {
      const p=path.join(dir,e.name);
      assert.equal(fs.lstatSync(p).isSymbolicLink(),false);
      if(e.isDirectory())walk(p);
      else if(e.isFile())rows[path.relative(root,p)]=crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  }
  walk(root);return rows;
}
for(const adapter of adapters) {
  test('portable '+adapter+' installs native layout, protects customization and repeats',t=>{
    const root=fixture(t);
    put(root,'AGENTS.md','# Project-owned instruction\n');
    put(root,'CLAUDE.md','# Project-owned Claude instruction\n');
    put(root,'business.txt','user-owned fixture\n');
    const options={target:root,adapters:[adapter],kitRoot:kit};
    applyToProject(options);
    const result=validateInstallation(root,[adapter]);
    assert.equal(result.ok,true,JSON.stringify(result.errors));
    assert.match(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),/Project-owned instruction/);
    assert.match(fs.readFileSync(path.join(root,'CLAUDE.md'),'utf8'),/Project-owned Claude instruction/);
    assert.equal(fs.readFileSync(path.join(root,'business.txt'),'utf8'),'user-owned fixture\n');
    const before=snapshot(root);applyToProject(options);assert.deepEqual(snapshot(root),before);
    const mcp=JSON.parse(fs.readFileSync(path.join(root,'.agents/mcp/catalog.json'),'utf8'));
    const optional=JSON.parse(fs.readFileSync(path.join(root,'.agents/skills-optional/manifest.json'),'utf8'));
    assert.equal(mcp.default_enabled,false);assert.deepEqual(mcp.servers,[]);
    assert.equal(optional.default_enabled,false);assert.deepEqual(optional.packs,{});
  });
}
test('all six adapters preserve project skill and customized config with conflict candidate',t=>{
  const root=fixture(t);
  put(root,'.agents/skills/project-owned/SKILL.md','---\nname: project-owned\ndescription: Validate project-owned inventory rules.\n---\n# Custom\n');
  const options={target:root,adapters:['all'],kitRoot:kit};
  applyToProject(options);
  put(root,'.codex/config.toml','# Project-owned local policy\n');
  applyToProject(options);
  assert.equal(fs.readFileSync(path.join(root,'.codex/config.toml'),'utf8'),'# Project-owned local policy\n');
  assert.ok(fs.existsSync(path.join(root,'.agents/incoming/.codex/config.toml')));
  for(const entry of ['.claude/skills/project-owned/SKILL.md','.workbuddy/skills/project-owned/SKILL.md']) assert.ok(fs.existsSync(path.join(root,entry)));
  assert.equal(validateInstallation(root,adapters).ok,true);
});
test('dry run has no writes and invalid arguments fail closed',t=>{
  const root=fixture(t);put(root,'business.txt','keep');const before=snapshot(root);
  applyToProject({target:root,adapters:['all'],kitRoot:kit,dryRun:true});
  assert.deepEqual(snapshot(root),before);
  assert.throws(()=>parseArgs(['--target',root,'--unknown']));
  assert.throws(()=>applyToProject({target:kit,adapters:['codex'],kitRoot:kit}));
  assert.throws(()=>applyToProject({target:root,adapters:['unknown'],kitRoot:kit}));
});
test('linked write destinations are rejected before touching outside data',t=>{
  const root=fixture(t),outside=fixture(t);put(outside,'sentinel.txt','keep');
  fs.symlinkSync(outside,path.join(root,'.agents'),'junction');
  assert.throws(()=>applyToProject({target:root,adapters:['codex'],kitRoot:kit}),/Linked/);
  assert.deepEqual(fs.readdirSync(outside),['sentinel.txt']);
  assert.equal(fs.readFileSync(path.join(outside,'sentinel.txt'),'utf8'),'keep');
  fs.unlinkSync(path.join(root,'.agents'));
});

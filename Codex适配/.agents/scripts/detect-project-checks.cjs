#!/usr/bin/env node
// Read-only discovery. A declared command is evidence of intent, not proof it is safe or passes.
const fs = require('node:fs');
const path = require('node:path');

function detectProjectChecks(root) {
  root = path.resolve(root);
  const commands = [], warnings = [];
  const skip = new Set(['.git','.agents','.codex','.claude','.grok','node_modules','.venv','venv','dist','build','target','vendor','coverage']);
  let visited = 0;
  function visit(dir, depth) {
    if (++visited > 200) { if (!warnings.includes('Directory limit reached (200)')) warnings.push('Directory limit reached (200)'); return; }
    const entries = fs.readdirSync(dir,{withFileTypes:true});
    const files = new Set(entries.filter(e=>e.isFile()).map(e=>e.name));
    const cwd = path.relative(root,dir).split(path.sep).join('/') || '.';
    const source = name => path.posix.join(cwd,name);
    const add = (kind, executable, args, evidence) => commands.push({kind,cwd,executable,args,source:source(evidence),status:'unverified'});
    if (files.has('package.json')) {
      try {
        const pkg = JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8').replace(/^\uFEFF/,''));
        const locks = [['pnpm-lock.yaml','pnpm'],['yarn.lock','yarn'],['package-lock.json','npm'],['npm-shrinkwrap.json','npm'],['bun.lock','bun'],['bun.lockb','bun']];
        // Workspaces commonly inherit their package manager from a parent lockfile.
        let parent = dir, managers = [], declaration = pkg.packageManager;
        while (true) {
          managers = [...new Set(locks.filter(([name])=>fs.existsSync(path.join(parent,name))).map(([,name])=>name))];
          if (!declaration && fs.existsSync(path.join(parent,'package.json'))) {
            try { declaration = JSON.parse(fs.readFileSync(path.join(parent,'package.json'),'utf8').replace(/^\uFEFF/,'')).packageManager; }
            catch { warnings.push(`${source('package.json')}: invalid ancestor package.json`); }
          }
          if (managers.length || parent === root) break;
          parent = path.dirname(parent);
        }
        const declared = typeof declaration === 'string' ? declaration.match(/^(npm|pnpm|yarn|bun)@/)?.[1] : null;
        if ((declaration && !declared) || managers.length > 1 || (declared && managers.length && !managers.includes(declared))) warnings.push(`${source('package.json')}: conflicting or unsupported package managers; choose explicitly`);
        else {
          const manager = declared || managers[0] || 'npm';
          for (const kind of ['build','test','lint','typecheck','check']) {
            const script = pkg.scripts?.[kind];
            if (typeof script !== 'string' || !script.trim()) continue;
            if (/--watch\b|\bwatch\b|--ui\b/.test(script)) { warnings.push(`${source('package.json')}: ${kind} is interactive; not proposed`); continue; }
            add(kind,manager,['run',kind],'package.json');
          }
        }
      } catch (e) { warnings.push(`${source('package.json')}: ${e.message}`); }
    }
    const pyproject = files.has('pyproject.toml') ? fs.readFileSync(path.join(dir,'pyproject.toml'),'utf8') : '';
    const pytestConfig = ['pytest.ini','.pytest.ini'].find(name=>files.has(name));
    if (pytestConfig || /^\s*\[tool\.pytest\.ini_options\]/m.test(pyproject) || (files.has('setup.cfg') && /^\s*\[tool:pytest\]/m.test(fs.readFileSync(path.join(dir,'setup.cfg'),'utf8')))) {
      add('test',files.has('uv.lock')?'uv':'python',files.has('uv.lock')?['run','pytest']:['-m','pytest'],pytestConfig || (pyproject.includes('[tool.pytest.ini_options]')?'pyproject.toml':'setup.cfg'));
    }
    if (/^\s*\[tool\.ruff(?:\]|\.)/m.test(pyproject)) add('lint','ruff',['check','.'],'pyproject.toml');
    const solutions = [...files].filter(n=>/\.(?:sln|slnx)$/.test(n)).sort();
    const dotnet = solutions.length ? solutions : [...files].filter(n=>/\.(?:csproj|fsproj|vbproj)$/.test(n)).sort();
    for (const manifest of dotnet) {
      add('build','dotnet',['build',manifest],manifest);
      // Test commands require a declared test project, not every class library.
      if (solutions.includes(manifest) || /Microsoft\.NET\.Test\.Sdk|<IsTestProject>\s*true/i.test(fs.readFileSync(path.join(dir,manifest),'utf8'))) add('test','dotnet',['test',manifest],manifest);
    }
    if (files.has('go.mod')) { add('build','go',['build','./...'],'go.mod');add('test','go',['test','./...'],'go.mod'); }
    if (files.has('Cargo.toml')) { add('build','cargo',['build'],'Cargo.toml');add('test','cargo',['test'],'Cargo.toml'); }
    if (depth < 3) for (const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && !skip.has(entry.name)) visit(path.join(dir,entry.name),depth+1);
    }
  }
  visit(root,0);
  return {version:1,status:commands.length?'detected':'unresolved',commands,warnings};
}
if (require.main === module) {
  try { console.log(JSON.stringify(detectProjectChecks(process.argv[2] || process.cwd()),null,2)); }
  catch (e) { console.error(e.message);process.exitCode=2; }
}
module.exports = {detectProjectChecks};

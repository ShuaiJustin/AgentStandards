const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const kit = path.resolve(__dirname, '../..');
const bash = process.platform === 'win32'
  ? path.join(process.env.ProgramFiles || '<PROJECT_ROOT>', 'Git/bin/bash.exe') : 'bash';
const variants = [
  {name:'Codex PowerShell', shell:'powershell', script:'Codex适配/.codex/hooks/mark-review-needed.ps1'},
  {name:'Codex Bash', shell:'bash', script:'Codex适配/.codex/hooks/mark-review-needed.sh'},
];
const reads = [
  `node -e "const files=['src.cjs'];console.log(files.map(x=>x))"`,
  `node -e "const b={files:{}};console.log(Object.entries(b.files).filter(([k,v])=>typeof v!=='object'&&String(v).length<200),Object.keys(b.files).filter(n=>['.codex/hooks/mark-review-needed.ps1','.codex/hooks/mark-review-needed.sh'].includes(n)))"`,
  `node -e 'const value=3>2;console.log(value,"src.cjs")'`,
  `node -e "const value=3>>1;console.log(value,'src.cjs')"`,
  `node -e "console.log('> src.cjs')"`,
  `node -e "console.log([1].map(x=>x),'src.cjs')" 2>&1`,
  `Write-Output "src.cjs => value"`,
  `node read.cjs "out>name.ts"`,
  `bash -lc 'node -e "console.log([1].map(x=>x))" src.cjs 2>&1'`,
  `powershell.exe -NoProfile -Command 'node -e "console.log([1].map(x=>x))" src.cjs 2>&1'`,
];
const writes = [
  'node read.cjs > "out name.ts"',
  "node read.cjs >> 'out name.ts'",
  'node read.cjs 2> "out.ts"',
  'node read.cjs &> "out.ts"',
  'node read.cjs *> "out.ts"',
  'node read.cjs>"out.ts"',
  'node -e "console.log([1].map(x=>x))" > out.ts',
  'node -e "console.log([1].map(x=>x))" >> "out.ts"',
  'node -e "console.log([1].map(x=>x))" 2> "out.ts"',
  'node -e "console.log([1].map(x=>x))" 2>&1 > "out.ts"',
  'node -e "console.log([1].map(x=>x))" | Set-Content "out.ts"',
  'node -e "console.log([1].map(x=>x))" | Out-File "out.ts"',
  'node -e "console.log([1].map(x=>x))" | tee "out.ts"',
  'cp source.cjs "out.ts"',
  'mv source.cjs "out.ts"',
  'sed -i s/old/new/ src/main.cs',
  'perl -pi -e s/old/new/ src/main.cs',
  `bash -lc 'node read.cjs > "out name.ts"'`,
  `powershell.exe -NoProfile -Command 'node read.cjs > "out name.ts"'`,
  `cmd.exe /c "node read.cjs>out.ts"`,
  `bash -lc 'cp "source.cjs" "out.ts"'`,
  `powershell.exe -Command 'Set-Content "out.ts" changed'`,
  '$(cp source.cjs out.ts)',
  'node -e "console.log([1].map(x=>x))" 2>&1 && mv source.cjs out.ts',
];

function invoke(variant, root, command) {
  const file = path.join(kit, variant.script);
  const env = {...process.env, GIT_OPTIONAL_LOCKS:'0', CODEX_AUTO_PUSH:'0', CLAUDE_AUTO_PUSH:'0', GROK_AUTO_PUSH:'0'};
  for (const key of ['CODEX_WORKSPACE_ROOT', 'GROK_WORKSPACE_ROOT', 'CLAUDE_PROJECT_DIR', 'ROOT_HYGIENE_ROOT', 'CODEX_REVIEW_NEEDED_FLAG']) delete env[key];
  const executable = variant.shell === 'powershell' ? 'powershell.exe' : bash;
  const args = variant.shell === 'powershell' ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file] :
    [process.platform === 'win32' ? file.replace(/\\/g, '/').replace(/^([A-Z]):/i, (_, drive) => '/' + drive.toLowerCase()) : file];
  // The readonly/write command is only Hook input; it is never executed.
  const result = spawnSync(executable, args, {
    cwd:root, env, input:JSON.stringify({cwd:root, tool_name:'Bash', tool_input:{command}}),
    encoding:'utf8', windowsHide:true, timeout:15000,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

for (const variant of variants) test(`${variant.name}: quoted expressions and actual shell writes`, async t => {
  if (variant.shell === 'powershell' && process.platform !== 'win32') return t.skip('Windows-only wrapper');
  if (variant.shell === 'bash' && process.platform === 'win32') assert.ok(fs.existsSync(bash));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-quoted-redirection-'));
  t.after(() => {
    const real = fs.realpathSync(root);
    assert.equal(path.dirname(real), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('harness-quoted-redirection-'));
    fs.rmSync(real, {recursive:true, force:true});
  });
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Isolated quote classification fixture\n');
  fs.mkdirSync(path.join(root, '.agents'));
  const flag = path.join(root, '.codex/evolution/review-needed.flag');
  for (const command of reads) await t.test(`read: ${command}`, () => {
    invoke(variant, root, command);
    assert.equal(fs.existsSync(flag), false);
    fs.mkdirSync(path.dirname(flag), {recursive:true});
    const sentinel = Buffer.from('original business review pending\n');
    fs.writeFileSync(flag, sentinel);
    const before = fs.statSync(flag).mtimeMs;
    invoke(variant, root, command);
    assert.deepEqual(fs.readFileSync(flag), sentinel);
    assert.equal(fs.statSync(flag).mtimeMs, before);
    fs.unlinkSync(flag);
  });
  for (const command of writes) await t.test(`write: ${command}`, () => {
    invoke(variant, root, command);
    assert.equal(fs.existsSync(flag), true);
    fs.unlinkSync(flag);
  });
});

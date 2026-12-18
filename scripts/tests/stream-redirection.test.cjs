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
  {name:'Codex PowerShell', adapter:'codex', shell:'powershell', script:'Codex适配/.codex/hooks/mark-review-needed.ps1', stop:'Codex适配/.codex/hooks/stop-gate.ps1'},
  {name:'Codex Bash', adapter:'codex', shell:'bash', script:'Codex适配/.codex/hooks/mark-review-needed.sh', stop:'Codex适配/.codex/hooks/stop-gate.sh'},
  {name:'Grok runner', adapter:'grok', shell:'node', script:'Grok适配/.grok/hooks/hook-runner.cjs', stop:'Grok适配/.grok/hooks/hook-runner.cjs'},
];
const reads = [
  'node read.cjs 2>&1',
  'node read.cjs 1>&2',
  'node read.cjs *>&1',
  'node read.cjs 2>&1 1>&2',
  '@(node read.cjs 2>&1)',
  '$(node read.cjs 2>&1)',
  'node read.cjs 2>&1; git status --short 1>&2',
  'node read.cjs 2>&1 | Select-Object -First 1',
  'node read.cjs 2>&1 && git status --short',
  'node read.cjs 2>&1|cat',
  'node read.cjs >&2',
  'node read.cjs 3>&2',
];
const writes = [
  'node read.cjs > out',
  'node read.cjs >> out',
  'node read.cjs 2> out',
  'node read.cjs &> out',
  'node read.cjs *> out',
  'node read.cjs >out',
  'node read.cjs>out',
  'node read.cjs 2>&1 > out',
  'node read.cjs > out 2>&1',
  'node read.cjs 2>&1>out',
  'node read.cjs 2>&1out',
  'node read.cjs 2>&1 | tee out',
  'node read.cjs | Set-Content out',
  'node read.cjs | Out-File out',
  'node read.cjs | Tee-Object -FilePath out',
  'node read.cjs 2>&1 && cp source.cjs output.cjs',
  'node read.cjs 2>&1 && Set-Content out.cjs changed',
  'sed -i s/old/new/ src/main.cs',
];

function environment() {
  const env = {...process.env, GIT_OPTIONAL_LOCKS:'0', CODEX_AUTO_PUSH:'0', CLAUDE_AUTO_PUSH:'0', GROK_AUTO_PUSH:'0'};
  for (const key of ['CODEX_WORKSPACE_ROOT', 'GROK_WORKSPACE_ROOT', 'CLAUDE_PROJECT_DIR', 'ROOT_HYGIENE_ROOT',
    'CLAUDE_HOOK_MODE', 'GROK_HOOK_MODE', 'CODEX_REVIEW_NEEDED_FLAG']) delete env[key];
  return env;
}
function invoke(variant, root, payload, stop = false) {
  const file = path.join(kit, stop ? variant.stop : variant.script);
  let executable = process.execPath;
  let args = [file, stop ? 'stop-gate' : 'mark-review'];
  if (variant.shell === 'powershell') {
    executable = 'powershell.exe';
    args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file];
  } else if (variant.shell === 'bash') {
    executable = bash;
    const bashFile = process.platform === 'win32'
      ? file.replace(/\\/g, '/').replace(/^([A-Z]):/i, (_, drive) => '/' + drive.toLowerCase()) : file;
    args = [bashFile];
  }
  const result = spawnSync(executable, args, {
    cwd:root, env:environment(), input:JSON.stringify({cwd:root, ...payload}),
    encoding:'utf8', windowsHide:true, timeout:15000,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}

for (const variant of variants) test(`${variant.name}: stream merging preserves the write-review gate`, async t => {
  if (variant.shell === 'powershell' && process.platform !== 'win32') return t.skip('Windows-only wrapper');
  if (variant.shell === 'bash' && process.platform === 'win32') assert.ok(fs.existsSync(bash), 'Git Bash must be available');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stream-redirection-'));
  t.after(() => {
    const real = fs.realpathSync(root);
    assert.equal(path.dirname(real), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('harness-stream-redirection-'));
    fs.rmSync(real, {recursive:true, force:true});
  });
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Isolated Hook fixture\n');
  fs.mkdirSync(path.join(root, '.agents'));
  const flag = path.join(root, `.${variant.adapter}/evolution/review-needed.flag`);
  const shellPayload = command => ({tool_name:'Bash', tool_input:{command}});
  for (const command of reads) await t.test(`read: ${command}`, () => {
    // The command is Hook input data, never an executable test command.
    invoke(variant, root, shellPayload(command));
    assert.equal(fs.existsSync(flag), false, 'a stream-only read must not create a review flag');
  });
  await t.test('Stop remains clear after stream-only reads', () => {
    assert.equal(invoke(variant, root, {stop_hook_active:false}, true), '');
  });
  await t.test('an existing review flag is preserved by a read', () => {
    fs.mkdirSync(path.dirname(flag), {recursive:true});
    const sentinel = Buffer.from('original pending review\n');
    fs.writeFileSync(flag, sentinel);
    const before = fs.statSync(flag).mtimeMs;
    invoke(variant, root, shellPayload('node read.cjs 2>&1'));
    assert.deepEqual(fs.readFileSync(flag), sentinel);
    assert.equal(fs.statSync(flag).mtimeMs, before);
    fs.unlinkSync(flag);
  });
  for (const command of writes) await t.test(`write: ${command}`, () => {
    invoke(variant, root, shellPayload(command));
    assert.equal(fs.existsSync(flag), true, 'a real redirect or compound mutation must require review');
    fs.unlinkSync(flag);
  });
  await t.test('original direct code modification still requires review', () => {
    const payload = variant.adapter === 'codex'
      ? {tool_name:'apply_patch', tool_input:{command:'*** Update File: src/main.cs\n@@\n-old\n+new'}}
      : {tool_name:'Edit', tool_input:{file_path:path.join(root, 'src/main.cs')}};
    invoke(variant, root, payload);
    assert.equal(fs.existsSync(flag), true);
  });
});

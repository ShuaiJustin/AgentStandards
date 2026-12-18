const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const hooks = path.resolve(__dirname, '../../Codex适配/.codex/hooks');
const {patchOutsideRoot} = require(path.join(hooks, 'patch-outside-root.cjs'));

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const base = fs.mkdtempSync(path.join(temp, 'patch-root-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(base)), temp);
    assert.ok(path.basename(base).startsWith('patch-root-'));
    fs.rmSync(base, {recursive: true, force: true});
  });
  const root = path.join(base, 'repo');
  const cwd = path.join(root, 'sub');
  const sibling = path.join(base, 'repo-other');
  fs.mkdirSync(cwd, {recursive: true});
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Project');
  fs.writeFileSync(path.join(root, 'main.ts'), 'local');
  function event(body) {
    return {
      hook_event_name: 'PostToolUse', tool_name: 'apply_patch', cwd,
      tool_input: {command: `*** Begin Patch\n${body}\n*** End Patch`},
    };
  }
  return {root, sibling, event};
}

test('only complete patches with every target outside the harness root are exempt', t => {
  const {root, sibling, event} = fixture(t);
  const add = '*** Add File: ../../repo-other/out.ts\n+*** Delete File: ../main.ts';
  const update = `*** Update File: ${sibling}/out.ts`;
  const moved = '*** Move to: ../../repo-other/next.ts';
  const hunk = '@@\n-old\n+new';
  const outside = body => patchOutsideRoot(root, event(body));
  assert.ok(outside(`${add}\n*** Delete File: ${sibling}/gone.ts`));
  assert.ok(outside(`${update}\n${moved}\n${hunk}\n@@ context\n+x`));
  assert.ok(outside(`${update}\n-old\n+new\n*** End of File`));
  assert.ok(patchOutsideRoot(root, {...event('*** Delete File: gone.ts'), cwd: sibling}));
  for (const patch of [
    `${add}\n*** Delete File: ../main.ts`,
    `${update}\n*** Move to: ../main.ts\n${hunk}`,
    `*** Update File: ../main.ts\n${moved}\n${hunk}`,
    `${add}\n*** Move to: out.ts`, `${add}\n*** Delete File: `,
    `${update}\n@@\n${hunk}`, `${update}\n@@`, `${update}\n@@bad\n+x`,
    `${update}\n${moved}\n${moved}\n${hunk}`, `${add}\n *** Update File: main.ts`,
    `${add}\n*** Unknown: local.ts`, `*** Delete File: ${sibling}/missing/gone.ts`,
    '*** Delete File: C:main.ts', '*** Delete File: \\\\server\\share\\main.ts',
  ]) assert.equal(outside(patch), false, patch);
  assert.equal(patchOutsideRoot(root, {...event(add), cwd: undefined}), false);
  assert.equal(patchOutsideRoot(root, {...event(add), tool_target_is_remote: true}), false);
});

test('links and ambiguous path traversal keep the original review decision', t => {
  const {root, sibling, event} = fixture(t);
  fs.linkSync(path.join(root, 'main.ts'), path.join(sibling, 'linked.ts'));
  fs.symlinkSync(root, path.join(sibling, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const target of ['linked.ts', 'alias/main.ts', 'alias/../gone.ts']) {
    assert.equal(patchOutsideRoot(root, event(`*** Delete File: ${sibling}/${target}`)), false);
  }
});

for (const shell of ['bash', 'powershell']) test(`Codex ${shell} preserves a pending flag on an external patch`, t => {
  const windows = process.platform === 'win32';
  if (!windows && shell === 'powershell') return t.skip('Windows wrapper');
  const {root, sibling, event} = fixture(t);
  const directory = path.join(sibling, '独立 目录');
  fs.mkdirSync(directory);
  const flag = path.join(root, '.codex/evolution/review-needed.flag');
  fs.mkdirSync(path.dirname(flag), {recursive: true});
  fs.writeFileSync(flag, 'pending');
  fs.utimesSync(flag, 1000000000, 1000000000);
  const before = fs.statSync(flag, {bigint: true}).mtimeNs;
  const bash = windows ? path.join(process.env.ProgramFiles, 'Git/bin/bash.exe') : 'bash';
  const script = path.join(hooks, 'mark-review-needed.sh');
  const args = shell === 'bash'
    ? [windows ? script.replace(/\\/g, '/').replace(/^([A-Z]):/i, (_, drive) => '/' + drive.toLowerCase()) : script]
    : ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(hooks, 'mark-review-needed.ps1')];
  const env = {...process.env, CODEX_WORKSPACE_ROOT: root, CODEX_REVIEW_NEEDED_FLAG: flag};
  function invoke(target) {
    const result = spawnSync(shell === 'bash' ? bash : 'powershell.exe', args, {
      cwd: root, input: JSON.stringify(event(`*** Add File: ${target}\n+ok`)), env,
      encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  }
  invoke(path.join(directory, '中文.ts'));
  assert.equal(fs.readFileSync(flag, 'utf8'), 'pending');
  assert.equal(fs.statSync(flag, {bigint: true}).mtimeNs, before);
  invoke('../main.TS');
  assert.notEqual(fs.readFileSync(flag, 'utf8'), 'pending');
});

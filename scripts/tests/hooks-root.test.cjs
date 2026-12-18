const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const kit = path.resolve(__dirname, '../..');
const adapters = {codex:'Codex适配/.codex', claude:'Claude-Code适配/.claude', grok:'Grok适配/.grok'};
const bash = process.platform === 'win32' ? path.join(process.env.ProgramFiles || '<PROJECT_ROOT>', 'Git/bin/bash.exe') : 'bash';

function put(root, relative, body) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, body);
}
function fixture(t, marked = false) {
  const ancestor = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-hook-root-'));
  t.after(() => {
    const real = fs.realpathSync(ancestor);
    assert.equal(path.dirname(real), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('harness-hook-root-'));
    fs.rmSync(real, {recursive:true, force:true});
  });
  const project = path.join(ancestor, 'project');
  fs.mkdirSync(project);
  // A global runtime directory alone must not turn its ancestor into a project.
  fs.mkdirSync(path.join(ancestor, '.grok/hooks'), {recursive:true});
  if (marked) {
    // A genuine nested harness project still takes precedence over the outer Git repo.
    git(ancestor, 'init', '--quiet');
    put(project, 'AGENTS.md', '# Grok project\n');
    fs.mkdirSync(path.join(project, '.grok/hooks'), {recursive:true});
  }
  return {ancestor, project};
}
function git(cwd, ...args) {
  const result = spawnSync('git', args, {cwd, encoding:'utf8', windowsHide:true});
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}
function environment() {
  const env = {...process.env, CODEX_AUTO_PUSH:'0', CLAUDE_AUTO_PUSH:'0', GROK_AUTO_PUSH:'0'};
  for (const key of ['CODEX_WORKSPACE_ROOT', 'GROK_WORKSPACE_ROOT', 'CLAUDE_PROJECT_DIR', 'ROOT_HYGIENE_ROOT',
    'CLAUDE_HOOK_MODE', 'GROK_HOOK_MODE', 'CODEX_REVIEW_NEEDED_FLAG', 'CODEX_EVOLUTION_SIGNALS', 'CODEX_USER_MESSAGE']) delete env[key];
  return env;
}
function run(adapter, script, mode, payload, cwd, shell = 'node') {
  const file = path.join(kit, adapters[adapter], 'hooks', script);
  let executable = process.execPath, args = [file, ...mode];
  if (shell === 'powershell') {
    executable = 'powershell.exe';
    args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file];
  } else if (shell === 'bash') {
    executable = bash;
    const bashPath = process.platform === 'win32' ? file.replace(/\\/g, '/').replace(/^([A-Z]):/i, (_, drive) => '/' + drive.toLowerCase()) : file;
    args = [bashPath];
  }
  const result = spawnSync(executable, args, {cwd, input:JSON.stringify(payload), env:environment(), encoding:'utf8', windowsHide:true, timeout:15000});
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout;
}

for (const outerGit of [false,true]) test(`registered Codex Windows launcher finds nested harness root (${outerGit ? 'outer Git' : 'non-Git'})`, t => {
  if (process.platform !== 'win32') return t.skip('Windows-only command override');
  const {ancestor,project}=fixture(t);
  if (outerGit) git(ancestor,'init','--quiet');
  put(project,'AGENTS.md','# Local harness\n');
  for (const file of ['task-state.ps1','task-state.cjs']) put(project,`.codex/hooks/${file}`,fs.readFileSync(path.join(kit,adapters.codex,'hooks',file)));
  put(project,'.codex/state/active-task.json',JSON.stringify({goal:'launcher local task'}));
  const cwd=path.join(project,'src','nested'); fs.mkdirSync(cwd,{recursive:true});
  const config=JSON.parse(fs.readFileSync(path.join(kit,adapters.codex,'hooks.json'),'utf8'));
  const command=config.hooks.PreCompact[0].hooks[0].commandWindows;
  // Execute the complete registration as the native Windows PowerShell shell does.
  // Extracting the inner -Command body misses premature variable interpolation.
  const result=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-Command',command],{cwd,input:JSON.stringify({cwd,hook_event_name:'SessionStart'}),env:environment(),encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(result.status,0,result.stderr||result.error?.message);
  assert.ok(JSON.parse(result.stdout).hookSpecificOutput.additionalContext.includes('launcher local task'));
});

for (const shell of ['powershell', 'bash']) {
  test(`Codex SessionStart hygiene returns JSON for clean and polluted roots (${shell})`, t => {
    if (shell === 'powershell' && process.platform !== 'win32') return t.skip('Windows-only wrapper');
    const {project}=fixture(t);
    put(project,'AGENTS.md','# Local project\n');
    put(project,'.agents/scripts/scan-root-hygiene.cjs',fs.readFileSync(path.join(kit,'Codex适配/.agents/scripts/scan-root-hygiene.cjs')));
    for (const polluted of [false,true]) {
      if (polluted) put(project,'_tmp_probe.py','# synthetic pollution\n');
      const output=JSON.parse(run('codex',`check-root-hygiene.${shell === 'powershell' ? 'ps1' : 'sh'}`,[],{},project,shell));
      assert.equal(output.continue,true);
      assert.equal(output.hookSpecificOutput.hookEventName,'SessionStart');
      assert.ok(output.hookSpecificOutput.additionalContext.includes(polluted ? '_tmp_probe.py' : 'no root pollution'));
      assert.ok(!polluted || fs.existsSync(path.join(project,'_tmp_probe.py')), 'SessionStart only reports, never cleans');
    }
  });
  test(`Codex SessionStart pending evolution notice returns JSON (${shell})`, t => {
    if (shell === 'powershell' && process.platform !== 'win32') return t.skip('Windows-only wrapper');
    const {project}=fixture(t);
    put(project,'AGENTS.md','# Local project\n');
    put(project,'.codex/evolution/signals.jsonl','{"type":"synthetic"}\n');
    const output=JSON.parse(run('codex',`check-evolution.${shell === 'powershell' ? 'ps1' : 'sh'}`,[],{},project,shell));
    assert.equal(output.continue,true);
    assert.equal(output.hookSpecificOutput.hookEventName,'SessionStart');
    assert.ok(output.hookSpecificOutput.additionalContext.includes('evolution-engine'));
    assert.equal(fs.readFileSync(path.join(project,'.codex/evolution/signals.jsonl'),'utf8'),'{"type":"synthetic"}\n');
  });
}

for (const adapter of Object.keys(adapters)) {
  for (const marked of [false, true]) test(`${adapter} task state uses ${marked ? 'nearest marked Grok project over outer Git' : 'cwd instead of ancestor global Grok hooks'}`, t => {
    const {ancestor, project} = fixture(t, marked);
    const cwd = marked ? path.join(project, 'src') : project;
    fs.mkdirSync(cwd, {recursive:true});
    put(project, `.${adapter}/state/active-task.json`, JSON.stringify({goal:'local task', phase:'verify', next_step:'review'}));
    put(ancestor, `.${adapter}/state/active-task.json`, JSON.stringify({goal:'ancestor task', phase:'wrong', next_step:'wrong'}));
    const output = JSON.parse(run(adapter, 'task-state.cjs', [], {cwd, hook_event_name:'SessionStart'}, cwd) || '{}');
    assert.ok(output.hookSpecificOutput?.additionalContext.includes('goal: local task'));
    assert.ok(!output.hookSpecificOutput.additionalContext.includes('ancestor task'));
  });
}
test('Codex PostCompact continues with the local lifecycle notice despite global Grok ancestor', t => {
  const {ancestor, project} = fixture(t);
  put(project, '.codex/state/active-task.json', JSON.stringify({goal:'local task'}));
  const output = JSON.parse(run('codex', 'task-state.cjs', [], {cwd:project, hook_event_name:'PostCompact'}, project) || '{}');
  assert.equal(output.continue, true);
  assert.equal(output.hookSpecificOutput, undefined);
  assert.ok(output.systemMessage.includes(project));
  assert.ok(!fs.existsSync(path.join(ancestor, '.codex')));
});
test('Codex PowerShell task state preserves a Unicode cwd from UTF-8 Hook input', t => {
  if (process.platform !== 'win32') return t.skip('Windows PowerShell only');
  const {project} = fixture(t);
  const cwd = path.join(project, '恢复项目');
  put(cwd, 'AGENTS.md', '# Codex project\n');
  put(cwd, '.codex/state/active-task.json', JSON.stringify({goal:'unicode cwd'}));
  const output = JSON.parse(run('codex', 'task-state.ps1', [], {cwd, hook_event_name:'SessionStart'}, project, 'powershell') || '{}');
  assert.ok(output.hookSpecificOutput?.additionalContext.includes('goal: unicode cwd'));
  assert.ok(output.hookSpecificOutput.additionalContext.includes(cwd));
});
for (const adapter of ['claude', 'grok']) {
  for (const behavior of ['direct edit', 'Git change', 'feedback']) test(`${adapter} ${behavior} stays in the local project below global Grok hooks`, t => {
    const {ancestor, project} = fixture(t);
    let payload = {cwd:project, tool_name:'Edit', tool_input:{file_path:path.join(project, 'main.cpp')}};
    let mode = 'mark-review', relative = `.${adapter}/evolution/review-needed.flag`;
    if (behavior === 'Git change') {
      git(project, 'init', '--quiet');
      put(project, 'main.cpp', 'int main() {}\n');
      payload = {cwd:project, tool_name:'Bash', tool_input:{command:'generator'}};
    } else if (behavior === 'feedback') {
      mode = 'feedback'; relative = `.${adapter}/evolution/signals.jsonl`;
      payload = {cwd:project, prompt:'根本没有按规则执行'};
    }
    run(adapter, 'hook-runner.cjs', [mode], payload, project);
    assert.ok(fs.existsSync(path.join(project, relative)), 'local Hook evidence must exist');
    assert.ok(!fs.existsSync(path.join(ancestor, relative)), 'ancestor must not receive evidence');
    if (behavior === 'feedback') assert.equal(JSON.parse(fs.readFileSync(path.join(project, relative), 'utf8')).summary, payload.prompt);
  });
}
for (const shell of ['powershell', 'bash']) {
  for (const adapter of shell === 'powershell' ? ['codex'] : ['codex', 'claude']) {
    for (const mode of ['mark-review-needed', 'detect-feedback-signal']) test(`${adapter} ${shell} ${mode} ignores global Grok ancestor`, t => {
      if (shell === 'powershell' && process.platform !== 'win32') return t.skip('Windows PowerShell only');
      if (shell === 'bash' && process.platform === 'win32' && !fs.existsSync(bash)) return t.skip('Git Bash unavailable');
      const {ancestor, project} = fixture(t);
      const review = mode === 'mark-review-needed';
      const payload = review ? {tool_name:'apply_patch', tool_input:{command:'*** Update File: src/main.cpp', file_path:path.join(project, 'main.cpp')}} : {prompt:'根本没有按规则执行'};
      run(adapter, `${mode}.${shell === 'powershell' ? 'ps1' : 'sh'}`, [], payload, project, shell);
      const relative = `.${adapter}/evolution/${review ? 'review-needed.flag' : 'signals.jsonl'}`;
      assert.ok(fs.existsSync(path.join(project, relative)), 'local Hook evidence must exist');
      assert.ok(!fs.existsSync(path.join(ancestor, relative)), 'ancestor must not receive evidence');
      if (!review) {
        const record = JSON.parse(fs.readFileSync(path.join(project, relative), 'utf8').replace(/^\uFEFF/, ''));
        assert.equal(record.message || record.summary, payload.prompt);
      }
    });
  }
}

#!/usr/bin/env node
/**
 * Grok harness hook runner (ported from Claude-Code 3.5.1).
 * Modes: check-evolution | check-root-hygiene | guard-root-write | pre-commit |
 *         auto-push | mark-review | feedback | stop-gate | domain-agent-bash
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function readPayload() {
  try {
    const raw = fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '').trim();
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}


function toolCommand(payload) {
  const input = payload.tool_input || payload.toolInput || {};
  return typeof input.command === 'string' ? input.command : '';
}

function toolFilePath(payload) {
  const input = payload.tool_input || payload.toolInput || {};
  return clean(input.file_path || input.filePath || input.path || input.notebook_path || input.notebookPath || '', 2000);
}

function toolNameOf(payload) {
  return String(payload.tool_name || payload.toolName || '');
}

function isShellTool(name) {
  return /^(?:Bash|run_terminal_command|Shell)$/i.test(name);
}

function isWriteTool(name) {
  return /^(?:Write|Edit|MultiEdit|NotebookEdit|search_replace|apply_patch)$/i.test(name);
}

function stopHookActiveOf(payload) {
  return Boolean(payload.stop_hook_active || payload.stopHookActive);
}

function agentTypeOf(payload) {
  return payload.agent_type || payload.agentType || payload.subagent_type || payload.subagentType || '';
}

function repoRoot(cwd) {
  // Prefer the nearest harness project root over a parent monorepo git root.
  // contract-tool may live under a parent git repo without its own .git.
  const start = path.resolve(
    process.env.CODEX_WORKSPACE_ROOT ||
      process.env.GROK_WORKSPACE_ROOT ||
      process.env.CLAUDE_PROJECT_DIR ||
      process.env.ROOT_HYGIENE_ROOT ||
      cwd ||
      process.cwd()
  );

  let dir = start;
  for (let i = 0; i < 16; i += 1) {
    const hasGrok = fs.existsSync(path.join(dir, 'AGENTS.md')) && fs.existsSync(path.join(dir, '.grok', 'hooks'));
    const hasAgents =
      fs.existsSync(path.join(dir, 'AGENTS.md')) && fs.existsSync(path.join(dir, '.agents'));
    const hasClaude =
      fs.existsSync(path.join(dir, 'CLAUDE.md')) && fs.existsSync(path.join(dir, '.claude'));
    const hasCodex =
      fs.existsSync(path.join(dir, 'AGENTS.md')) && fs.existsSync(path.join(dir, '.codex'));
    if (hasGrok || hasAgents || hasClaude || hasCodex) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: start,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  return start;
}

function clean(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function isRestrictedDomainAgent(payload) {
  const t = agentTypeOf(payload); return t === 'browser-qa' || t === 'release-verifier';
}

function gitWriteCommand(command) {
  const argument = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
  const valueOption = String.raw`(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\s+|=)${argument}`;
  const flagOption = String.raw`(?:-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks)`;
  return new RegExp(`(^|\\s)git(?:\\.exe)?(?:\\s+(?:${valueOption}|${flagOption}))*\\s+(?:commit|push|merge|rebase|tag)(?:\\s|$)`, 'i').test(command);
}

function scanShellCommand(command) {
  const words = [];
  let word = '';
  let wordStarted = false;
  let quote = '';

  function pushWord() {
    if (!wordStarted) return;
    words.push(word);
    word = '';
    wordStarted = false;
  }

  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    const next = command[index + 1];

    if (quote) {
      if (character === quote) {
        quote = '';
        continue;
      }
      if (quote === '"') {
        if (character === '$' && next === '(') {
          return { danger: 'shell chaining, piping, redirection, or command substitution is forbidden', words: [] };
        }
        if ((character === '\\' || character === '`') && next !== undefined) {
          word += next;
          wordStarted = true;
          index += 1;
          continue;
        }
      }
      word += character;
      wordStarted = true;
      continue;
    }

    if (character === '\r' || character === '\n') {
      return { danger: 'shell chaining, piping, redirection, or command substitution is forbidden', words: [] };
    }
    if (/\s/.test(character)) {
      pushWord();
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      wordStarted = true;
      continue;
    }
    if (character === '\\') {
      if (next === undefined) return { danger: 'unterminated shell escape is forbidden', words: [] };
      word += next;
      wordStarted = true;
      index += 1;
      continue;
    }
    if (character === '`') {
      if (next !== undefined && /[;&|<>"']/.test(next)) {
        word += next;
        wordStarted = true;
        index += 1;
        continue;
      }
      return { danger: 'shell chaining, piping, redirection, or command substitution is forbidden', words: [] };
    }
    if (character === '$' && next === '(') {
      return { danger: 'shell chaining, piping, redirection, or command substitution is forbidden', words: [] };
    }
    if (/[;&|<>]/.test(character)) {
      return { danger: 'shell chaining, piping, redirection, or command substitution is forbidden', words: [] };
    }
    word += character;
    wordStarted = true;
  }

  if (quote) return { danger: 'unterminated shell quote is forbidden', words: [] };
  pushWord();
  return { danger: '', words };
}

function commandName(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(?:cmd|exe|bat|ps1|sh)$/i, '')
    .toLowerCase();
}

function packageManagerReleaseAction(words, managerIndex) {
  const optionsWithValue = new Set([
    '--prefix', '--dir', '-c', '--cwd', '--workspace', '-w', '--filter', '-f',
    '--config', '--userconfig', '--cache', '--registry', '--store-dir', '--global-dir',
    '--use-yarnrc', '--mutex', '--project', '-p', '--location', '--global-folder',
    '--modules-folder', '--virtual-store-dir', '--state-dir', '--lockfile-dir',
  ]);

  function nextPositional(startIndex) {
    let index = startIndex;
    while (index < words.length) {
      const token = words[index];
      if (token === '--') return { index, delimiter: true };
      if (!token.startsWith('-')) return { index, delimiter: false };
      const option = token.toLowerCase();
      if (!option.includes('=') && optionsWithValue.has(option)) index += 1;
      index += 1;
    }
    return { index, delimiter: false };
  }

  let runIndex = -1;
  for (let index = managerIndex + 1; index < words.length; index += 1) {
    const token = String(words[index] || '').toLowerCase();
    if (token === '--') break;
    if (token === 'run' || token === 'run-script') {
      runIndex = index;
      break;
    }
  }

  let positional = nextPositional(runIndex >= 0 ? runIndex + 1 : managerIndex + 1);
  if (positional.delimiter) return false;

  const script = String(words[positional.index] || '').toLowerCase();
  for (const prefix of ['deploy', 'release', 'upload']) {
    if (script === prefix || ':._-'.includes(script[prefix.length]) && script.startsWith(prefix)) return true;
  }
  return false;
}

function packageManagerRunInvocation(words, managerIndex, cwd) {
  const manager = commandName(words[managerIndex]);
  const directoryOptions = new Set(
    manager === 'npm' ? ['--prefix']
      : manager === 'pnpm' ? ['--dir', '--cwd', '-c']
        : ['--cwd']);
  let packageDirectory = cwd;
  let runIndex = -1;

  for (let index = managerIndex + 1; index < words.length; index += 1) {
    const token = String(words[index] || '');
    const lower = token.toLowerCase();
    const equals = lower.match(/^(--prefix|--dir|--cwd|-c)=(.*)$/);
    if (equals) {
      if (!directoryOptions.has(equals[1])) continue;
      if (!equals[2]) return { uncertain: 'package directory option has no value' };
      packageDirectory = path.resolve(cwd, token.slice(token.indexOf('=') + 1));
      continue;
    }
    if (directoryOptions.has(lower)) {
      const value = words[index + 1];
      if (!value) return { uncertain: 'package directory option has no value' };
      packageDirectory = path.resolve(cwd, value);
      index += 1;
      continue;
    }
    if (lower === 'run' || lower === 'run-script') {
      runIndex = index;
      break;
    }
  }

  if (runIndex < 0) return null;
  let scriptIndex = runIndex + 1;
  while (scriptIndex < words.length) {
    const token = String(words[scriptIndex] || '');
    const lower = token.toLowerCase();
    if (token === '--') return { uncertain: 'package script name is hidden behind an argument delimiter' };
    const equals = lower.match(/^(--prefix|--dir|--cwd|-c)=(.*)$/);
    if (equals && directoryOptions.has(equals[1])) {
      if (!equals[2]) return { uncertain: 'package directory option has no value' };
      packageDirectory = path.resolve(cwd, token.slice(token.indexOf('=') + 1));
      scriptIndex += 1;
      continue;
    }
    if (directoryOptions.has(lower)) {
      const value = words[scriptIndex + 1];
      if (!value) return { uncertain: 'package directory option has no value' };
      packageDirectory = path.resolve(cwd, value);
      scriptIndex += 2;
      continue;
    }
    if (token.startsWith('-')) {
      scriptIndex += 1;
      continue;
    }
    break;
  }
  const script = words[scriptIndex];
  if (!script) return { uncertain: 'package script name is missing' };
  return {
    manager: commandName(words[managerIndex]),
    packageDirectory,
    script,
  };
}

function dangerousPackageScriptName(value) {
  const script = String(value || '').toLowerCase();
  return ['deploy', 'release', 'upload', 'publish'].some((prefix) =>
    script === prefix || (script.startsWith(prefix) && ':._-'.includes(script[prefix.length])));
}

function scanPackageScript(script) {
  const commands = [];
  let words = [];
  let word = '';
  let wordStarted = false;
  let quote = '';
  let uncertain = '';

  function pushWord() {
    if (!wordStarted) return;
    words.push(word);
    word = '';
    wordStarted = false;
  }

  function pushCommand() {
    pushWord();
    if (words.length) commands.push(words);
    words = [];
  }

  for (let index = 0; index < script.length; index += 1) {
    const character = script[index];
    const next = script[index + 1];

    if (quote) {
      if (character === quote) {
        quote = '';
        continue;
      }
      if (quote === '"' && (character === '\\' || character === '`') && next !== undefined) {
        word += next;
        wordStarted = true;
        index += 1;
        continue;
      }
      if (quote === '"' && character === '$' && next === '(') uncertain ||= 'command substitution could not be fully inspected';
      word += character;
      wordStarted = true;
      continue;
    }

    if (character === "'" || character === '"') {
      quote = character;
      wordStarted = true;
      continue;
    }
    if (character === '\\') {
      if (next === undefined) {
        uncertain ||= 'package script ends with an escape';
        continue;
      }
      word += next;
      wordStarted = true;
      index += 1;
      continue;
    }
    if (character === '`') {
      if (next !== undefined && /[;&|<>"']/.test(next)) {
        word += next;
        wordStarted = true;
        index += 1;
      } else {
        uncertain ||= 'backtick command substitution could not be fully inspected';
      }
      continue;
    }
    if (character === '$' && next === '(') uncertain ||= 'command substitution could not be fully inspected';
    if (character === '\r' || character === '\n' || /[;&|]/.test(character)) {
      pushCommand();
      if (next === character) index += 1;
      continue;
    }
    if (character === '<' || character === '>') {
      pushWord();
      if (next === character) index += 1;
      continue;
    }
    if (/\s/.test(character)) {
      pushWord();
      continue;
    }
    word += character;
    wordStarted = true;
  }

  if (quote) uncertain ||= 'package script has an unterminated quote';
  pushCommand();
  return { commands, uncertain };
}

function envWrappedCommandIndex(words, envIndex) {
  const optionsWithValue = new Set(['-u', '--unset', '-c', '--chdir', '-s', '--split-string', '--argv0']);
  let index = envIndex + 1;
  while (index < words.length) {
    const token = words[index];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      index += 1;
      continue;
    }
    if (token === '--') return index + 1 < words.length ? index + 1 : -1;
    if (token.startsWith('-')) {
      if (optionsWithValue.has(token.toLowerCase())) index += 1;
      index += 1;
      continue;
    }
    return index;
  }
  return -1;
}

function genericEnvironmentRead(source, marker, explicitAccess) {
  let offset = 0;
  while (true) {
    const markerIndex = source.indexOf(marker, offset);
    if (markerIndex < 0) return false;
    const suffix = source.slice(markerIndex + marker.length);
    if (!explicitAccess(suffix)) return true;
    offset = markerIndex + marker.length;
  }
}

function credentialEnumerationDanger(words, commandIndex = 0) {
  while (commandIndex < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[commandIndex])) commandIndex += 1;
  const executable = commandName(words[commandIndex]);
  if (executable === 'env') {
    const nestedIndex = envWrappedCommandIndex(words, commandIndex);
    return nestedIndex < 0 ? 'environment enumeration is forbidden' : credentialEnumerationDanger(words, nestedIndex);
  }
  if (executable === 'printenv' || executable === 'set') return 'environment enumeration is forbidden';
  if (executable === 'get-childitem' || executable === 'get-item' || executable === 'dir') {
    if (/^env:/i.test(words[commandIndex + 1] || '')) return 'environment enumeration is forbidden';
  }
  if (/^node(?:\d+(?:\.\d+)*)?$/.test(executable)) {
    const source = words.slice(commandIndex + 1).join(' ');
    if (genericEnvironmentRead(source, 'process.env', (suffix) =>
      /^\.[A-Za-z_][A-Za-z0-9_]*/.test(suffix) || /^\[\s*["'][A-Za-z_][A-Za-z0-9_]*["']\s*\]/.test(suffix))) {
      return 'generic process.env reads are forbidden';
    }
  }
  if (/^python(?:\d+(?:\.\d+)*)?$/.test(executable)) {
    const source = words.slice(commandIndex + 1).join(' ');
    const genericEnviron = genericEnvironmentRead(source, 'os.environ', (suffix) =>
      /^\[\s*["'][A-Za-z_][A-Za-z0-9_]*["']\s*\]/.test(suffix) || /^\.get\s*\(\s*["'][A-Za-z_][A-Za-z0-9_]*["']\s*\)/.test(suffix));
    const genericGetenv = genericEnvironmentRead(source, 'os.getenv', (suffix) =>
      /^\s*\(\s*["'][A-Za-z_][A-Za-z0-9_]*["']\s*\)/.test(suffix));
    if (genericEnviron || genericGetenv) return 'generic Python environment reads are forbidden';
  }
  if (executable === 'ruby') {
    const source = words.slice(commandIndex + 1).join(' ');
    if (genericEnvironmentRead(source, 'ENV', (suffix) =>
      /^\s*\[\s*["'][A-Za-z_][A-Za-z0-9_]*["']\s*\]/.test(suffix))) {
      return 'generic Ruby ENV reads are forbidden';
    }
  }
  return '';
}

function releaseActionCommand(words, depth = 0) {
  let commandIndex = 0;
  while (commandIndex < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[commandIndex])) commandIndex += 1;
  const executable = commandName(words[commandIndex]);
  if (/^(?:deploy|release|upload)$/.test(executable)) return true;

  for (let index = commandIndex; index < words.length; index += 1) {
    if (/^(?:npm|pnpm|yarn)$/.test(commandName(words[index])) && packageManagerReleaseAction(words, index)) {
      return true;
    }
  }

  if (depth < 3) {
    for (let index = commandIndex; index < words.length; index += 1) {
      const wrapper = commandName(words[index]);
      let nestedIndex = -1;
      if (/^(?:bash|sh|zsh|fish)$/.test(wrapper)) {
        for (let optionIndex = index + 1; optionIndex < words.length; optionIndex += 1) {
          if (/^(?:-c|-lc|-cl|--command)$/i.test(words[optionIndex])) {
            nestedIndex = optionIndex + 1;
            break;
          }
        }
      } else if (wrapper === 'cmd') {
        for (let optionIndex = index + 1; optionIndex < words.length; optionIndex += 1) {
          if (/^\/(?:c|k)$/i.test(words[optionIndex])) {
            nestedIndex = optionIndex + 1;
            break;
          }
        }
      } else if (wrapper === 'powershell' || wrapper === 'pwsh') {
        for (let optionIndex = index + 1; optionIndex < words.length; optionIndex += 1) {
          if (/^(?:-Command|-c)$/i.test(words[optionIndex])) {
            nestedIndex = optionIndex + 1;
            break;
          }
        }
      }
      if (nestedIndex >= 0) {
        const nested = scanShellCommand(words[nestedIndex] || '');
        if (nested.danger || releaseActionCommand(nested.words, depth + 1)) return true;
      }
    }
  }

  if (executable === 'gh') {
    let argumentIndex = commandIndex + 1;
    while (argumentIndex < words.length) {
      const argument = words[argumentIndex];
      if (/^(?:--repo|-R|--hostname)$/.test(argument)) {
        argumentIndex += 2;
        continue;
      }
      if (argument.startsWith('-')) {
        argumentIndex += 1;
        continue;
      }
      return argument.toLowerCase() === 'release';
    }
  }
  return false;
}

function shellWrapperCommand(words, commandIndex) {
  const executable = commandName(words[commandIndex]);
  let optionPattern = null;
  if (/^(?:bash|sh|zsh|fish)$/.test(executable)) optionPattern = /^(?:-c|-lc|-cl|--command)$/i;
  if (executable === 'cmd') optionPattern = /^\/(?:c|k)$/i;
  if (executable === 'powershell' || executable === 'pwsh') optionPattern = /^(?:-Command|-c)$/i;
  if (!optionPattern) return '';
  for (let index = commandIndex + 1; index < words.length; index += 1) {
    if (optionPattern.test(words[index])) return String(words[index + 1] || '');
  }
  return '';
}

function packageScriptCommandDanger(words) {
  let commandIndex = 0;
  while (commandIndex < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[commandIndex])) commandIndex += 1;
  if (commandName(words[commandIndex]) === 'env') {
    const nestedIndex = envWrappedCommandIndex(words, commandIndex);
    if (nestedIndex < 0) return 'environment enumeration is forbidden';
    commandIndex = nestedIndex;
  }

  const executable = commandName(words[commandIndex]);
  const args = words.slice(commandIndex + 1).map((word) => String(word).toLowerCase());
  const joined = words.slice(commandIndex).join(' ');
  const environmentDanger = executable === 'set' && args[0]?.includes('=')
    ? ''
    : credentialEnumerationDanger(words, commandIndex);
  if (environmentDanger) return environmentDanger;
  if (dangerousPackageScriptName(executable)) return 'deploy, release, upload, or publish commands are forbidden';
  if (executable === 'git' && args.some((arg) => /^(?:commit|push|merge|rebase|tag)$/.test(arg))) {
    return 'git commit, push, merge, rebase, or tag is forbidden';
  }
  if (executable === 'docker' && args.includes('push')) return 'container publishing is forbidden';
  if (executable === 'kubectl' && args.some((arg) => /^(?:apply|create|delete|patch|replace|edit|scale|rollout|set|annotate|label|taint|expose|run)$/.test(arg))) {
    return 'Kubernetes writes are forbidden';
  }
  if (executable === 'helm' && args.some((arg) => /^(?:install|upgrade|uninstall|rollback|push)$/.test(arg))) {
    return 'Helm deployment writes are forbidden';
  }
  if (/^(?:terraform|tofu)$/.test(executable) && args.some((arg) => /^(?:apply|destroy|import)$/.test(arg))) {
    return 'IaC writes are forbidden';
  }
  if (executable === 'aws' && args.some((arg) => /^(?:cp|sync|mv|rm|create|delete|update|put|upload|deploy|modify|attach|detach|authorize|revoke|associate|disassociate|terminate|start|stop|run|invoke)$/.test(arg))) {
    return 'AWS writes are forbidden';
  }
  if (executable === 'az' && args.some((arg) => /^(?:create|delete|update|set|add|remove|upload|deploy|start|stop|restart|invoke)$/.test(arg))) {
    return 'Azure writes are forbidden';
  }
  if (executable === 'gcloud' && args.some((arg) => /^(?:create|delete|update|set|add|remove|upload|deploy|start|stop|run|submit)$/.test(arg))) {
    return 'Google Cloud writes are forbidden';
  }
  if (/^(?:ssh|scp|rsync)$/.test(executable)) return 'remote shell or file transfer is forbidden';
  if (/^(?:curl|wget|invoke-webrequest|invoke-restmethod)$/.test(executable)) return 'external transfer or download commands are forbidden';
  if (executable === 'gh' && args.includes('release')) return 'release commands are forbidden';
  if (/^(?:npm|pnpm|yarn)$/.test(executable) && args.some((arg) => arg === 'publish')) return 'package publishing is forbidden';
  if (/(?:^|[\s"'`\\/])\.env(?:$|[\s"'`\\/.-])/i.test(joined)) return 'reading environment files is forbidden';
  if (/\b(?:Cookies?|Login\s+Data|Web\s+Data|Local\s+State)\b/i.test(joined)) return 'reading browser credential stores is forbidden';
  if (/(?:--?(?:password|passwd|token|secret|api[-_]?key|access[-_]?key|private[-_]?key|credential|authorization)(?:\s|=)|(?:password|pwd|token|secret|api[_-]?key)\s*=)/i.test(joined)) {
    return 'credential parameters are forbidden';
  }
  if (/^(?:psql|mysql|sqlcmd|mongosh|mongo|redis-cli)$/.test(executable) && /(?:\bprod(?:uction)?\b|prod[-_.][A-Za-z0-9.-]*|--production\b)/i.test(joined)) {
    return 'obvious production connections are forbidden';
  }
  return '';
}

function mergePackageInspection(current, next) {
  if (next.danger) return next;
  if (!current.uncertain && next.uncertain) return next;
  return current;
}

function inspectPackageInvocation(invocation, state) {
  if (invocation.uncertain) return invocation;
  if (dangerousPackageScriptName(invocation.script)) {
    return { danger: `package script ${invocation.script} is a deploy, release, upload, or publish action` };
  }
  if (state.depth >= 32) return { uncertain: 'package script recursion depth exceeded' };

  const packageJsonPath = path.join(invocation.packageDirectory, 'package.json');
  if (!fs.existsSync(packageJsonPath)) return { uncertain: `package.json was not found in ${invocation.packageDirectory}` };
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    return { uncertain: `package.json could not be parsed: ${error.message}` };
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || !manifest.scripts || typeof manifest.scripts !== 'object' || Array.isArray(manifest.scripts)) {
    return { uncertain: 'package.json scripts could not be determined' };
  }
  if (typeof manifest.scripts[invocation.script] !== 'string') {
    return { uncertain: `package script ${invocation.script} was not found` };
  }

  let inspection = { danger: '', uncertain: '' };
  for (const scriptName of [`pre${invocation.script}`, invocation.script, `post${invocation.script}`]) {
    if (!(scriptName in manifest.scripts)) continue;
    if (typeof manifest.scripts[scriptName] !== 'string') {
      inspection = mergePackageInspection(inspection, { uncertain: `package script ${scriptName} is not a string` });
      continue;
    }
    const key = `${path.resolve(invocation.packageDirectory)}\u0000${scriptName}`;
    if (state.active.has(key)) {
      inspection = mergePackageInspection(inspection, { uncertain: `package script recursion cycle includes ${scriptName}` });
      continue;
    }
    state.active.add(key);
    const nested = inspectPackageScriptText(manifest.scripts[scriptName], invocation.packageDirectory, {
      active: state.active,
      depth: state.depth + 1,
    });
    state.active.delete(key);
    inspection = mergePackageInspection(inspection, nested);
    if (inspection.danger) return inspection;
  }
  return inspection;
}

function inspectPackageScriptWords(words, cwd, state) {
  let commandIndex = 0;
  while (commandIndex < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[commandIndex])) commandIndex += 1;
  if (commandName(words[commandIndex]) === 'env') {
    const nestedIndex = envWrappedCommandIndex(words, commandIndex);
    if (nestedIndex < 0) return { danger: 'environment enumeration is forbidden' };
    commandIndex = nestedIndex;
  }

  const danger = packageScriptCommandDanger(words);
  if (danger) return { danger };

  const executable = commandName(words[commandIndex]);
  if (/^(?:npm|pnpm|yarn)$/.test(executable)) {
    const invocation = packageManagerRunInvocation(words, commandIndex, cwd);
    return invocation ? inspectPackageInvocation(invocation, state) : { danger: '', uncertain: '' };
  }

  const nestedCommand = shellWrapperCommand(words, commandIndex);
  if (nestedCommand) return inspectPackageScriptText(nestedCommand, cwd, state);
  return { danger: '', uncertain: '' };
}

function inspectPackageScriptText(script, cwd, state) {
  const scanned = scanPackageScript(script);
  let inspection = { danger: '', uncertain: scanned.uncertain };
  for (const words of scanned.commands) {
    inspection = mergePackageInspection(inspection, inspectPackageScriptWords(words, cwd, state));
    if (inspection.danger) return inspection;
  }
  return inspection;
}

function inspectPackageRunCommand(command, cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return { uncertain: 'payload.cwd is required to inspect package scripts' };
  return inspectPackageScriptText(command, path.resolve(cwd), { active: new Set(), depth: 0 });
}

function domainCommandDanger(command) {
  const shell = scanShellCommand(command);
  if (shell.danger) return shell.danger;
  const environmentDanger = credentialEnumerationDanger(shell.words);
  if (environmentDanger) return environmentDanger;
  if (/\bNew-Item\b/i.test(command) && !/(?:^|\s)-ItemType\s+Directory\b/i.test(command)) {
    return 'PowerShell file creation is forbidden';
  }
  const checks = [
    [/(?:^|[\s"'`\\/])\.env(?:$|[\s"'`\\/.-])/i, 'reading environment files is forbidden'],
    [/(?:\$(?:env:)?(?:\{)?(?:HOME|USERPROFILE)(?:\})?|%(?:HOME|USERPROFILE)%|Env:(?:HOME|USERPROFILE)|\b(?:printenv|set|get-childitem|get-item|dir|ls|echo)\b[^\r\n]*(?:HOME|USERPROFILE))/i, 'reading HOME or USERPROFILE is forbidden'],
    [/\b(?:Cookies?|Login\s+Data|Web\s+Data|Local\s+State)\b/i, 'reading browser credential stores is forbidden'],
    [/\b(?:cat|type|get-content|sqlite3|copy|cp|tar|zip|7z|rg|grep|findstr)\b[^\r\n]*\b(?:browser\s+profile|chrome\s+profile|firefox\s+profile|user\s+data)\b/i, 'reading browser profiles is forbidden'],
    [/(?:\$(?:env:)?(?:\{)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH)[A-Z0-9_]*(?:\})?|%[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH)[A-Z0-9_]*%|\b(?:printenv|set|get-childitem|get-item|echo)\b[^\r\n]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH))/i, 'reading credential environment variables is forbidden'],
    [/\b(?:npm|pnpm|yarn)(?:\.cmd|\.exe)?\s+(?:run\s+)?publish\b/i, 'package publishing is forbidden'],
    [/\bdocker(?:\.exe)?\s+push\b/i, 'container publishing is forbidden'],
    [/\bkubectl(?:\.exe)?\b[^\r\n]*\b(?:apply|create|delete|patch|replace|edit|scale|rollout|set|annotate|label|taint|expose|run)\b/i, 'Kubernetes writes are forbidden'],
    [/\bhelm(?:\.exe)?\b[^\r\n]*\b(?:install|upgrade|uninstall|rollback|push)\b/i, 'Helm deployment writes are forbidden'],
    [/\b(?:terraform|tofu)(?:\.exe)?\b[^\r\n]*\b(?:apply|destroy|import)\b/i, 'IaC writes are forbidden'],
    [/\baws(?:\.exe)?\b[^\r\n]*\b(?:cp|sync|mv|rm|create|delete|update|put|upload|deploy|modify|attach|detach|authorize|revoke|associate|disassociate|terminate|start|stop|run|invoke)\b/i, 'AWS writes are forbidden'],
    [/\baz(?:\.cmd|\.exe)?\b[^\r\n]*\b(?:create|delete|update|set|add|remove|upload|deploy|start|stop|restart|invoke)\b/i, 'Azure writes are forbidden'],
    [/\bgcloud(?:\.cmd|\.exe)?\b[^\r\n]*\b(?:create|delete|update|set|add|remove|upload|deploy|start|stop|run|submit)\b/i, 'Google Cloud writes are forbidden'],
    [/(?:^|\s)(?:ssh|scp|rsync)(?:\.exe)?(?:\s|$)/i, 'remote shell or file transfer is forbidden'],
    [/(?:^|\s)(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod)(?:\.exe)?(?:\s|$)/i, 'external transfer or download commands are forbidden'],
    [/(?:^|\s)(?:rm|rmdir|del|erase|mv|move|cp|copy|touch|tee|truncate|shred|unlink|dd)(?:\.exe)?(?:\s|$)/i, 'file write, delete, or move commands are forbidden'],
    [/(?:^|\s)(?:sed\s+-i|perl\s+-pi)(?:\s|$)/i, 'in-place file modification is forbidden'],
    [/(?:^|\s)(?:Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item)(?:\s|$)/i, 'PowerShell file writes are forbidden'],
    [/\b(?:writeFile|writeFileSync|appendFile|appendFileSync|unlinkSync|renameSync|copyFileSync)\s*\(/i, 'scripted file writes are forbidden'],
    [/(?:--?(?:password|passwd|token|secret|api[-_]?key|access[-_]?key|private[-_]?key|credential|authorization)(?:\s|=)|(?:password|pwd|token|secret|api[_-]?key)\s*=)/i, 'credential parameters are forbidden'],
    [/\b(?:psql|mysql|sqlcmd|mongosh|mongo|redis-cli)(?:\.exe)?\b[^\r\n]*(?:\bprod(?:uction)?\b|prod[-_.][A-Za-z0-9.-]*|--production\b)/i, 'obvious production connections are forbidden'],
  ];
  if (releaseActionCommand(shell.words)) return 'deploy, release, or upload commands are forbidden';
  if (gitWriteCommand(command)) return 'git commit, push, merge, rebase, or tag is forbidden';
  for (const [pattern, reason] of checks) {
    if (pattern.test(command)) return reason;
  }
  return '';
}

function domainAgentBash(payload) {
  if (!isRestrictedDomainAgent(payload)) return;
  if (!isShellTool(toolNameOf(payload)) && toolCommand(payload) === '') {
    // only gate shell tools
  }
  const command = toolCommand(payload);
  let danger = command.trim() ? domainCommandDanger(command) : 'missing shell command';
  const packageInspection = !danger && command.trim()
    ? inspectPackageRunCommand(command, payload.cwd || payload.workspaceRoot)
    : { danger: '', uncertain: '' };
  if (!danger && packageInspection.danger) danger = packageInspection.danger;
  const reason = danger
    ? `[domain-agent-bash] ${danger}.`
    : packageInspection.uncertain
      ? `[domain-agent-bash] ${packageInspection.uncertain}; explicit approval is required.`
      : `[domain-agent-bash] ${agentTypeOf(payload)} requires explicit approval for this exact shell command.`;
  // Grok PreToolUse: deny blocks; non-deny still surfaces reason via stdout JSON
  if (danger) {
    process.stdout.write(JSON.stringify({ decision: 'deny', reason }));
    process.exit(2);
  }
  // For "ask" cases Grok has no permissionDecision; emit deny-less note and allow (user permission system still applies)
  process.stdout.write(JSON.stringify({ decision: 'allow', reason }));
}

function isGitCommit(command) {
  const argument = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
  const valueOption = String.raw`(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\s+|=)${argument}`;
  const flagOption = String.raw`(?:-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks)`;
  return new RegExp(`(^|[;&|]\\s*|\\s)git(?:\\.exe)?(?:\\s+(?:${valueOption}|${flagOption}))*\\s+commit(?:\\s|$)`, 'i').test(command);
}

function hasGitContextOverride(command) {
  return /(^|[;&|]\s*|\s)git(?:\.exe)?[^\r\n;&|]*(?:\s-C(?:\s|=)|\s--git-dir(?:\s|=)|\s--work-tree(?:\s|=))/i.test(command);
}

function commandShell() {
  if (process.platform === 'win32') return process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
  return process.env.SHELL || '/bin/sh';
}


function runRootHygiene(root, mode, payload) {
  const script = path.join(root, '.agents', 'scripts', 'scan-root-hygiene.cjs');
  if (!fs.existsSync(script)) return;
  // Normalize Grok tool fields for shared scanner
  const normalized = Object.assign({}, payload || {});
  if (!normalized.tool_name && normalized.toolName) normalized.tool_name = normalized.toolName;
  if (!normalized.tool_input && normalized.toolInput) normalized.tool_input = normalized.toolInput;
  const input = mode === 'guard' ? JSON.stringify(normalized) : '';
  const result = spawnSync(process.execPath, [script, mode], {
    cwd: root,
    env: { ...process.env, ROOT_HYGIENE_ROOT: root },
    input,
    encoding: 'utf8',
    windowsHide: true,
  });
  let out = result.stdout || '';
  if (mode === 'guard' && result.status) {
    let reason = (result.stderr || '').trim() || 'Root hygiene write blocked.';
    try {
      const parsed = JSON.parse(out.trim());
      if (parsed && (parsed.reason || parsed.systemMessage)) reason = String(parsed.reason || parsed.systemMessage);
    } catch (_) {}
    process.stdout.write(JSON.stringify({ decision: 'deny', reason }));
    if (result.stderr) process.stderr.write(result.stderr);
    process.exit(2);
  }
  if (out) process.stdout.write(out);
  if (result.stderr) process.stderr.write(result.stderr);
}

function checkEvolution(root) {
  const signalsPath = path.join(root, '.grok', 'evolution', 'signals.jsonl');
  if (!fs.existsSync(signalsPath)) return;
  const lines = fs.readFileSync(signalsPath, 'utf8').split(/\r?\n/).filter(Boolean).length;
  if (lines) process.stdout.write(`[grok hook] ${lines} evolution signal(s) await user-approved review.`);
}

function preCommit(payload, root) {
  const command = clean(toolCommand(payload), 10000);
  if (!isGitCommit(command)) return;
  const verifyCommand = process.env.GROK_VERIFY_CMD;
  if (!verifyCommand) return;
  const result = spawnSync(verifyCommand, {
    cwd: root,
    shell: commandShell(),
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) {
    process.stderr.write(`${result.error.message}\n`);
    process.exit(2);
  }
  if (result.status !== 0) {
    process.stderr.write(`[grok hook] Verification failed with exit code ${result.status ?? 'unknown'}. Commit blocked.\n`);
    process.exit(2);
  }
}

function autoPush(payload, root) {
  if (isRestrictedDomainAgent(payload)) return;
  if (process.env.GROK_AUTO_PUSH !== '1') return;
  const command = clean(toolCommand(payload), 10000);
  if (!isGitCommit(command) || hasGitContextOverride(command)) return;
  const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  const name = branch.status === 0 ? branch.stdout.trim() : '';
  if (!name || name === 'HEAD' || ['main', 'master', 'production', 'release'].includes(name)) return;
  const result = spawnSync('git', ['push'], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) {
    process.stderr.write(`${result.error.message}\n`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

function markReview(payload, root) {
  if (isRestrictedDomainAgent(payload)) return;
  const codeFile = /(?:\.(?:c|h|cc|hh|cpp|hpp|cxx|hxx|m|mm|swift|kt|kts|java|cs|fs|fsx|vb|go|rs|py|pyi|js|jsx|mjs|cjs|ts|tsx|vue|svelte|php|rb|scala|sc|sh|bash|zsh|fish|ps1|psm1|psd1|sql|graphql|gql|proto|html|htm|xml|xaml|razor|cshtml|toml|yaml|yml)(?:\s|$|[;&|<>()\[\]{}"'])|(?:^|[\s\\/])(?:Dockerfile|Containerfile|Makefile|CMakeLists\.txt|Jenkinsfile)(?:\s|$|[;&|<>()\[\]{}"']))/im;
  const name = toolNameOf(payload);
  const directPath = toolFilePath(payload);
  let shouldMark = isWriteTool(name) && codeFile.test(directPath);

  if (!shouldMark && isShellTool(name)) {
    const cmd = toolCommand(payload);
    // Stream duplication is not a file write; retain other redirects and mutations.
    const mutationCommand = cmd.replace(/(?:\d+|\*)?>&\d+(?=$|[\s;|&)\]}])/g, '');
    const shellMutation = /(?:sed\s+-i|perl\s+-pi|git\s+(?:apply|checkout|restore|reset|clean|mv|rm)|\b(?:move|mv|copy|cp|remove-item|set-content|add-content|out-file|tee|tee-object)\b|>>?)/i;
    shouldMark = codeFile.test(cmd) && shellMutation.test(mutationCommand);
  }

  if (!shouldMark) {
    const status = spawnSync('git', ['status', '--short'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    });
    shouldMark = status.status === 0 && codeFile.test(status.stdout || '');
  }
  if (!shouldMark) return;
  const directory = path.join(root, '.grok', 'evolution');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'review-needed.flag'), `需要审查：代码变更于 ${new Date().toISOString()}\n`, 'utf8');
}

function captureFeedback(payload, root) {
  const summary = clean(
    payload.prompt || payload.userPrompt || payload.message || payload.text || '',
    500
  );
  if (!summary || !/不对|不是这样|你没看|错了|漏了|以后要|下次|没有按规则|没按规则|根本没有|不起作用|没起作用/.test(summary)) return;
  const directory = path.join(root, '.grok', 'evolution');
  fs.mkdirSync(directory, { recursive: true });
  const record = { time: new Date().toISOString(), source: 'user-correction', summary };
  fs.appendFileSync(path.join(directory, 'signals.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
}

function stopGate(payload, root) {
  if (stopHookActiveOf(payload)) return;
  const flagPath = path.join(root, '.grok', 'evolution', 'review-needed.flag');
  if (!fs.existsSync(flagPath)) return;
  const current = fs.readFileSync(flagPath, 'utf8');
  const seen = `${flagPath}.notified`;
  if (fs.existsSync(seen) && fs.readFileSync(seen, 'utf8') === current) return;
  fs.writeFileSync(seen, current, 'utf8');
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `代码变更尚未完成独立审查：${flagPath}`,
  }));
}

const mode = process.env.GROK_HOOK_MODE || process.argv[2] || '';
const payload = readPayload();
if (mode === 'domain-agent-bash') {
  domainAgentBash(payload);
} else if (!isRestrictedDomainAgent(payload) || (mode !== 'mark-review' && mode !== 'auto-push')) {
  const cwd = path.resolve(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd());
  const root = repoRoot(cwd);
  switch (mode) {
    case 'check-evolution':
      checkEvolution(root);
      break;
    case 'check-root-hygiene':
      runRootHygiene(root, 'scan', payload);
      break;
    case 'guard-root-write':
      runRootHygiene(root, 'guard', payload);
      break;
    case 'pre-commit':
      preCommit(payload, root);
      break;
    case 'auto-push':
      autoPush(payload, root);
      break;
    case 'mark-review':
      markReview(payload, root);
      break;
    case 'feedback':
      captureFeedback(payload, root);
      break;
    case 'stop-gate':
      stopGate(payload, root);
      break;
    default:
      break;
  }
}

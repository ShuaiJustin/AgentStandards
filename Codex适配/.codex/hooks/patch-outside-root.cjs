const fs = require('node:fs');
const path = require('node:path');

// Recognize a conservative subset of Codex patches. A partial parse must never
// turn a mixed patch into an exemption. In particular, retain BOTH move paths.
function patchTargets(command) {
  const lines = command.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch') return [];

  const targets = [];
  let operation;
  let canMove = false;
  let needsBody = false;
  let emptyChunk = false;
  for (const line of lines) {
    const header = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/.exec(line);
    if (header) {
      const [, kind, file] = header;
      if (file !== file.trim()) return [];
      if (kind === 'Move to') {
        if (!canMove) return [];
        canMove = false;
      } else {
        if (needsBody) return [];
        operation = kind;
        canMove = operation === 'Update File';
        needsBody = canMove;
      }
      targets.push(file);
      continue;
    }
    canMove = false;
    if (operation === 'Add File' && line.startsWith('+')) continue;
    if (operation !== 'Update File' || /^\s+\*\*\*/.test(line)) return [];
    if (line === '@@' || /^@@ \S/.test(line)) {
      if (emptyChunk) return [];
      emptyChunk = true;
      needsBody = true;
    } else if (line === '*** End of File' && !needsBody) {
      operation = undefined;
    } else if (/^[ +\-]/.test(line)) {
      emptyChunk = false;
      needsBody = false;
    } else {
      return [];
    }
  }
  return needsBody ? [] : targets;
}

const windows = process.platform === 'win32';
function localPath(file) {
  if (typeof file !== 'string' || !file || /[\x00-\x1f\ufffd\ud800-\udfff]/u.test(file)) return false;
  if (!windows) return !file.includes('\\') && !file.startsWith('//') && !file.includes(':');
  // Reject UNC, device, drive-relative and root-relative names, streams and
  // Win32 aliases that can be normalized differently by the caller.
  const rest = file.replace(/^[a-z]:[\\/]/i, '');
  return !/^[\\/]|[<>:"|?*]/.test(rest) && rest.split(/[\\/]/).every(part =>
    part === '.' || part === '..' ||
    (!/[ .]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)));
}

function outside(root, cwd, file) {
  if (!localPath(file)) return false;
  // Only leading "../" is safe to collapse without inspecting the skipped
  // directories. A link followed by ".." can have different physical parents.
  const parts = file.split(windows ? /[\\/]/ : '/');
  const firstName = parts.findIndex(part => part !== '.' && part !== '..' && part !== '');
  if (firstName < 0 || parts.slice(firstName).includes('..') || !parts.at(-1) || parts.at(-1) === '.') return false;
  const target = path.resolve(cwd, file);
  const relative = path.relative(root, target);
  if (!path.isAbsolute(relative) && !relative.startsWith('..' + path.sep)) return false;

  // PostToolUse can follow a deletion or move. Only the last component may
  // have disappeared. Compare directory identities as well as lexical paths
  // to catch alternate drive letters, case and short names.
  const parent = path.dirname(target);
  if (path.relative(parent, fs.realpathSync.native(parent)) !== '') return false;
  const rootId = fs.statSync(root, {bigint: true});
  if (!rootId.ino) return false;
  let current = path.parse(target).root;
  for (const part of target.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, {bigint: true, throwIfNoEntry: false});
    if (!stat) return current === target;
    if (stat.isSymbolicLink() || !stat.ino) return false;
    if (stat.dev === rootId.dev && stat.ino === rootId.ino) return false;
    if (current === target) return stat.isFile() && stat.nlink === 1n;
    if (!stat.isDirectory()) return false;
  }
  return false;
}

function patchOutsideRoot(root, event) {
  try {
    const {cwd, tool_input, tool_target_is_remote} = event;
    if (event.tool_name !== 'apply_patch' || (tool_target_is_remote != null && tool_target_is_remote !== false)) return false;
    if (![root, cwd].every(dir => localPath(dir) && path.isAbsolute(dir) &&
        !dir.split(windows ? /[\\/]/ : '/').includes('..') &&
        fs.statSync(dir).isDirectory() && path.relative(dir, fs.realpathSync.native(dir)) === '')) return false;
    if (!fs.existsSync(path.join(root, 'AGENTS.md')) && !fs.existsSync(path.join(root, '.git'))) return false;
    const targets = patchTargets(tool_input.command);
    return targets.length > 0 && targets.every(file => outside(root, cwd, file));
  } catch {
    return false;
  }
}

if (require.main === module) {
  try {
    const input = fs.readFileSync(0, 'utf8');
    const json = process.argv[3] === '--base64' ? Buffer.from(input, 'base64').toString('utf8') : input;
    const event = JSON.parse(json.replace(/^\uFEFF/, ''));
    if (patchOutsideRoot(process.argv[2], event)) process.stdout.write('outside');
  } catch {
    // Silence retains the calling hook's original review decision.
  }
}

module.exports = {patchOutsideRoot};

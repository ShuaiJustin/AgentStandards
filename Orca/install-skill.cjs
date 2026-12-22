#!/usr/bin/env node
'use strict';

// Explicit, single-skill installation. No Orca commands, configuration, or defaults.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const fail = (code) => { throw new Error(code); };
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const within = (root, child) => {
  const rel = path.relative(root, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
};
const normalFile = (p) => fs.existsSync(p) && fs.lstatSync(p).isFile() && !fs.lstatSync(p).isSymbolicLink();
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const emit = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n');
const store = (p, value, flag = 'w') => fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n', {flag});

function main() {
  const [action, ...args] = process.argv.slice(2);
  const manifest = readJson(path.join(__dirname, 'skills.json'));
  if (action === 'list' && args.length === 0) return emit(manifest.skills);
  if (!['plan', 'install', 'rollback'].includes(action)) fail('usage: list | plan/install/rollback --skill NAME --skills-dir ABS [--receipt ABS]');
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--skill', '--skills-dir', '--receipt'].includes(args[i]) || !args[i + 1] || options[args[i]]) fail('invalid_arguments');
    options[args[i]] = args[i + 1];
  }
  const skill = options['--skill'];
  const entry = manifest.skills.find((x) => x.name === skill);
  if (!entry || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill)) fail('unknown_skill');
  const dir = options['--skills-dir'];
  if (!dir || !path.isAbsolute(dir) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail('skills_dir_must_exist_and_be_absolute');
  const root = fs.realpathSync(dir); // Existing home aliases/junctions may resolve here.
  const packageRoot = fs.realpathSync(__dirname);
  if (within(packageRoot, root) || within(root, packageRoot)) fail('target_overlaps_source_package');
  const dest = path.join(root, skill);
  const targetFile = path.join(dest, 'SKILL.md');
  const receiptArg = options['--receipt'];
  let receiptPath;
  if (receiptArg) {
    if (!path.isAbsolute(receiptArg)) fail('receipt_must_be_absolute');
    receiptPath = path.join(fs.realpathSync(path.dirname(receiptArg)), path.basename(receiptArg));
    if (within(root, receiptPath) || within(packageRoot, receiptPath)) fail('receipt_must_be_outside_skills_and_package');
    if (fs.existsSync(receiptPath) && !normalFile(receiptPath)) fail('receipt_must_be_normal_file');
  }
  if (action !== 'plan' && !receiptPath) fail('receipt_required');
  const safeDest = () => {
    if (fs.existsSync(dest) && (fs.lstatSync(dest).isSymbolicLink() || !fs.lstatSync(dest).isDirectory())) fail('target_must_be_normal_directory');
  };
  const validReceipt = (r) => {
    if (r.schema !== 1 || r.skill !== skill || r.skillsDir !== root || r.target !== targetFile || typeof r.created !== 'boolean' || !/^[a-f0-9]{64}$/.test(r.sha256)) fail('receipt_target_mismatch');
  };
  const prior = receiptPath && fs.existsSync(receiptPath) ? readJson(receiptPath) : null;
  if (prior) validReceipt(prior);

  if (action === 'rollback') {
    if (!prior) fail('receipt_not_found');
    if (prior.state === 'rolled-back') return emit({action, outcome: 'unchanged', receipt: receiptPath});
    if (prior.state !== 'installed') fail('receipt_not_installed');
    safeDest();
    if (prior.created) {
      if (!normalFile(targetFile) || sha(fs.readFileSync(targetFile)) !== prior.sha256) fail('rollback_refused_content_changed');
      if (fs.readdirSync(dest).some((name) => name !== 'SKILL.md')) fail('rollback_refused_extra_files');
      // Delete only our exact file and its now-empty directory, never recursively.
      fs.unlinkSync(targetFile);
      fs.rmdirSync(dest);
    }
    store(receiptPath, {...prior, state: 'rolled-back', rolledBackAt: new Date().toISOString()});
    return emit({action, outcome: prior.created ? 'removed-owned-skill' : 'preserved-preexisting-skill', receipt: receiptPath});
  }

  const source = path.join(__dirname, 'skills', skill, 'SKILL.md');
  if (!normalFile(source)) fail('source_must_be_normal_file');
  const bytes = fs.readFileSync(source);
  const hash = sha(bytes);
  if (hash !== entry.sha256) fail('source_hash_mismatch');
  safeDest();
  const exists = fs.existsSync(dest);
  if (exists && (!normalFile(targetFile) || sha(fs.readFileSync(targetFile)) !== hash)) fail('target_conflict_preserved');
  if (prior && (prior.state !== 'installed' || prior.sha256 !== hash)) fail('receipt_already_used_choose_new_path');
  if (prior && !exists) fail('receipt_target_missing');
  const outcome = exists ? 'unchanged' : 'create';
  if (action === 'plan') return emit({action, outcome, skill, source, target: targetFile, sha256: hash, writes: 0});
  if (prior) return emit({action, outcome: 'unchanged', receipt: receiptPath, target: targetFile, sha256: hash});

  const receipt = {schema: 1, state: 'pending', skill, source, skillsDir: root,
    target: targetFile, sha256: hash, created: !exists, at: new Date().toISOString()};
  store(receiptPath, receipt, 'wx');
  try {
    if (!exists) {
      fs.mkdirSync(dest); // Fails on a concurrent creator instead of adopting its files.
      fs.writeFileSync(targetFile, bytes, {flag: 'wx'});
    }
    store(receiptPath, {...receipt, state: 'installed'});
  } catch (error) {
    store(receiptPath, {...receipt, state: 'failed', error: error.code || error.message});
    throw error; // Leave any partial files visible for inspection; no broad cleanup.
  }
  emit({action, outcome, receipt: receiptPath, target: targetFile, sha256: hash});
}

try { main(); } catch (error) {
  process.stderr.write(JSON.stringify({ok: false, error: error.message}) + '\n');
  process.exitCode = 1;
}

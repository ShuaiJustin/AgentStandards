#!/usr/bin/env node
// Single-adapter entry; all and every option use the unified installer.
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const kit = process.env.HARNESS_KIT_ROOT || path.resolve(__dirname, '../..');
const args = process.argv.slice(2);
if (!args.includes('--adapters')) args.push('--adapters', 'antigravity');
const result = spawnSync(process.execPath, [path.join(kit, 'scripts/apply-to-project.cjs'), ...args], {stdio:'inherit', windowsHide:true});
process.exit(result.status == null ? 1 : result.status);

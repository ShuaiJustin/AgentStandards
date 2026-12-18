#!/usr/bin/env node
// Legacy project command. Full source-package checks stay in the adapter sources.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length > 2 || args.some(arg => arg.startsWith('-'))) {
  console.error('[installed-layout] Usage: node .agents/scripts/validate-template.mjs [project-root] [adapters]');
  console.error('[installed-layout] Source metadata generation (--write-metadata) must run in the original adapter source directory.');
  process.exitCode = 2;
} else {
  const require = createRequire(import.meta.url);
  const { validateInstallation } = require('./check-installed-layout.cjs');
  const root = args[0] || resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const result = validateInstallation(root, args[1]?.split(','));
  for (const error of result.errors) console.error(`[installed-layout] ${error}`);
  if (result.ok) console.log(`[installed-layout] OK: ${result.adapters.join(',')}`);
  process.exitCode = result.ok ? 0 : 2;
}

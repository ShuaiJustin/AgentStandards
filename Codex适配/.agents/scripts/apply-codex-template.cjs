#!/usr/bin/env node
/** Slim apply Codex适配 only. Prefer kit scripts/apply-to-project.cjs --adapters codex */
const path = require("path");
const {
  parseArgs,
  applyToProject,
} = require(path.join(
  process.env.HARNESS_KIT_ROOT || path.resolve(__dirname, "..", "..", ".."),
  "scripts",
  "lib",
  "apply-slim-lib.cjs"
));

const opts = parseArgs(process.argv.slice(2));
if (!opts.target) {
  console.error("Usage: node apply-codex-template.cjs --target <projectRoot> [--with-docs] [--dry-run]");
  process.exit(1);
}
const kit = process.env.HARNESS_KIT_ROOT || path.resolve(__dirname, "..", "..", "..");

try {
  applyToProject({
    target: opts.target,
    adapters: ["codex"],
    dryRun: opts.dryRun,
    withDocs: opts.withDocs,
    noClean: opts.noClean,
    keepAgentsMd: opts.keepAgentsMd,
    noExclude: opts.noExclude,
    noValidate: opts.noValidate,
    source: opts.source || path.resolve(__dirname, "..", ".."),
    kitRoot: kit,
  });
} catch (e) {
  console.error(e.message || e);
  process.exit(e.code === "VALIDATE" ? 2 : 1);
}

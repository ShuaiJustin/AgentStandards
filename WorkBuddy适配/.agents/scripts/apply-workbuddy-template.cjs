#!/usr/bin/env node
/**
 * Slim apply WorkBuddy适配 only.
 * Prefer unified: node AgentStandards/scripts/apply-to-project.cjs --adapters workbuddy --target ...
 */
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
  console.error(`Usage: node apply-workbuddy-template.cjs --target <projectRoot> [options]
  --with-docs --dry-run --no-clean --keep-agents-md --no-exclude --no-validate
`);
  process.exit(1);
}
const kit = process.env.HARNESS_KIT_ROOT || path.resolve(__dirname, "..", "..", "..");

try {
  const explicitAdapters = process.argv.includes("--adapters");
  if (!explicitAdapters) {
    console.warn("[apply-workbuddy-template] WARNING: defaulting to single adapter (workbuddy). For new projects pass --adapters all or run scripts/apply-to-project.cjs.");
  }
  applyToProject({
    target: opts.target,
    adapters: explicitAdapters ? opts.adapters : ["workbuddy"],
    dryRun: opts.dryRun,
    withDocs: opts.withDocs,
    noClean: opts.noClean,
    keepAgentsMd: opts.keepAgentsMd,
    noExclude: opts.noExclude,
    noValidate: opts.noValidate,
    source: opts.source || (!explicitAdapters ? path.resolve(__dirname, "..", "..") : undefined),
    kitRoot: kit,
  });
  process.exit(0);
} catch (e) {
  console.error("[apply-workbuddy] FAILED:", e.message || e);
  process.exit(e.code === "VALIDATE" ? 2 : 1);
}

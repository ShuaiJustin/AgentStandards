#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const kit=path.dirname(source);
const map={'Codex适配':'codex','Claude-Code适配':'claude','Grok适配':'grok','WorkBuddy适配':'workbuddy'};
const adapter=map[path.basename(source)];
if(process.argv.includes('--write-metadata')) throw new Error('Portable export does not rewrite source metadata');
if (!adapter) {
  const {validateInstallation}=require('./check-installed-layout.cjs');
  const target=process.argv[2] || source;
  const result=validateInstallation(target,['grok']);
  console.log(JSON.stringify({adapter:'grok',profile:'portable-installed',failures:result.errors}));
  process.exit(result.ok?0:2);
}
const {auditSkillTriggers}=require(path.join(kit,'scripts/lib/audit-skill-triggers.cjs'));
const audit=auditSkillTriggers(source);
const mcp=JSON.parse(fs.readFileSync(path.join(source,'.agents/mcp/catalog.json'),'utf8'));
const optional=JSON.parse(fs.readFileSync(path.join(source,'.agents/skills-optional/manifest.json'),'utf8'));
const failures=[...audit.errors];
if(!audit.ok || audit.skills.length!==29) failures.push('core skill metadata or trigger audit failed');
if(mcp.default_enabled!==false || mcp.servers.length!==0) failures.push('MCP export must be empty and disabled');
if(optional.default_enabled!==false || Object.keys(optional.packs).length!==0) failures.push('Optional packs must be absent and disabled');
console.log(JSON.stringify({adapter,profile:'portable-core',skills:audit.skills.length,failures}));
process.exitCode=failures.length?1:0;

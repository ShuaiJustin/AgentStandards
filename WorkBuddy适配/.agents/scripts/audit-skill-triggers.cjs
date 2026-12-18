#!/usr/bin/env node
// Audit canonical skills only. Near overlap is advisory; nothing is deleted or auto-rewritten.
const fs = require('node:fs');
const path = require('node:path');
function readSkill(file) {
  const body=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  const front=body.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!front) throw new Error('missing skill frontmatter');
  const lines=front[1].split(/\r?\n/);
  function field(key) {
    const i=lines.findIndex(line=>line.startsWith(key+':'));
    if (i<0) return '';
    let value=lines[i].slice(key.length+1).trim();
    if (/^[>|][-+]?$/.test(value)) {
      const rest=[];for(let j=i+1;j<lines.length&&/^\s/.test(lines[j]);j++)rest.push(lines[j].trim());
      value=rest.join(' ');
    }
    if (value.startsWith('"')) { try { return JSON.parse(value); } catch {} }
    return value.replace(/^'|'$/g,'').replace(/''/g,"'");
  }
  return {name:field('name'),description:field('description')};
}
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
function tokens(text) {
  const set=new Set(text.toLowerCase().match(/[a-z][a-z0-9-]+/g)||[]);
  for(const run of text.match(/[\p{Script=Han}]+/gu)||[]) for(let i=0;i<run.length-1;i++)set.add(run.slice(i,i+2));
  return set;
}
function auditSkillTriggers(root) {
  const dir=path.join(path.resolve(root),'.agents/skills');
  const skills=[],errors=[],duplicates=[],overlaps=[];
  if (!fs.existsSync(dir)) return {ok:false,skills,errors:['missing .agents/skills'],duplicates,overlaps};
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
    if(!entry.isDirectory()||entry.name==='_template')continue;
    try {
      const skill=readSkill(path.join(dir,entry.name,'SKILL.md'));
      if(typeof skill.name!=='string'||typeof skill.description!=='string'||!skill.name.trim()||!skill.description.trim())throw new Error('name and description strings required');
      skills.push({...skill,directory:entry.name});
    } catch(e) {errors.push(`${entry.name}: ${e.message}`);}
  }
  for(let i=0;i<skills.length;i++)for(let j=i+1;j<skills.length;j++) {
    const a=skills[i],b=skills[j];
    if(a.name===b.name)errors.push(`duplicate name: ${a.name} (${a.directory}, ${b.directory})`);
    if(normalize(a.description)===normalize(b.description))duplicates.push({skills:[a.directory,b.directory],reason:'identical trigger descriptions'});
    else {
      const x=tokens(a.description),y=tokens(b.description);
      const shared=[...x].filter(token=>y.has(token)).length;
      const score=shared/(x.size+y.size-shared||1);
      const quoted = text => [...text.matchAll(/[“「"]([^”」"]+)[”」"]/g)].map(m=>m[1]);
      const sharedTriggers = quoted(a.description).filter(trigger=>quoted(b.description).includes(trigger));
      if(score>=0.65||sharedTriggers.length)overlaps.push({skills:[a.name,b.name],similarity:Number(score.toFixed(3)),sharedTriggers,action:'review ownership; do not delete automatically'});
    }
  }
  return {ok:!errors.length&&!duplicates.length,skills,errors,duplicates,overlaps:overlaps.sort((a,b)=>b.similarity-a.similarity)};
}
if(require.main===module) {
  try {const report=auditSkillTriggers(process.argv[2]||process.cwd());console.log(JSON.stringify(report,null,2));process.exitCode=report.ok?0:2;}
  catch(e){console.error(e.message);process.exitCode=2;}
}
module.exports={auditSkillTriggers,readSkill};

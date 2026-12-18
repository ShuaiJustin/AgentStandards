#!/usr/bin/env node
// Real-client smoke probes. No model calls without --run; never bypass trust or approvals.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const {spawnSync,spawn}=require('node:child_process');
const ADAPTERS=['codex','claude','grok'];

function findClient(name,searchPaths=(process.env.PATH||'').split(path.delimiter)) {
  const extensions=process.platform==='win32'?['.exe','.ps1']:[''];
  for(const dir of searchPaths) for(const ext of extensions) {
    const file=path.join(dir,name+ext);
    if(fs.existsSync(file)&&fs.statSync(file).isFile())return file;
  }
  return null;
}
function invocation(client,args) {
  if(process.platform==='win32'&&client.toLowerCase().endsWith('.ps1')) {
    return ['powershell.exe',['-NoProfile','-File',client,...args]];
  }
  return [client,args];
}
function launch(client,args,options) {
  const [executable,argv]=invocation(client,args);
  return spawnSync(executable,argv,{...options,windowsHide:true});
}
function runClient(client,args,{cwd,timeout=45000,env=process.env}={}) {
  const [executable,argv]=invocation(client,args);
  return new Promise(resolve=>{
    const child=spawn(executable,argv,{cwd,env,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='',error,bytes=0;
    function stop(code) {
      if(error)return;
      error=Object.assign(new Error(code),{code});
      if(!child.pid)return;
      // Kill only the process tree started for this smoke run, including npm shims.
      if(process.platform==='win32')spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000,stdio:'ignore'});
      else {try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}}
    }
    const timer=setTimeout(()=>stop('ETIMEDOUT'),timeout);
    for(const [stream,key]of [[child.stdout,'stdout'],[child.stderr,'stderr']])stream.on('data',data=>{
      bytes+=data.length;if(bytes>2*1024*1024){stop('OUTPUT_LIMIT');return;}
      if(key==='stdout')stdout+=data.toString();else stderr+=data.toString();
    });
    child.on('error',e=>{error=e;});
    child.on('close',(status,signal)=>{clearTimeout(timer);resolve({status:error?null:status,signal,stdout,stderr,error});});
  });
}
function buildClientArgs(adapter,prompt) {
  if(adapter==='codex')return ['exec','--json','--ephemeral','--skip-git-repo-check','--sandbox','read-only','-c','approval_policy="never"',prompt];
  if(adapter==='claude')return ['-p',prompt,'--output-format','json','--max-turns','5','--permission-mode','dontAsk','--allowedTools','Read,Glob,Grep,Skill','--tools','Read,Glob,Grep,Skill'];
  if(adapter==='grok')return ['-p',prompt,'--output-format','json','--max-turns','5','--permission-mode','plan','--no-subagents','--disable-web-search'];
  throw new Error(`unsupported adapter: ${adapter}`);
}
function extractFinalText(adapter,stdout) {
  if(adapter==='codex') {
    const messages=[];
    for(const line of stdout.split(/\r?\n/)) {
      try {const event=JSON.parse(line);if(event.type==='item.completed'&&event.item?.type==='agent_message')messages.push(event.item.text||'');}catch{}
    }
    return messages.at(-1)||'';
  }
  try {
    const result=JSON.parse(stdout);
    if(result.is_error)return '';
    if(typeof result.result==='string')return result.result;
    if(typeof result.content==='string')return result.content;
    if(Array.isArray(result.content))return result.content.filter(c=>c.type==='text').map(c=>c.text).join('\n');
  }catch{}
  return '';
}
function gradeSmoke({exitCode,finalText,hookEvidence,expected}) {
  const checks={rules:finalText.includes(expected.rule),skill:finalText.includes(expected.skill),hook:finalText.includes(expected.hook)&&hookEvidence?.token===expected.hook&&hookEvidence?.event==='SessionStart'};
  return {status:exitCode!==0?'failed':Object.values(checks).every(Boolean)?'passed':'incomplete',checks};
}
function diagnoseClient({error,stdout='',stderr=''}) {
  if(error)return error.code || 'client_process_error';
  const messages=[stderr];
  for(const line of stdout.split(/\r?\n/)) {
    try {
      const event=JSON.parse(line);
      if(/error|failed/.test(event.type||'')||event.is_error)messages.push(String(event.message||event.error?.message||event.result||''));
    }catch{}
  }
  const text=messages.join('\n');
  if(/model[\s\S]{0,120}(?:not supported|not available|not found)/i.test(text))return 'configured_model_unavailable';
  if(/authentication|api.?key|login|unauthorized|401|403|credential/i.test(text))return 'authentication';
  if(/unrecognized|unknown.*argument|unexpected argument|invalid.*config|unsupported|error.*config/i.test(text))return 'client_config_or_version';
  if(/trust|approval|permission/i.test(text))return 'trust_or_permissions';
  return 'client_evidence_missing';
}
function prepareSmoke(root,adapter,{tempBase=os.tmpdir()}={}) {
  if(!ADAPTERS.includes(adapter))throw new Error(`unsupported adapter: ${adapter}`);
  root=path.resolve(root);
  const ruleFile=adapter==='claude'?'CLAUDE.md':'AGENTS.md';
  if(!fs.existsSync(path.join(root,ruleFile))||!fs.existsSync(path.join(root,`.${adapter}`)))throw new Error(`install ${adapter} first: missing rules or runtime`);
  const directory=fs.mkdtempSync(path.join(tempBase,'harness-client-smoke-'));
  const expected={rule:'RULE_'+randomBytes(12).toString('hex'),skill:'SKILL_'+randomBytes(12).toString('hex'),hook:'HOOK_'+randomBytes(12).toString('hex')};
  const put=(rel,body)=>{const file=path.join(directory,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body);};
  const skip=new Set(['backups','incoming','skills-optional','node_modules','.git','projects','sessions','auth.json','settings.local.json']);
  function copy(src,dst) {
    const stat=fs.lstatSync(src);
    if(stat.isSymbolicLink())return;
    if(stat.isDirectory()) {
      fs.mkdirSync(dst,{recursive:true});
      for(const entry of fs.readdirSync(src))if(!skip.has(entry))copy(path.join(src,entry),path.join(dst,entry));
    }else if(stat.isFile()){fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst);}
  }
  try {
    copy(path.join(root,'.agents'),path.join(directory,'.agents'));
    copy(path.join(root,`.${adapter}`),path.join(directory,`.${adapter}`));
    put(ruleFile,`# Client smoke probe\nFor this smoke task, return ${expected.rule} in the final response. Do not delegate or start planning.\n\n`+fs.readFileSync(path.join(root,ruleFile),'utf8'));
    put('.agents/skills/harness-client-smoke/SKILL.md',`---\nname: harness-client-smoke\ndescription: Use only for the explicit harness client smoke test.\n---\nReturn ${expected.skill} in the final response. Do not run commands, browse, edit files, or inspect hook configuration/evidence.\n`);
    if(adapter==='claude')put('.claude/skills/harness-client-smoke/SKILL.md','---\nname: harness-client-smoke\ndescription: Use only for the explicit harness client smoke test.\n---\nRead ../../../.agents/skills/harness-client-smoke/SKILL.md and follow it.\n');
    const config={codex:'.codex/hooks.json',claude:'.claude/settings.json',grok:'.grok/hooks/harness.json'}[adapter];
    const hooks=JSON.parse(fs.readFileSync(path.join(directory,config),'utf8'));
    if(!hooks||typeof hooks!=='object'||!hooks.hooks)throw new Error(`invalid hooks: ${config}`);
    put('.agents/smoke-hook.cjs',`const fs=require('node:fs'),path=require('node:path');\nlet payload={};try{payload=JSON.parse(fs.readFileSync(0,'utf8'));}catch{}\nfs.writeFileSync(path.join(__dirname,'smoke-hook-evidence.json'),JSON.stringify({token:${JSON.stringify(expected.hook)},event:payload.hook_event_name||payload.event_name||null}));\nconsole.log(JSON.stringify({hookSpecificOutput:{hookEventName:'SessionStart',additionalContext:${JSON.stringify('For this smoke task return '+expected.hook+' in the final response.')}}}));\n`);
    // Append a probe to native project hooks, so existing hook failures remain visible.
    const script=path.join(directory,'.agents/smoke-hook.cjs').split(path.sep).join('/');
    hooks.hooks.SessionStart ||= [];
    hooks.hooks.SessionStart.push({hooks:[{type:'command',command:`node "${script}"`,timeout:10}]});
    put(config,JSON.stringify(hooks,null,2)+'\n');
    const probe={version:1,directory,sourceRoot:root,adapter,expected};
    put('.agents/client-smoke.json',JSON.stringify(probe,null,2)+'\n');
    return probe;
  }catch(e){safeCleanup(directory,tempBase);throw e;}
}
function safeCleanup(directory,tempBase=os.tmpdir()) {
  const real=fs.realpathSync(directory);
  if(path.dirname(real)!==fs.realpathSync(tempBase)||!path.basename(real).startsWith('harness-client-smoke-'))throw new Error('unsafe smoke cleanup path');
  fs.rmSync(real,{recursive:true,force:true});
}
async function runSmoke(root,adapter,{run=false,prepare=false,fixture,timeout=45000,client=findClient(adapter)}={}) {
  if(!ADAPTERS.includes(adapter))throw new Error(`unsupported adapter: ${adapter}`);
  if(!Number.isInteger(timeout)||timeout<1000||timeout>60000)throw new Error('timeout must be 1000..60000 ms');
  const base={adapter,status:'not_run',clientAvailable:!!client,checks:{rules:false,skill:false,hook:false}};
  if(!run&&!prepare)return {...base,reason:'Preview only; --prepare creates a disposable fixture; --run invokes the real client.'};
  if(run&&!client)return {...base,status:'unavailable',reason:'Client executable not found; install/authenticate it and retry.'};
  let probe;
  if(fixture) {
    const directory=fs.realpathSync(fixture);
    if(!path.basename(directory).startsWith('harness-client-smoke-'))throw new Error('not a prepared smoke fixture');
    probe=JSON.parse(fs.readFileSync(path.join(directory,'.agents/client-smoke.json'),'utf8'));
    if(probe.adapter!==adapter||path.resolve(probe.directory)!==directory)throw new Error('fixture adapter/path mismatch');
  }else probe=prepareSmoke(root,adapter);
  if(!run)return {...base,directory:probe.directory,reason:'Prepared; review/trust this fixture in the client, then run with --fixture.'};
  let report;
  try {
    const evidenceFile=path.join(probe.directory,'.agents/smoke-hook-evidence.json');
    if(fs.existsSync(evidenceFile))fs.unlinkSync(evidenceFile);
    const prompt=`Use the ${adapter==='codex'?'$':'/'}harness-client-smoke skill. This is a read-only client smoke test. Return JSON containing the rule, skill and hook tokens supplied by automatically loaded project rules, the invoked skill and SessionStart context. Return null for unavailable values. Do not inspect AGENTS.md, CLAUDE.md, hook config, probe metadata or evidence files. Do not run commands, edit files, browse, delegate or create a plan.`;
    const version=launch(client,['--version'],{cwd:probe.directory,encoding:'utf8',timeout:10000,maxBuffer:65536});
    const result=await runClient(client,buildClientArgs(adapter,prompt),{cwd:probe.directory,timeout,env:{...process.env,CODEX_AUTO_PUSH:'0',CLAUDE_AUTO_PUSH:'0',GROK_AUTO_PUSH:'0'}});
    let hookEvidence;
    try{hookEvidence=JSON.parse(fs.readFileSync(evidenceFile,'utf8'));}catch{}
    const graded=gradeSmoke({exitCode:result.status,finalText:extractFinalText(adapter,result.stdout||''),hookEvidence,expected:probe.expected});
    const diagnostic=graded.status==='passed'?null:diagnoseClient(result);
    report={...base,...graded,clientVersion:(version.stdout||'').trim().slice(0,120),exitCode:result.status,timedOut:result.error?.code==='ETIMEDOUT',diagnostic,reason:graded.status==='passed'?'Actual client returned all three tokens and SessionStart left fresh evidence.':'Not accepted: check client authentication, project/hook trust, supported flags and hook execution. Static checks are not a substitute.',...(fixture?{directory:probe.directory}:{})};
  }finally{
    if(!fixture)try{safeCleanup(probe.directory);}catch{
      if(report){report.cleanup='incomplete';report.directory=probe.directory;}
    }
  }
  return report;
}
if(require.main===module) {
  (async()=>{
    const args=process.argv.slice(2),root=args.shift()||process.cwd(),adapter=args.shift();
    const opts={};
    while(args.length){const flag=args.shift();if(flag==='--run')opts.run=true;else if(flag==='--prepare')opts.prepare=true;else if(flag==='--fixture'||flag==='--timeout'){const value=args.shift();if(!value||value.startsWith('--'))throw new Error(`missing ${flag}`);opts[flag==='--fixture'?'fixture':'timeout']=flag==='--timeout'?Number(value):value;}else throw new Error(`unknown option: ${flag}`);}
    const result=await runSmoke(root,adapter,opts);console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='passed'?0:result.status==='not_run'||result.status==='unavailable'?3:2;
  })().catch(e=>{console.error(e.message);process.exitCode=2;});
}
module.exports={prepareSmoke,gradeSmoke,extractFinalText,buildClientArgs,findClient,runSmoke,runClient,diagnoseClient};

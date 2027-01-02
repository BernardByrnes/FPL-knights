import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile,mkdtemp,access,cp,symlink,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join,dirname,basename} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const root=process.cwd();
const evidence=process.env.FK_QA_DIR ? resolve(process.env.FK_QA_DIR) : await mkdtemp(join(tmpdir(),'fk-qa-'));
await mkdir(evidence,{recursive:true});
const live=process.argv.includes('--live');
const stamp=new Date().toISOString(), uid=randomUUID().replaceAll('-','');
const season=JSON.parse(await readFile('public/data/season.json','utf8'));const baseGw=season.nextGameweek;
assert.ok(Number.isInteger(baseGw)&&baseGw>=1&&baseGw<=38,'Active GW required for stock QA');
season.updatedAt=new Date(Date.now()-3600000).toISOString();season.deadline=new Date(Date.now()+21600000).toISOString();
const weeks=Array.from({length:Math.min(5,39-baseGw)},(_,i)=>baseGw+i);
const csvLine=row=>row.map(x=>'"'+String(x??'').replaceAll('"','""')+'"').join(',');
const csv=[csvLine(['ID','Name','Team','Pos','BV','SV',...weeks.flatMap(g=>[g+'_Pts',g+'_xMins'])]),...season.players.map(p=>csvLine([p.id,p.name,p.team,p.position,p.price,p.price,...weeks.flatMap((g,j)=>[(2+((7*p.id+3*j)%70)/10).toFixed(2),60+(p.id+j)%31])]))].join('\n');
const meta=[{sha:(uid+'00000000'),commit:{committer:{date:season.updatedAt}}}];
const bytes=JSON.stringify({season,csv,meta});await writeFile(join(evidence,'inputs.json'),bytes);
await writeFile(join(evidence,'run.json'),JSON.stringify({stamp,live,inputsSha256:createHash('sha256').update(bytes).digest('hex'),players:season.players.length,baseGw}));
const sock=createServer();await new Promise((r,j)=>{sock.once('error',j);sock.listen(0,'127.0.0.1',r)});const port=sock.address().port;await new Promise(r=>sock.close(r));
const url='http://127.0.0.1:'+port;
const env={...process.env,FK_QA_DIR:evidence,FK_QA_URL:url,NEXT_TELEMETRY_DISABLED:'1'};
// QA must never query a configured private provider or operator's real archive.
for(const key of ['FK_HISTORY_DIR','FK_TEAM_PROVIDER_ENABLED','FK_TEAM_PROVIDER_ORIGIN','FK_ACCURACY_SUMMARY_URL','FK_QA_HISTORY_ROOT'])delete env[key];
if(!env.FK_QA_CHANNEL && process.platform==='win32'){for(const dir of [process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean))try{await access(join(dir,'Google/Chrome/Application/chrome.exe'));env.FK_QA_CHANNEL='chrome';break}catch{}}
const scratch=await mkdtemp(join(tmpdir(),'fk-owned-next-'));
env.FK_QA_SERVER_ROOT=scratch;
await Promise.all(['.next','public','package.json','next.config.ts','tsconfig.json'].map(name=>cp(resolve(root,name),join(scratch,name),{recursive:true,filter:s=>!s.startsWith(resolve(root,'.next/cache'))})));
await symlink(resolve(root,'node_modules'),join(scratch,'node_modules'),process.platform==='win32'?'junction':'dir');
if(!live)await writeFile(join(scratch,'public/data/season.json'),JSON.stringify(season));
let history=null;
if(!live){
 const {prepareAccuracyHistory}=await import('./accuracy-browser.mjs');
 try{history=await prepareAccuracyHistory({storageParent:process.env.FK_QA_PRIVATE_PARENT});await rename(join(history.archive,'summary.json'),join(history.archive,'qa-withheld-summary'));env.FK_HISTORY_DIR=history.archive;env.FK_QA_HISTORY_ROOT=history.archive;}
 catch(e){if(history)await history.cleanup();await rm(scratch,{recursive:true});throw e}
}
const server=spawn(process.execPath,[...(live?[]:['--import',resolve('scripts/qa-outbound.mjs')]),resolve(root,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{cwd:scratch,env,windowsHide:true});let output='';
server.stdout.on('data',b=>output+=b);server.stderr.on('data',b=>output+=b);
const closed=new Promise(r=>server.once('exit',code=>r(code)));
const run=async(f,overrides={},args=[])=>{const p=spawn(process.execPath,[f,...args],{cwd:root,env:{...env,...overrides},stdio:'inherit',windowsHide:true});const code=await new Promise((r,j)=>{p.once('error',j);p.once('exit',r)});assert.equal(code,0,f)};
try{
 let ready=false;for(let n=0;n<120;n++){if(server.exitCode!==null)throw Error('Server exited: '+output.slice(-1000));try{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(r.status===200){await r.arrayBuffer();ready=true;break}}catch{}await delay(300)}
 assert.ok(ready,'Owned server did not become ready');await run('scripts/browser-check.mjs');await run('scripts/decision-browser.mjs'); if(!live) {const {checkAdviceClock}=await import('./advice-browser.mjs');await checkAdviceClock({url,evidence});const {checkAccuracyJourney}=await import('./accuracy-journey.mjs');await checkAccuracyJourney({url,evidence,history,channel:env.FK_QA_CHANNEL});
  if(!process.argv.includes('--core')){
   await run('scripts/data-journeys.mjs');
   await run('tests/local-store.browser.mjs',{FK_CHROME_PATH:env.FK_QA_BROWSER||''});
   await run('tests/local-team-ui.browser.mjs',{FK_CHROME_PATH:env.FK_QA_BROWSER||''});
   const {checkPlayerJourneys}=await import('./player-journeys.mjs');await checkPlayerJourneys({url,evidence,serverRoot:scratch,channel:env.FK_QA_CHANNEL});
   await run('scripts/qa-journeys-extra.mjs');
   await run('scripts/team-journeys.mjs',{FK_QA_DIR:join(evidence,'team-editor'),FK_HISTORY_DIR:'',FK_QA_HISTORY_ROOT:''});
   await run('scripts/planner-journeys.mjs',{FK_PLANNER_TRACKING:'1',FK_QA_DIR:join(evidence,'planner'),FK_HISTORY_DIR:'',FK_QA_HISTORY_ROOT:''});
  }
 }
 if(!live){const calls=(await readFile(join(evidence,'calls.ndjson'),'utf8')).trim().split('\n').map(line=>JSON.parse(line).label);for(const label of ['season','metadata','forecast'])assert.ok(calls.includes(label),'missing intercept '+label);}
 await cp(resolve(root,'artifacts'),join(evidence,'screenshots'),{recursive:true});
 console.log('Real application journeys passed:',live?'live feeds':'controlled external feeds',evidence);
}finally{server.kill();await Promise.race([closed,delay(5000)]);await writeFile(join(evidence,'server.log'),output);if(server.exitCode===null&&!server.signalCode)throw Error('Owned server did not exit');if(dirname(scratch)!==resolve(tmpdir())||!basename(scratch).startsWith('fk-owned-next-'))throw Error('Refusing unexpected cleanup path');await rm(scratch,{recursive:true,force:false});if(history)await history.cleanup();}

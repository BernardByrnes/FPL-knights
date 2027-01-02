// A02: independently absent/invalid public sources, exercised at the real Next entry point.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtemp,mkdir,readFile,writeFile,cp,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {chromium} from 'playwright';
const root=process.cwd(),outer=process.env.FK_QA_DIR;
if(!outer)throw Error('Supply a test-owned directory containing synthetic inputs.json, or run npm run test:journeys.');
const dir=join(resolve(outer),'data-fallback');await mkdir(dir);
const fixture=JSON.parse(await readFile(join(outer,'inputs.json'),'utf8'));
const scratch=await mkdtemp(join(tmpdir(),'fk-data-check-'));
const witness=[], errors=[];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sock=createServer();await new Promise((ok,no)=>{sock.on('error',no);sock.listen(0,'127.0.0.1',ok)});const port=sock.address().port;await new Promise(r=>sock.close(r));
const url='http://127.0.0.1:'+port;
let server,browser,closed,log='';
const base=fixture.season, v1=structuredClone(base);delete v1.schemaVersion;delete v1.fixtureCoverage;delete v1.results;delete v1.roundDeadlines;
for(const r of v1.players){for(const w of r.weeks)for(const k of ['goals','assists','starts','cleanSheets','defensive','matchCount','venue','shots','positionAtMatch'])delete w[k]}
for(const f of v1.fixtures)delete f.matchId;v1.teamChances=v1.teamChances.filter(r=>r.gw===base.nextGameweek).map(row=>{const r={...row};delete r.matchId;return r});
const target=v1.players[0].id; v1.players[0].name='Legacy QA player';v1.players[0].fullName='Legacy QA player';v1.players[0].points=271;
const invalid={...base,updatedAt:new Date(Date.parse(base.updatedAt)+60000).toISOString(),players:[...base.players,base.players[0]]};
const two=structuredClone(base);two.players[0].name='Validated QA player';two.players[0].fullName='Validated QA player';two.players[0].points=272;
const f=two.teamChances.find(row=>row.gw>base.nextGameweek);assert.ok(f);const opposite=two.teamChances.find(r=>r.matchId===f.matchId&&r.atHome!==f.atHome);assert.ok(opposite);f.toScore=.125;opposite.cleanSheet=.875;
const persist=async(local,remote,status)=>{const bytes=JSON.stringify(local);await writeFile(join(scratch,'public/data/season.json'),bytes);await writeFile(join(dir,'inputs.json'),JSON.stringify({...fixture,remoteSeason:remote,seasonStatus:status}));return hash(bytes)};
try{
 await Promise.all(['.next','public','package.json','next.config.ts','tsconfig.json'].map(k=>cp(join(root,k),join(scratch,k),{recursive:true,filter:p=>!p.startsWith(join(root,'.next','cache'))})));
 await symlink(join(root,'node_modules'),join(scratch,'node_modules'),process.platform==='win32'?'junction':'dir');
 const firstHash=await persist(v1,invalid,200),env={...process.env,FK_QA_DIR:dir,FK_HISTORY_DIR:'',FK_TEAM_PROVIDER_ENABLED:'',FK_ACCURACY_SUMMARY_URL:''};
 server=spawn(process.execPath,['--import',join(root,'scripts/qa-outbound.mjs'),join(root,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{cwd:scratch,env,windowsHide:true});closed=new Promise(r=>server.once('exit',r));server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
 let ready=false;for(let n=0;n<90;n++){if(server.exitCode!==null)throw Error('Owned Next app exited');try{let r=await fetch(url,{signal:AbortSignal.timeout(2000)});await r.arrayBuffer();if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,200))}
 assert.ok(ready);browser=await chromium.launch({headless:true,executablePath:process.env.FK_QA_BROWSER||undefined,channel:process.env.FK_QA_CHANNEL||undefined});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!['GET','HEAD','OPTIONS'].includes(r.method()))errors.push(r.method())});
 const observed=async(name,points)=>{await page.goto(url,{waitUntil:'networkidle'});await page.getByRole('button',{name:'Player explorer',exact:true}).click();await page.getByLabel('Search players',{exact:true}).fill(name);const row=page.locator('.player-table-row');await row.getByText(name,{exact:true}).waitFor();assert.equal(await row.count(),1);assert.equal(await row.locator('[data-label="Points"]').textContent(),String(points));};
 await observed('Legacy QA player',271);witness.push({case:'newer-invalid-remote-v1-bundle',player:target,points:271,localSha:firstHash});
 const sha2=await persist(two,invalid,502);await observed('Validated QA player',272);
 await page.getByRole('button',{name:'Overview',exact:true}).click();
 for(const [table,field] of [['Clean sheet','cleanSheet'],['To score','toScore']]){
  const expected=two.teamChances.filter(r=>r.gw===two.nextGameweek).sort((a,b)=>b[field]-a[field]||a.team.localeCompare(b.team)).slice(0,6).map(r=>[r.team,r.opponent+' ('+(r.atHome?'H':'A')+')',Math.round(r[field]*100)+'%']);
  const current=page.getByRole('table',{name:table,exact:true}).locator('tbody tr');await current.first().waitFor();const actual=await current.evaluateAll(rows=>rows.map(r=>[r.querySelector('strong').textContent,r.querySelector('small').textContent,r.querySelector('.category-value').textContent]));
  assert.deepEqual(actual,expected);
 }
 witness.push({case:'remote-outage-valid-v2-bundle',localSha:sha2,player:target,points:272,home:'next-only; both tables and all twelve rows matched'});
 const emptySha=await persist({broken:true},invalid,502);await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'Waiting for the first data refresh'}).waitFor();assert.equal(await page.locator('.pitch-player').count(),0);witness.push({case:'both-invalid-no-invented-advice',localSha:emptySha});
 const calls=(await readFile(join(dir,'calls.ndjson'),'utf8')).trim().split('\n').map(l=>JSON.parse(l));assert.ok(calls.some(c=>c.label==='season'&&c.status===200));assert.ok(calls.some(c=>c.label==='season'&&c.status===502));assert.deepEqual(errors,[]);
 console.log('A02 actual Next: invalid newer source → valid v1, unavailable remote → v2, isolated future changes leave both next-GW home tables unchanged, and no valid source → honest empty state.');
}finally{
 if(browser)await browser.close();if(server){server.kill();let timer;try{await Promise.race([closed,new Promise((_,j)=>{timer=setTimeout(()=>j(Error('Owned server did not close')),5000)})])}finally{clearTimeout(timer)}}
 await writeFile(join(dir,'server.log'),log);assert.equal(dirname(scratch),resolve(tmpdir()));assert.ok(basename(scratch).startsWith('fk-data-check-'));await rm(scratch,{recursive:true});
 await writeFile(join(dir,'result.json'),JSON.stringify({witness,errors,cleaned:true},null,2));
}

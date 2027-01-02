import {it,expect} from 'vitest';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {coverage} from '../scripts/season-enrichment.mjs';
const root=process.cwd(), cli=resolve(root,'scripts/ingest.mjs'), pre=resolve(root,'tests/support/ingestion-feed.mjs');
it('A02 real CLI: upgrade once, preserve idempotent bytes, resist invalid core and interrupted rename; checked, partial double and missing shots',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'fk-checked-')),log=join(tmp,'calls.ndjson'),out=join(tmp,'public/data/season.json');
 const invoke=(fault='')=>spawnSync(process.execPath,['--import',pre,cli],{cwd:tmp,env:{...process.env,FPL_SOURCE_COMMIT:'1'.repeat(40),FK_FAULT:fault,FK_OBSERVE:log},encoding:'utf8'});
 const logs=async()=> (await readFile(log,'utf8')).trim().split('\n').map(l=>JSON.parse(l));
 try{
  await mkdir(join(tmp,'public/data'),{recursive:true});await writeFile(out,'{"schemaVersion":1,"old":true}');const first=invoke();expect(first.status,first.stderr).toBe(0);const b=await readFile(out);const data=JSON.parse(b);expect(data.schemaVersion).toBe(2);
  expect(data.players[0].weeks).toEqual([expect.objectContaining({points:4,matchCount:1,venue:'H',shots:1,goals:0})]);expect(data.players[1].weeks[0]).toMatchObject({venue:'A',shots:0});expect(data.players[0].points).toBe(9);expect(data.results).toHaveLength(10);expect(data.fixtureCoverage['3']).toBe('complete');
  expect(invoke().status).toBe(0);expect(await readFile(out)).toEqual(b);expect((await logs()).filter(r=>r.kind==='rename')).toHaveLength(1);
  for(const fault of ['duplicate','foreign','wrong-gw']){expect(invoke(fault).status).not.toBe(0);expect(await readFile(out)).toEqual(b)}
  const no=invoke('no-shots');expect(no.status,no.stderr).toBe(0);const d=JSON.parse(await readFile(out));expect(d.players[0].weeks[0].shots).toBeNull();expect(d.players[0].weeks[0].points).toBe(4);
  const before=await readFile(out);expect(invoke('rename').status).not.toBe(0);expect(await readFile(out)).toEqual(before);expect((await logs()).some(r=>r.kind==='fetch'&&r.value.endsWith('playermatchstats.csv'))).toBe(true);
  expect(invoke('double').status).toBe(0);const dbl=JSON.parse(await readFile(out));expect(dbl.players[0].weeks[0]).toMatchObject({points:4,matchCount:2,venue:null,shots:null});
  expect(invoke('future').status).toBe(0);const missingFuture=JSON.parse(await readFile(out));expect(missingFuture.fixtureCoverage['7']).toBe('unknown');
  // The source revision and all current-GW evidence are unchanged. Restoring only a later fixture/model must republish.
  const count=(await logs()).filter(x=>x.kind==='rename').length;expect(invoke().status).toBe(0);const restored=JSON.parse(await readFile(out));
  expect((await logs()).filter(x=>x.kind==='rename')).toHaveLength(count+1);expect(restored.players).toEqual(missingFuture.players);
  expect(restored.teamChances.filter(c=>c.gw===3)).toEqual(missingFuture.teamChances.filter(c=>c.gw===3));expect(restored.fixtures.filter(c=>c.gw===7).length).toBeGreaterThan(missingFuture.fixtures.filter(c=>c.gw===7).length);
  expect(restored.fixtureCoverage['7']).toBe('complete');
  expect(invoke('model').status).toBe(0);const model=JSON.parse(await readFile(out)),later=model.nextGameweek+4;expect(model.teamChances.filter(c=>c.gw===later)).toHaveLength(20);
  // A valid previous publication may lack an entire future model pair; all identities, schedule, current cells and inputs are the same.
  const previous={...model,teamChances:model.teamChances.filter(c=>c.gw!==later)};await writeFile(out,JSON.stringify(previous));const n=(await logs()).filter(x=>x.kind==='rename').length;
  expect(invoke('model').status).toBe(0);const filled=JSON.parse(await readFile(out));expect({...filled,updatedAt:model.updatedAt}).toEqual(model);
  expect((await logs()).filter(x=>x.kind==='rename')).toHaveLength(n+1);expect(filled.teamChances.filter(c=>c.gw===model.nextGameweek)).toEqual(previous.teamChances.filter(c=>c.gw===model.nextGameweek));
 } finally {await rm(tmp,{force:true,recursive:true})}
},30000);
it('A02 only an exact independently known reduced registry verifies a blank',()=>{const f=[{matchId:'a',home:'A',away:'B'}];expect(coverage(f,['A','B'])).toBe('unknown');expect(coverage(f,['A','B','C'],f)).toBe('complete');expect(coverage(f,['A','B','C'],[...f,{matchId:'b',home:'C',away:'A'}])).toBe('unknown')})

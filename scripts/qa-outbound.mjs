// Node preload for the isolated journey server only. Never import into application code.
import fs from 'node:fs';
const originalFetch = globalThis.fetch;
const dir = process.env.FK_QA_DIR;
if (!dir) throw Error('Test-owned fixture directory required');
import path from 'node:path';
globalThis.fetch = async (input, init) => {
 const {season,csv,meta,remoteSeason,seasonStatus}=JSON.parse(fs.readFileSync(path.join(dir,'inputs.json'),'utf8'));
 const expectedPath='src/static/projection/2026-27/gw'+season.nextGameweek+'.csv';
 const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
 let label, value, type='application/json', status=200;
 if (url.href==='https://raw.githubusercontent.com/BernardByrnes/FPL-knights/main/public/data/season.json') { label='season'; value=JSON.stringify(remoteSeason??season);status=seasonStatus??200; }
 else if (url.origin==='https://api.github.com' && url.pathname==='/repos/sertalpbilal/fpl_optimized/commits' && url.searchParams.get('path')===expectedPath) { label='metadata'; value=JSON.stringify(meta); }
 else if (url.href==='https://raw.githubusercontent.com/sertalpbilal/fpl_optimized/'+meta[0].sha+'/'+expectedPath) { label='forecast'; value=csv;type='text/csv'; }
 else if (url.hostname==='127.0.0.1'||url.hostname==='localhost') return originalFetch(input,init);
 else throw Error('Unexpected outbound origin in controlled test');
 fs.appendFileSync(path.join(dir,'calls.ndjson'),JSON.stringify({label,gw:season.nextGameweek,status})+'\n');
 return new Response(value,{status,headers:{'content-type':type}});
};

// Additional real-browser controls, run against the production build only.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
export async function verifyDecisionUI(url,{channel,evidence}={}){
 const browser = await chromium.launch({channel,executablePath:process.env.FK_QA_BROWSER||undefined,headless:true});
 const writes=[], errors=[], inventory=[];
 try {
  for(const [width,height] of [[320,844],[390,844],[768,1024],[1024,768],[1440,1000]]){
   const context=await browser.newContext({viewport:{width,height}});
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method())) writes.push({method:req.method(),path:new URL(req.url()).pathname});});
   const res=await page.goto(url,{waitUntil:'networkidle'});assert.equal(res.status(),200);assert.match(res.headers()['cache-control'],/no-store/);
   await page.getByRole('heading',{name:'Season overview'}).waitFor();
   assert.equal(await page.locator('.category-ranking').count(),4);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'document overflow '+width);
   inventory.push({width,height,storage:await page.evaluate(async()=>({local:localStorage.length,session:sessionStorage.length,dbNames:(await indexedDB.databases()).map(d=>d.name)}))});
   await context.close();
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  await writeFile(evidence+'/decision-browser.json',JSON.stringify({inventory,writes,errors},null,2));
  console.log('A01: five viewport, no-store, four rankings, no private network writes and no page-error checks passed.');
 } finally { await browser.close(); }
}
if(process.argv[1]?.endsWith('decision-browser.mjs')){if (!process.env.FK_QA_URL || !process.env.FK_QA_DIR) throw Error('Run npm run test:journeys'); await verifyDecisionUI(process.env.FK_QA_URL,{channel:process.env.FK_QA_CHANNEL||undefined,evidence:process.env.FK_QA_DIR});}

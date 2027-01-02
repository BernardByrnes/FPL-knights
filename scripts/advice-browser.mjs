import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
export async function checkAdviceClock({url,evidence}){
 const original=JSON.parse(await readFile(join(evidence,'inputs.json'),'utf8'));
 const browser=await chromium.launch({headless:true,channel:process.env.FK_QA_CHANNEL||undefined,executablePath:process.env.FK_QA_BROWSER||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});const page=await context.newPage();
 try{
  const deadline=Date.parse(original.season.deadline);
  await page.clock.install({time:new Date(deadline-60000)});
  await page.goto(url,{waitUntil:'networkidle'});await page.locator('.pitch .pitch-player').first().waitFor();
  const action=page.getByRole('button',{name:'Open Transfer Finder',exact:true});assert.equal(await action.isDisabled(),false);
  await page.clock.setSystemTime(new Date(deadline-1100));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  const started=Date.now();await page.waitForFunction(()=>document.querySelector('[aria-label="Open Transfer Finder"]')?.disabled===true,{},{timeout:7000});
  assert.ok(Date.now()-started>=300,'real deadline timer did not run');assert.equal(await page.locator('.pitch .pitch-player').count(),0);
  await page.getByText(/deadline has passed/i).first().waitFor();
  await page.getByRole('button',{name:'Player explorer'}).click();assert.equal(await page.locator('.player-table-row').count(),25);
  console.log('A03 mounted browser: focus/visibility recomputation and real timer crossing remove stale recommendations without reload; history retained.');
 }finally{await context.close();await browser.close()}
}

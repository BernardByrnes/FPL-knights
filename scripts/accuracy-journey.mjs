/** Actual app navigation from an empty private aggregate to two synthetic pre-deadline captures. */
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {rename,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {assertAccuracyTransport,checkAccuracyPanel} from "./accuracy-browser.mjs";
export async function checkAccuracyJourney({url,evidence,history,channel}){
 const browser=await chromium.launch({headless:true,executablePath:process.env.FK_QA_BROWSER||undefined,channel});
 const rows=[],errors=[],writes=[];let restored=false;
 try{
  for(const width of [320,390,768,1024,1440]){
   const context=await browser.newContext({viewport:{width,height:width<700?844:1000}});
   try{
    const page=await context.newPage();
    page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(!["GET","HEAD","OPTIONS"].includes(r.method()))writes.push(r.method())});
    await page.goto(url,{waitUntil:"networkidle"});
    if(!restored){
     await checkAccuracyPanel(page,{summary:null});await assertAccuracyTransport(page,url);
     rows.push("empty private history reads as waiting");
     await rename(join(history.archive,"qa-withheld-summary"),join(history.archive,"summary.json"));restored=true;
     await page.reload({waitUntil:"networkidle"});
    }
    await checkAccuracyPanel(page,{summary:history.summary});await assertAccuracyTransport(page,url);
    rows.push({width,checked:[19,20],filters:["lead 2","Defender"],brier:.15625});
    if(width===390||width===1440)await page.screenshot({path:join(evidence,"accuracy-"+width+".png"),fullPage:true});
   }finally{await context.close()}
  }
  assert.equal(errors.length,0);assert.equal(writes.length,0);
  await writeFile(join(evidence,"accuracy-actual.json"),JSON.stringify({rows,errors,writes,archive:"test-only; removed by runner"},null,2));
  console.log("A24/A25: actual public page and navigation, empty history, two CLI-produced checked origins, exact aggregate and lead/position filters at five sizes; no raw data or client writes.");
 }finally{await browser.close()}
}

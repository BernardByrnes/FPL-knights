/** A07/A11: the actual production Dashboard against test-owned, independently specified feeds. */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import {cp,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from "node:fs/promises";
import {chromium} from "playwright";

const pause=ms=>new Promise(r=>setTimeout(r,ms));
const names=["Aston Longfirstplayer","Branson Longsecondplayer","Calvin Longthirdplayer","Duran Longfourthplayer",
  "Erik Pendingminutes","Finch Injured","Gideon Forward","Holden Equal"];
const points=[[4,4],[8,2],[7,4],[5,6],[11,9],[12,13],[6,5],[4,4]];
const minutes=[[65,63],[90,null],[80,70],[40,60],[null,67],[90,90],[84,85],[20,20]];
const costs=[5,5.2,4.9,5,5,5,5,4.8];
const quote=values=>values.map(x=>'"'+String(x??"").replaceAll('"','""')+'"').join(",");
const fixtureFor=(base,variant,now)=>{
 const season=structuredClone(base), next=variant==="one"?38:37, gws=next===37?[37,38]:[38];
 const clubs=[...new Set(season.players.map(p=>p.team))].sort();
 assert.equal(clubs.length,20);assert.ok(season.players.length>100);
 const ids=season.players.slice(0,names.length).map(p=>p.id);
 assert.equal(new Set(ids).size,names.length);
 const ordinal=new Map(ids.map((id,i)=>[id,i]));
 const ts=new Date(now-3600000).toISOString(), deadline=new Date(now+21600000).toISOString();
 Object.assign(season,{nextGameweek:next,snapshotGameweek:next-1,completedGameweeks:Array.from({length:next-1},(_,i)=>i+1),
  updatedAt:ts,deadline,roundDeadlines:[{gw:next,deadline}],fixtures:[],fixtureCoverage:{},teamChances:[]});
 // A complete synthetic scheduled slate: known opponents, exactly twenty clubs, no fabricated model probabilities.
 for(const gw of gws){
  season.fixtureCoverage[gw]="complete";
  for(let i=0;i<clubs.length;i+=2)season.fixtures.push({gw,matchId:"player-qa-"+gw+"-"+String(i).padStart(2,"0"),home:clubs[i],away:clubs[i+1]});
 }
 season.players=season.players.map(p=>{
  const i=ordinal.get(p.id);if(i===undefined)return {...p,status:"u",chanceNext:0};
  const role=i===6?"Forward":"Defender", last=next-1;
  const weeks=Array.from({length:6},(_,j)=>{
   const gw=last-5+j, first=j===3, final=j===5, recent=j>=3;
   return {gw,points:first?7:final?3:0,minutes:i===3?(recent?60:80):first?90:final?45:j===4?0:40,
    xg:first?(i===0?.6:i===1?.60001:.2):final?.3:0,xa:first?.3:final?.15:0,
    goals:first?1:0,assists:0,starts:first?1:0,cleanSheets:0,defensive:first?10:1,
    venue:final?"A":"H",shots:first?3:final?1:0,matchCount:1,positionAtMatch:role};
  });
  const injured=i===5||(i===1&&variant==="status");
  return {...p,name:names[i],fullName:names[i],position:role,price:costs[i],points:99-i,form:5,
    weeks:[...p.weeks.filter(w=>w.gw<last-5),...weeks],status:injured?"i":i===2?"d":"a",chanceNext:i===5?0:i===2?75:100,
    news:i===5?"Synthetic QA injury.":"",ownership:i===1||(i===0&&variant==="ownership")?10:9.9,
    yellowCards:i===2?4:0,clubMatchesPlayed:15};
 });
 const forecast=Object.fromEntries(ids.map((id,i)=>[id,Object.fromEntries(gws.map(gw=>{
  const slot=gw-37;
  return [gw,{points:points[i][slot],minutes:i===2&&variant==="minutes"&&gw===next?0:minutes[i][slot]}];
 }))]));
 const csv=[["ID","Name","Team","Pos","BV","SV",...gws.flatMap(g=>[g+"_Pts",g+"_xMins"])],
  ...season.players.map(p=>[p.id,p.name,p.team,p.position,p.price,p.price,...gws.flatMap(g=>[forecast[p.id]?.[g]?.points??0,
    forecast[p.id]?.[g] ? forecast[p.id][g].minutes : 0])])].map(quote).join("\n");
 const sha=createHash("sha1").update("player QA only\n"+variant+"\n"+ts+"\n"+csv).digest("hex");
 season.sourceCommit=createHash("sha1").update("player QA season\n"+variant+"\n"+ts).digest("hex");
 return {season,csv,meta:[{sha,commit:{committer:{date:ts}}}],ids,gws,forecast,variant};
};

const click=(page,name,scope=page)=>scope.getByRole("button",{name,exact:true}).click();
const table=page=>page.getByRole("table",{name:"Player statistics"});
const row=(page,key)=>table(page).locator('tr[data-metric="'+key+'"]');
const val=(page,key,id)=>row(page,key).locator('td[data-player-id="'+id+'"] span').textContent();
const captain=page=>page.getByRole("region",{name:"Captain picks"});
const ranked=page=>captain(page).locator("li .pick-name strong").allTextContents();
const selected=page=>page.locator(".selection:not(.vacant)");
async function go(page,target){
 const mobile=page.viewportSize().width<=700;
 if(mobile&&target==="projections"){
  await click(page,"More",page.getByRole("navigation",{name:"Mobile navigation"}));
  await click(page,"Projections",page.getByRole("dialog",{name:"More analysis"}));
 }else{
  const label={overview:mobile?"Home":"Overview",players:mobile?"Players":"Player explorer",
    compare:mobile?"Compare":"Compare players",projections:"Projections"}[target];
  await click(page,label,page.getByRole("navigation",{name:mobile?"Mobile navigation":"Analysis"}));
 }
}
async function add(page,name){
 await page.getByRole("textbox",{name:"Search players to compare"}).fill(name);
 await page.locator(".compare-picker .search-results button").filter({hasText:name}).click();
}
async function removeAll(page){
 for(const btn of await page.locator(".selection:not(.vacant) button[aria-label^='Remove ']").all().then(a=>a.reverse()))await btn.click();
}
async function compareRectangles(page,check,label){
 const cells=await table(page).locator("th,td").evaluateAll(els=>els.filter(e=>!e.classList.contains("comparison-metric-heading")).map(e=>{
  const r=e.getBoundingClientRect(), siblings=[...e.parentElement.children].filter(n=>n.tagName===e.tagName&&!n.classList.contains("comparison-metric-heading"));
  const overlap=siblings.some(n=>{
    if(n===e)return false;const s=n.getBoundingClientRect();
    return Math.min(r.right,s.right)-Math.max(r.left,s.left)>.5&&Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>.5;
  });
  return {left:r.left,right:r.right,width:r.width,height:r.height,overlap};
 }));
 check(label,cells.length>0&&cells.every(r=>r.left>=-1&&r.right<=page.viewportSize().width+1&&r.width>0&&r.height>0&&!r.overlap));
}
const strip=page=>page.getByRole("list",{name:"Leaders by selected metric"});
async function compare(page,input,check,evidence){
 const [a,b]=input.ids,width=page.viewportSize().width,next=input.gws.length,last=input.season.nextGameweek-1;
 await go(page,"compare");
 check("controls hidden before first player",await page.getByRole("group",{name:"Comparison period"}).count()===0);
 await add(page,names[0]);
 check("single player snapshot, with no winner",await val(page,"points",a)==="99"&&await table(page).locator(".best-label").count()===0);
 for(const n of names.slice(1,4))await add(page,n);
 check("four players and proper scoped header roles",await selected(page).count()===4&&await table(page).getByRole("columnheader").count()===5&&await table(page).getByRole("rowheader").count()>=7);
 await compareRectangles(page,check,"Season: all nonoverlapping visible cell rectangles");
 await click(page,"Last 3");
 check("actual selected checked calendar points/window",await val(page,"points",a)==="10"&&await page.getByText("GW"+(last-2)+"–GW"+last+" · 3 checked calendar rounds",{exact:false}).count()===1);
 check("historical mode excludes snapshot form and forecast",await row(page,"form").count()===0&&await row(page,"projectedPoints").count()===0&&await page.getByRole("heading",{name:"Projected points by gameweek"}).count()===0);
 await page.getByRole("checkbox",{name:"xGI per 90",exact:true}).check();
 const attack=strip(page).getByRole("listitem").filter({hasText:"Attack"});
 check("exactly two of four tied at displayed .90",await val(page,"xgi90",a)==="0.90"&&await val(page,"xgi90",b)==="0.90"&&await row(page,"xgi90").locator(".best-label").count()===2&&
   (await attack.textContent()).includes(names[0])&&(await attack.textContent()).includes(names[1])&&!(await attack.textContent()).includes(names[2]));
 const chart=page.locator(".chart-panel").filter({has:page.getByRole("heading",{name:"Points by gameweek",exact:true})});
 await chart.locator("text").filter({hasText:new RegExp("^GW"+last+"$")}).waitFor();
 check("observed chart axes use chosen start/end",await chart.locator("text").filter({hasText:new RegExp("^GW"+(last-2)+"$")}).count()===1&&await chart.locator("text").filter({hasText:new RegExp("^GW"+(last-5)+"$")}).count()===0);
 await page.getByRole("checkbox",{name:"Total points",exact:true}).uncheck();
 check("toggle removes both row and corresponding chart",await row(page,"points").count()===0&&await chart.count()===0);
 await click(page,"Select all");
 check("weighted period calculations agree with frozen defender",await val(page,"homePpg",a)==="7.00"&&await val(page,"awayPpg",a)==="3.00"&&await val(page,"pointsPerStart",a)==="7.00"&&await val(page,"minutesPerAppearance",a)==="67.5"&&await val(page,"conversionPct",a)==="25.0"&&await val(page,"sixtyPct",a)==="50.0"&&await val(page,"defconPct",a)==="50.0"&&await val(page,"xg90",a)==="0.60"&&await val(page,"xa90",a)==="0.30"&&await val(page,"xgi90",a)==="0.90");
 await compareRectangles(page,check,"Last 3: all nonoverlapping visible cell rectangles");
 await page.screenshot({path:join(evidence,"compare-"+input.variant+"-"+width+".png"),fullPage:true});
 await click(page,"Clear statistics");
 check("clear removes rows/leaders/charts",await table(page).getByRole("rowheader").count()===0&&await strip(page).count()===0&&await page.getByRole("heading",{name:"Points by gameweek"}).count()===0);
 await click(page,"Next "+next);
 check("forecast total, mean and weekly points use exact available rounds",await val(page,"projectedPoints",a)===(next===2?"8.00":"4.00")&&await val(page,"projectedMinutes",a)===(next===2?"128.0":"63.0")&&await val(page,"meanProjectedMinutes",a)===(next===2?"64.0":"63.0")&&await val(page,"projectionValue",a)===(next===2?"1.60":"0.80")&&await val(page,"week:38",a)==="4.00"&&(next===2?await val(page,"week:37",a)==="4.00":await row(page,"week:37").count()===0));
 check("missing xMins leaves complete points visible",await val(page,"projectedPoints",b)===(next===2?"10.00":"2.00")&&await val(page,"meanProjectedMinutes",b)==="—");
 check("Next contains only forecast chart",await page.getByRole("heading",{name:"Points by gameweek",exact:true}).count()===0&&await page.getByRole("heading",{name:"Projected points by gameweek",exact:true}).count()===1);
 await compareRectangles(page,check,"Next: all nonoverlapping visible cell rectangles");
 await page.getByRole("checkbox",{name:"Next "+next+" GW projected points",exact:true}).uncheck();
 check("unselecting xPts removes only its forecast chart; weekly selected metric remains",await page.getByRole("heading",{name:"Projected points by gameweek",exact:true}).count()===0&&await row(page,"week:38").count()===1);
 await page.getByRole("checkbox",{name:"Next "+next+" GW projected points",exact:true}).check();
 await click(page,"Season");check("Season independently retains observed and forecast selection",await row(page,"points").count()===1&&await row(page,"projectedPoints").count()===1);
 await click(page,"Last 3");check("cleared historical selections persist",await table(page).getByRole("rowheader").count()===0);
 await page.getByRole("button",{name:"Remove "+names[3],exact:true}).click();
 check("removal changes count and headers",await selected(page).count()===3&&await table(page).getByRole("columnheader").count()===4);
}
async function finder(page,source,check){
 if(source==="home"){await go(page,"overview");await click(page,"Open Transfer Finder");}
 else {await go(page,"projections");await click(page,"Find a replacement");}
 const panel=page.locator(".transfer-panel");await panel.getByRole("textbox",{name:"Player to replace"}).fill("Aston");
 await panel.locator(".search-results button").filter({hasText:names[0]}).click();
 const budget=panel.getByLabel("Max budget (£m)");await budget.fill("4.7");
 check(source+" budget restricts all alternatives but keeps baseline",await panel.locator(".transfer-result").count()===1);
 await budget.fill("4.8");
 check(source+" tied alternative visibly favours holding",await panel.getByText(/Favour holding/).count()===1);
 await budget.fill("6");await panel.getByLabel("Forecast window").selectOption("1");
 const incoming=panel.locator(".transfer-result").filter({has:page.getByText(names[2],{exact:true})});
 check(source+" exact +3 gross projected gain at one GW",await incoming.getByText("+3.00 gross xPts vs hold",{exact:true}).count()===1);
 await incoming.getByText("Why this pick?",{exact:true}).click();
 await panel.locator(".transfer-result").first().getByText("Why this pick?",{exact:true}).click();
 check(source+" proper cost, minutes, near term, hold and no borrowed gain",await incoming.getByText(/7\.00 xPts against 4\.00 for Aston/).count()===1&&
  await incoming.getByText(/hit costs and free transfers require My Team/).count()===1&&await incoming.getByText(/7\.00 xPts · 80\.0 xMins/).count()===1&&
  await panel.locator(".transfer-result").first().getByText(/Holding keeps the existing player as the baseline/).count()===1&&await panel.locator(".transfer-result").first().getByText(/gross xPts vs hold/).count()===0);
 await panel.getByRole("checkbox",{name:"Under 10% owned"}).check();
 check(source+" ownership filter excludes 10% player",await panel.locator(".transfer-result").filter({has:page.getByText(names[1],{exact:true})}).count()===0);
 // Changing only forecast horizon changes gain from 7-4 to (7+4)-(4+4), still +3 but total and week count change.
 await panel.getByLabel("Forecast window").selectOption("2");
 check(source+" two-week changes actual forecast/expected minutes",await incoming.getByText(/11\.00 xPts/, {exact:false}).count()>0&&await incoming.locator(".transfer-fixtures small").count()===2);
 await incoming.getByRole("button",{name:"Compare",exact:true}).click();
 check(source+" both real selected IDs return to Season and re-enable projection row",await page.getByRole("button",{name:"Season",exact:true}).getAttribute("aria-pressed")==="true"&&await row(page,"projectedPoints").count()===1&&await selected(page).count()===2);
}
async function picks(page,input,check,evidence){
 await go(page,"overview");
 const expected=[names[1],names[2],names[6],names[3],names[0]];
 check("five candidates and exactly one numeric bold per candidate",JSON.stringify(await ranked(page))===JSON.stringify(expected)&&await captain(page).locator("li b").count()===5);
 const top=captain(page).getByRole("listitem").first();
 check("top labelled best projected, raw 8.00",await top.getByText("Best projected",{exact:true}).count()===1&&await top.locator("b").textContent()==="8.00");
 const c= captain(page).getByRole("listitem").filter({hasText:names[2]});
 await c.getByText("Why this pick?",{exact:true}).click();
 check("captain detail forecast, fixture, availability and booking risk",await c.getByText(/7\.00 xPts · 80\.0 xMins/).count()===1&&await c.getByText(/one booking from a ban/).count()===1&&await c.getByText(/GW37 .* \([HA]\)/).count()===1&&await c.getByText(/Doubtful · 75% chance next GW/).count()===1);
 await c.getByRole("button",{name:"View profile for "+names[2]}).click();
 const profile=page.getByRole("dialog");
 await profile.getByRole("heading",{name:names[2],exact:true}).waitFor();
 await profile.getByRole("button",{name:"Add to comparison",exact:true}).click();
 check("captain detail → actual profile → actual Compare selection",await selected(page).filter({hasText:names[2]}).count()===1);
 await removeAll(page);
 await go(page,"overview");
 await captain(page).getByRole("checkbox",{name:/Differential picks only/}).check();
 check("9.9% is eligible; 10% excluded", (await ranked(page)).includes(names[0])&&!(await ranked(page)).includes(names[1]));
 await page.screenshot({path:join(evidence,"captains-"+page.viewportSize().width+".png"),fullPage:true});
 await go(page,"players");await click(page,"Hidden Gems");
 const gems=page.getByRole("region",{name:"Hidden Gems"});
 for(const category of ["Differentials","Budget gems","Sleeping giants","Creative threats","Emerging starters","Defensive machines","Fixture beneficiaries","Rotation risks"]){
  await click(page,category,gems);
  check("real hidden gems category "+category,await gems.getByRole("heading",{name:category,exact:true}).count()===1&&await gems.getByRole("status").count()===1&&await gems.getByRole("listitem").count()<=6);
 }
 const warning=gems.getByRole("listitem").filter({hasText:names[3]});
 check("actual minutes-risk warning, not purchase recommendation",await warning.getByText("Minutes warning, not a buy recommendation",{exact:true}).count()===1);
 await warning.getByText("Why this pick?",{exact:true}).click();
 check("risk evidence identifies qualifying decline",await warning.getByText(/Reduced minutes are a risk signal only/).count()===1);
 await warning.getByRole("button",{name:"View profile for "+names[3]}).click();
 await page.getByRole("dialog").getByRole("heading",{name:names[3],exact:true}).waitFor();
 await click(page,"Close",page.getByRole("dialog"));
 await warning.getByRole("button",{name:"Compare "+names[3]}).click();
 check("hidden gems Compare deep action selects the same player ID",await selected(page).filter({hasText:names[3]}).count()===1);
 await removeAll(page);
 await finder(page,"home",check);
 await click(page,"Clear statistics");await click(page,"Last 3");
 await finder(page,"projections",check);
}
async function runVariant(browser,input,variant,root,evidence){
 const dir=join(evidence,variant);await mkdir(dir,{recursive:false});
 const bytes=JSON.stringify(input);await writeFile(join(dir,"inputs.json"),bytes);
 const cases=[],errors=[],writes=[],logs=[];
 const reserve=createServer();await new Promise((ok,no)=>{reserve.once("error",no);reserve.listen(0,"127.0.0.1",ok)});
 const port=reserve.address().port;await new Promise(ok=>reserve.close(ok));
 const url="http://127.0.0.1:"+port,scratch=await mkdtemp(join(tmpdir(),"fk-player-next-"));
 let server,exited;
 try {
  await Promise.all([".next","public","package.json","next.config.ts","tsconfig.json"].map(name=>cp(resolve(root,name),join(scratch,name),{recursive:true,filter:s=>!s.startsWith(resolve(root,".next/cache"))})));
  await symlink(resolve(root,"node_modules"),join(scratch,"node_modules"),process.platform==="win32"?"junction":"dir");
  await writeFile(join(scratch,"public/data/season.json"),JSON.stringify(input.season));
  const env={...process.env,FK_QA_DIR:dir,FK_QA_URL:url,NEXT_TELEMETRY_DISABLED:"1"};
  for(const key of ["FK_HISTORY_DIR","FK_TEAM_PROVIDER_ENABLED","FK_TEAM_PROVIDER_ORIGIN","FK_ACCURACY_SUMMARY_URL","FK_QA_HISTORY_ROOT"])delete env[key];
  server=spawn(process.execPath,["--import",resolve(root,"scripts/qa-outbound.mjs"),resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(port)],{cwd:scratch,env,windowsHide:true});
  server.stdout.on("data",b=>logs.push(b.toString()));server.stderr.on("data",b=>logs.push(b.toString()));exited=new Promise(ok=>server.once("exit",ok));
  let ready=false;for(let n=0;n<100;n++){if(server.exitCode!==null)throw Error("Owned production server exited: "+logs.join("").slice(-1000));try{const r=await fetch(url,{signal:AbortSignal.timeout(12000)});if(r.status===200){await r.arrayBuffer();ready=true;break}}catch{}await pause(300)}
  assert.ok(ready,"Owned production Dashboard did not become ready");
  const widths=variant==="normal"?[320,390,1440]:variant==="one"?[320,390]:[390];
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:width<700?844:1000}});
   const page=await context.newPage();page.setDefaultTimeout(10000);
   page.on("pageerror",e=>errors.push(e.message));page.on("console",e=>{if(e.type()==="error"&&/hydration|whitespace text nodes|cannot be a child|cannot be a descendant/i.test(e.text()))errors.push(e.text())});
   page.on("request",r=>{if(!["GET","HEAD","OPTIONS"].includes(r.method()))writes.push({method:r.method(),path:new URL(r.url()).pathname})});
   const check=(name,condition)=>{assert.ok(condition,variant+" "+width+" "+name);cases.push({variant,width,assertion:name})};
   try{
    const r=await page.goto(url,{waitUntil:"networkidle"});assert.equal(r.status(),200);
    await page.getByRole("heading",{name:"Season overview",exact:true}).waitFor();
    if((variant==="normal"&&width!==1440)||variant==="one")await compare(page,input,check,dir);
    if(variant==="normal"&&width!==320){
      await go(page,"compare");await removeAll(page);await picks(page,input,check,dir);
    }
    if(["ownership","minutes","status"].includes(variant)){
      if(variant==="ownership"){
       await captain(page).getByRole("checkbox",{name:/Differential picks only/}).check();
       check("only changed ownership 9.9→10 excludes Aston",!(await ranked(page)).includes(names[0])&&(await ranked(page)).includes(names[2]));
       await go(page,"projections");await page.getByRole("textbox",{name:"Search projections"}).fill(names[0]);
       check("raw projection still shows new exact ownership",await page.locator(".projection-row").filter({hasText:names[0]}).getByText(/10% owned/).count()===1);
      }else if(variant==="minutes"){
       check("only changed forecast minutes to zero excludes Calvin",!(await ranked(page)).includes(names[2])&&(await ranked(page)).includes(names[1]));
       await go(page,"projections");await page.getByRole("textbox",{name:"Search projections"}).fill(names[2]);
       const week=page.locator(".projection-row").filter({hasText:names[2]}).locator(".projection-weeks>div").first();
       check("raw projection still keeps seven points alongside zero expected minutes",await week.getByText("7.00",{exact:true}).count()===1&&await week.getByText("0 min",{exact:true}).count()===1);
      }else{
       check("only changed status to injured excludes Branson",!(await ranked(page)).includes(names[1])&&(await ranked(page)).includes(names[2]));
       await click(page,"Find a player");await page.getByRole("textbox",{name:"Player name or club code"}).fill(names[1]);
       await page.locator(".quick-results button").filter({hasText:names[1]}).click();
       check("actual profile shows injured flag; unchanged 100% chance isolates status",await page.getByRole("dialog").getByText("Injured · 100% next GW",{exact:true}).count()===1);
      }
    }
    check("no page/hydration errors or private transport writes",errors.length===0&&writes.length===0);
   }finally{await context.close()}
  }
  const calls=(await readFile(join(dir,"calls.ndjson"),"utf8")).trim().split("\n").map(line=>JSON.parse(line).label);
  for(const expected of ["season","metadata","forecast"])assert.ok(calls.includes(expected),"Missing controlled real loader call "+expected);
  console.log(variant+": "+cases.length+" production browser assertions pass");
 }finally {
  server?.kill();
  if(exited){
   let timer;try{await Promise.race([exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Owned QA server did not shut down")),5000)})])}
   finally{clearTimeout(timer)}
  }
  await writeFile(join(dir,"server.log"),logs.join(""));
  await writeFile(join(dir,"player-journeys.json"),JSON.stringify({variant,cases,errors,writes,inputsSha256:createHash("sha256").update(bytes).digest("hex")},null,2));
  assert.equal(dirname(scratch),resolve(tmpdir()));assert.ok(basename(scratch).startsWith("fk-player-next-"));await rm(scratch,{recursive:true});
 }
 return cases.length;
}
export async function checkPlayerJourneys({url,evidence,serverRoot,channel=process.env.FK_QA_CHANNEL,root=process.cwd()}){
 assert.ok(/^https?:\/\/127\.0\.0\.1:/.test(url??""),"A07/A11 must run with the controlled local production runner");
 if(serverRoot)assert.ok(basename(serverRoot).startsWith("fk-owned-next-"),"Expected a test-owned production server");
 const base=JSON.parse(await readFile(join(evidence,"inputs.json"),"utf8")).season;
 const dest=join(evidence,"player-journeys");await mkdir(dest,{recursive:false});
 const browser=await chromium.launch({headless:true,executablePath:process.env.FK_QA_BROWSER||undefined,channel});
 try{
  const now=Date.now();let pass=0;
  for(const variant of ["normal","one","ownership","minutes","status"])pass+=await runVariant(browser,fixtureFor(base,variant,now),variant,root,dest);
  await writeFile(join(dest,"summary.json"),JSON.stringify({assertions:pass,variants:["normal","one","ownership","minutes","status"]},null,2));
  console.log("A07/A11: "+pass+" actual Dashboard assertions, exact two/one round synthetic feeds and single-attribute captain changes.");
 }finally{await browser.close()}
}
if(process.argv[1]?.endsWith("player-journeys.mjs")){
 await checkPlayerJourneys({url:process.env.FK_QA_URL,evidence:process.env.FK_QA_DIR,serverRoot:process.env.FK_QA_SERVER_ROOT});
}

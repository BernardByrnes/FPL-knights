import { chromium } from "playwright";
import { readFile, mkdir } from "node:fs/promises";
const data=JSON.parse(await readFile("public/data/season.json","utf8"));
const ranked=[...data.players].filter(p=>p.points!=null).sort((a,b)=>b.points-a.points);
const selected=ranked.filter(p=>data.players.filter(q=>q.name===p.name).length===1).slice(0,4);
const [first,second]=selected;
const browser=await chromium.launch({headless:true,executablePath:process.env.FK_QA_BROWSER||undefined,channel:process.env.FK_QA_CHANNEL||undefined});
await mkdir("artifacts",{recursive:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
async function checkNoSourceReferences(){
 if(await page.locator('a[href*="github.com"],a[href$=".csv"]').count())throw Error("Provider or CSV access link remains in frontend");
 const text=await page.locator("body").innerText();if(/\bUTC\b/.test(text))throw Error("Website timestamps must use EAT");if(/FPL Optimized|FPL Core Insights|source CSV/i.test(text))throw Error("Provider reference remains visible");
}
const errors=[]; page.on("pageerror",e=>errors.push(e.message));
page.on("console",message=>{if(message.type()==="error" && /hydration|whitespace text nodes|cannot be a child|cannot be a descendant/i.test(message.text())) errors.push(message.text());});
const response=await page.goto(process.env.FK_QA_URL||"http://127.0.0.1:3000",{waitUntil:"networkidle"});
const headers=response.headers();
if(!headers["cache-control"]?.includes("no-store"))throw Error("The dashboard HTML must not be cached");
if(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme)!=="dark")throw Error("Expected dark theme");
if(headers["x-content-type-options"]!=="nosniff" || headers["x-frame-options"]!=="DENY") throw Error("Missing browser security headers");
if(headers["x-powered-by"]) throw Error("Framework identification header should be disabled");
await page.getByRole("heading",{name:"Season overview"}).waitFor();
const homeRankings=page.locator(".category-ranking");
if(await homeRankings.count()!==4) throw Error("Expected four home ranking tables");
const forecastLength=Math.min(5,39-data.nextGameweek);
const forecastEnd=data.nextGameweek+forecastLength-1;
const forecastLabel=forecastLength===1?`GW${data.nextGameweek}`:`GW${data.nextGameweek}–${forecastEnd}`;
for (const name of ["xPts","DEFCON"]) {
 const ranking=page.getByRole("table",{name,exact:true});
 const values=(await ranking.locator(".category-value").allTextContents()).map(Number);
 if(values.length!==6||values.some((value,index)=>!Number.isFinite(value)||(index>0&&values[index-1]<value))) {
  throw Error(`Expected six descending values in ${name}`);
 }
}
await homeRankings.filter({has:page.getByRole("heading",{name:"xPts",exact:true})})
 .getByText(forecastLabel,{exact:true}).waitFor();
if(data.teamChances?.length>=6){
 for (const name of ["Clean sheet","To score"]) {
  const chances=await page.getByRole("table",{name,exact:true}).locator(".category-value").allTextContents();
  if(chances.length!==6||chances.some(chance=>!/^\d+%$/.test(chance)))throw Error(`Expected six club probabilities in ${name}`);
 }
}

await page.waitForTimeout(350);
await checkNoSourceReferences();
await page.screenshot({path:"artifacts/dashboard-desktop.png",fullPage:true});
await page.locator(".squad-heading").getByRole("heading",{name:`Gameweek ${data.nextGameweek}`,exact:true}).waitFor();
const trends=page.getByRole("region",{name:"Leading scorers by gameweek"});
await trends.locator(".recharts-line-curve").last().waitFor();
if(await trends.locator(".recharts-line-curve").count()!==4) throw Error("Expected four scoring trends");
await trends.getByLabel("Scoring position",{exact:true}).selectOption("Goalkeeper");
await trends.locator(".recharts-line-curve").last().waitFor();
const legend=await trends.locator(".recharts-legend-item-text").allTextContents();
if(legend.length!==4 || legend.some(label=>!data.players.some(p=>p.position==="Goalkeeper"&&label.startsWith(p.name+" · ")))) {
 throw Error("Chart position filter did not show four goalkeeper trends");
}
await trends.getByLabel("Scoring position",{exact:true}).selectOption("");
if(await page.locator(".pitch .pitch-player").count()!==11 ||
   await page.locator(".squad-bench .pitch-player").count()!==4 ||
   await page.locator(".pitch-player .kit").count()!==15) throw Error("Expected eleven starters and four bench kits");
const squadCost=Number((await page.locator(".squad-totals b").last().textContent()).replace(/[^0-9.]/g,""));
const squadBudget=Number((await page.locator(".squad-totals small").last().textContent()).match(/£([\d.]+)m cap/)?.[1]);
if(squadBudget!==106||squadCost>squadBudget||squadCost<=0)throw Error("Squad does not respect the £106m budget");

await page.getByRole("button",{name:"Show squad list"}).click();
if(await page.locator(".is-list .list-opponent").count()!==11)throw Error("Expected one fixture cell for each starter");
await page.getByRole("button",{name:"Show pitch"}).click();
const captainPoints=(await page.locator(".captain-picks li b").allTextContents()).map(Number);
if(captainPoints.length!==5||captainPoints.some((n,i)=>!Number.isFinite(n)||(i>0&&n>captainPoints[i-1]))) {
 throw Error("Expected five captain candidates in descending projected points order");
}
await page.keyboard.press("/");
const playerSearch=page.getByRole("textbox",{name:"Player name or club code"});
await playerSearch.fill(first.name);
await page.locator(".quick-results button").first().waitFor();
await playerSearch.press("Enter");
// Enter must open the profile without also activating its focused comparison action.
const profile=page.locator(".detail-dialog");
await profile.getByRole("button",{name:"Add to comparison"}).waitFor();
if(await profile.getByRole("heading",{name:first.fullName,exact:true}).count()!==1)throw Error("Wrong player profile");
if(data.fixtures?.some(f=>f.gw===data.nextGameweek)&&!(await profile.locator(".upcoming span").count()))throw Error("Missing upcoming fixtures");
await page.keyboard.press("Escape");
await profile.waitFor({state:"hidden"});
await page.getByRole("button",{name:"Open Transfer Finder",exact:true}).click();
await page.getByLabel("Player to replace").fill("Raya");
await page.locator(".transfer-panel .search-results button").filter({hasText:/^Raya\s*ARS/}).first().click();
await page.getByText("Hold current player",{exact:false}).waitFor();
await page.getByLabel("Max budget (£m)",{exact:true}).fill("15");
const transferWeeks=Math.min(3,forecastLength);
await page.getByLabel("Forecast window").selectOption(String(transferWeeks));
const transferResult=page.locator(".transfer-result").nth(1);
await transferResult.waitFor();
if(await transferResult.locator(".transfer-fixtures small").count()!==transferWeeks)throw Error("Transfer fixtures do not match the selected forecast window");
await transferResult.getByRole("button",{name:"Compare",exact:true}).click();
if(await page.locator(".selection:not(.vacant)").count()!==2)throw Error("Transfer comparison did not select both players");
for(const button of await page.getByRole("button",{name:/^Remove /}).all().then(items=>items.reverse()))await button.click();
await page.getByRole("button",{name:"Projections",exact:true}).click();
await page.getByRole("heading",{name:"Points projections"}).waitFor();
await page.locator(".projection-row").first().waitFor();
if(await page.locator(".projection-row").first().locator(".projection-weeks>div").count()!==forecastLength)throw Error("Unexpected forecast length");
if(await page.locator(".projections-panel").evaluate(el=>el.getBoundingClientRect().top)>350)throw Error("Projection filters are too far below the header");
await page.getByLabel("Search projections").fill("Raya");
await page.locator(".projection-row").first().waitFor();
await checkNoSourceReferences();
await page.waitForTimeout(200);
await page.screenshot({path:"artifacts/projections-desktop.png",fullPage:true});
const forecastRow=page.locator(".projection-row").first();
const forecastName=await forecastRow.locator(".projection-player strong").textContent();
const weekly=await forecastRow.locator(".projection-weeks b").allTextContents();
const total=Number(await forecastRow.locator(".projection-total b").textContent());
if(Math.abs(weekly.reduce((sum,v)=>sum+Number(v),0)-total)>.011)throw Error("Five-week forecast total does not match weekly values");
await forecastRow.getByRole("button",{name:"Compare +",exact:true}).click();
await page.locator('tr[data-metric="projectedPoints"]').waitFor();
if((await page.locator('tr[data-metric="projectedPoints"] td[data-player-id] span').first().textContent())==="—")throw Error("Selected player forecast was not joined");
await page.getByRole("button",{name:`Remove ${forecastName}`,exact:true}).click();

await page.getByRole("button",{name:"Player explorer"}).click();
const injured = data.players.find(p => p.status==="i" && data.players.filter(q=>q.name===p.name).length===1);
const atRisk = data.players.find(p => p.yellowCards===4 && p.clubMatchesPlayed<19 && data.players.filter(q=>q.name===p.name).length===1);
if (injured) {
 await page.getByLabel("Search players",{exact:true}).fill(injured.name);
 await page.locator(".player-table-row .availability").filter({hasText:/Injured/}).first().waitFor();
 await page.getByLabel("Search players",{exact:true}).fill("");
}
const pagination=page.getByRole("navigation",{name:"Player pagination top",exact:true});
if(await page.locator(".player-table-row").count()!==25)throw Error("Expected 25 players per page");
const firstPageName=await page.locator(".player-table-row button").first().textContent();
await pagination.getByRole("button",{name:"Next",exact:true}).click();
if(await page.locator(".player-table-row button").first().textContent()===firstPageName)throw Error("Next player page did not change results");
await page.getByLabel("Players per page",{exact:true}).selectOption("10");
if(await page.locator(".player-table-row").count()!==10)throw Error("Page size did not update");
await pagination.getByRole("button",{name:"Next",exact:true}).click();
const pageJump=page.getByLabel("Go to player page",{exact:true});
const lastPage=await pageJump.locator("option").last().getAttribute("value");
await pageJump.selectOption(lastPage);
if(!(await pagination.getByRole("button",{name:"Next",exact:true}).isDisabled()))throw Error("Last page should disable Next");
await page.getByLabel("Search players",{exact:true}).fill("zzzz-no-matching-player");
if(await page.locator(".player-table-row").count()!==0 || !(await pagination.getByRole("button",{name:"Next",exact:true}).isDisabled()))throw Error("Empty pagination state failed");

await page.getByLabel("Search players",{exact:true}).fill(first.name);
if(!(await page.getByRole("navigation",{name:"Player pagination top",exact:true}).getByRole("button",{name:"Previous",exact:true}).isDisabled()))throw Error("Search did not reset pagination");

await page.locator(".player-table-row").first().waitFor();
await page.locator(".player-table-row button").first().click();
await page.getByRole("dialog").getByText(first.fullName).waitFor();
await page.getByRole("dialog").getByRole("button",{name:"Close"}).click();
await page.getByRole("button",{name:"Compare players"}).click();
if(await page.locator(".metric-picker").count()) throw Error("Statistics controls must wait for a player");
if (injured) {
 await page.getByLabel("Search players to compare").fill(injured.name);
 await page.locator(".search-results .availability").filter({hasText:/Injured/}).first().waitFor();
}
if (atRisk) {
 await page.getByLabel("Search players to compare").fill(atRisk.name);
 await page.locator(".search-results .booking-risk").filter({hasText:"4 yellows · 1 from ban"}).first().waitFor();
}

for(const p of [first,second]) { await page.getByLabel("Search players to compare").fill(p.name); await page.locator(".search-results button").filter({hasText:p.name}).first().click(); await page.getByText("Choose statistics to compare",{exact:true}).waitFor(); }
await page.getByRole("heading",{name:"The numbers, side by side"}).waitFor();
if(await page.locator(".comparison tr").evaluateAll(rows=>rows.some(row=>Array.from(row.childNodes).some(node=>node.nodeType===3)))) throw Error("Comparison rows must not contain whitespace text nodes");

await page.getByRole("button",{name:"Clear statistics",exact:true}).click();
await page.getByLabel("Expected goals (xG)",{exact:true}).check();
await page.getByLabel("Price",{exact:true}).check();
if(await page.locator("tbody tr").count()!==2) throw Error("Only chosen statistics should be displayed");
for(const key of ["xg","price"]){
 const row=page.locator(`tr[data-metric="${key}"]`);
 const values=await row.locator("td[data-player-id]").evaluateAll(cells=>cells.map(c=>({id:Number(c.getAttribute("data-player-id")),value:Number(c.querySelector("span").textContent.replace(/[£m]/g,"")),best:c.classList.contains("best-metric")})));
 const best=(key==="price"?Math.min:Math.max)(...values.map(v=>v.value));
 if(values.some(v=>v.best!==(v.value===best))) throw Error(`Wrong ${key} highlight`);
}
await page.getByRole("button",{name:"Select all",exact:true}).click();
const projectedValues=await page.locator('tr[data-metric="projectedPoints"] td[data-player-id]').evaluateAll(cells=>cells.map(c=>({value:Number(c.querySelector("span").textContent),best:c.classList.contains("best-metric")})));
if(projectedValues.length!==2||projectedValues.some(v=>!Number.isFinite(v.value)))throw Error("Five-week comparison values missing");
const projectedBest=Math.max(...projectedValues.map(v=>v.value));
if(projectedValues.some(v=>v.best!==(v.value===projectedBest)))throw Error("Wrong projected points winner");

await page.getByRole("heading",{name:"Points per £million"}).waitFor();
if(await page.getByRole("button",{name:"Import projections"}).count()) throw Error("Import button must be removed");
await page.waitForTimeout(350);
await checkNoSourceReferences();
await page.screenshot({path:"artifacts/comparison-desktop.png",fullPage:true});
await page.setViewportSize({width:390,height:844});
await page.reload({waitUntil:"networkidle"});
await page.getByRole("heading",{name:"Season overview"}).waitFor();
await page.waitForTimeout(350);
if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("Dashboard mobile overflow");
await page.screenshot({path:"artifacts/squad-mobile.png",fullPage:false});
const mobileTablePositions=await homeRankings.evaluateAll(cards=>cards.map(card=>card.getBoundingClientRect().toJSON()));
if(mobileTablePositions[0].top!==mobileTablePositions[1].top ||
   mobileTablePositions[2].top!==mobileTablePositions[3].top ||
   mobileTablePositions[0].left>=mobileTablePositions[1].left ||
   mobileTablePositions[2].left>=mobileTablePositions[3].left)throw Error("Expected two home tables per mobile row");
await page.locator(".category-grid").screenshot({path:"artifacts/rankings-mobile.png"});
await page.screenshot({path:"artifacts/dashboard-mobile.png",fullPage:true});
await page.locator(".mobile-nav").getByRole("button",{name:"More",exact:true}).click();
await page.getByRole("dialog").getByRole("button",{name:"Projections",exact:true}).click();
await page.locator(".projection-row").first().waitFor();
if(await page.locator(".projections-panel").evaluate(el=>el.getBoundingClientRect().top)>350)throw Error("Projection filters are too far below the header");
await page.getByLabel("Search projections").fill("Raya");
if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("Projection mobile overflow");
await page.screenshot({path:"artifacts/projections-mobile.png",fullPage:true});
await page.locator(".mobile-nav").getByRole("button",{name:"Players",exact:true}).click();
await page.getByLabel("Search players",{exact:true}).fill(first.name);
await page.screenshot({path:"artifacts/players-mobile.png",fullPage:true});
await page.locator(".mobile-nav").getByRole("button",{name:"Compare",exact:true}).click();
async function verifyMobileComparison(playerCount){
 const visible=await page.locator(".comparison-scroll").evaluate((region,count)=>{
  const bounds=region.getBoundingClientRect();
  const rows=[...region.querySelectorAll("tbody tr")];
  return rows.length>0 && region.scrollWidth<=region.clientWidth && rows.every(row=>{
   const label=row.querySelector("th").getBoundingClientRect();
   const values=[...row.querySelectorAll("td")].map(cell=>cell.getBoundingClientRect());
   return values.length===count && values.every(value=>
    value.width>0 && value.top>=label.bottom && value.top===values[0].top &&
    value.left>=bounds.left && value.right<=bounds.right);
  });
 },playerCount);
 if(!visible)throw Error(`Comparison labels or values overlap for ${playerCount} players`);
}
for(const [i,p] of selected.entries()) {
 await page.getByLabel("Search players to compare").fill(p.name);
 await page.locator(".search-results button").filter({hasText:p.name}).first().click();
 if(i>=1)await verifyMobileComparison(i+1);
}
await page.setViewportSize({width:320,height:844});
await verifyMobileComparison(4);
await page.setViewportSize({width:390,height:844});
await page.getByRole("heading",{name:"The numbers, side by side"}).waitFor();
if(await page.locator(".comparison tr").evaluateAll(rows=>rows.some(row=>Array.from(row.childNodes).some(node=>node.nodeType===3)))) throw Error("Comparison rows must not contain whitespace text nodes");

await page.waitForTimeout(350);
const overflow=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
if(overflow.width>overflow.viewport) throw Error(`Mobile horizontal overflow: ${JSON.stringify(overflow)}`);
await page.waitForTimeout(350);
await page.screenshot({path:"artifacts/comparison-mobile.png",fullPage:true});
if(errors.length) throw Error(`Browser errors: ${errors.join("; ")}`);
console.log(`Browser QA passed with ${first.name} and ${second.name}; responsive cards, bottom navigation, no import button.`);
await browser.close();

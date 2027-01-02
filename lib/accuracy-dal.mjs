import {join} from "node:path";
import {privateDirectory,smallJson} from "./history-store.mjs";
import {validSummary} from "./accuracy-summary.mjs";

const LIMIT=1024*1024, TTL=300000;
let saved=null;
async function aggregateAt(url){
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password||u.hash)throw Error("Invalid aggregate endpoint");
  const r=await fetch(u,{method:"GET",cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(5000)});
  if(!r.ok||r.redirected||!r.body||Number(r.headers.get("content-length"))>LIMIT)throw Error("Aggregate unavailable");
  const read=r.body.getReader(),chunks=[];let length=0;
  try{
    for(;;){
      const {value,done}=await read.read();if(done)break;
      if((length+=value.byteLength)>LIMIT){await read.cancel();throw Error("Aggregate too large")}
      chunks.push(Buffer.from(value));
    }
  }finally{read.releaseLock()}
  return JSON.parse(Buffer.concat(chunks,length).toString("utf8"));
}
/** No query inputs, raw-file discovery, private roster or client fetch. */
export async function readAccuracySummary(season){
  const url=process.env.FK_ACCURACY_SUMMARY_URL,now=Date.now(),key=JSON.stringify([url??null,process.env.FK_HISTORY_DIR??null,season]);
  if(url&&saved?.key===key&&saved.at<=now&&now-saved.at<TTL)return saved.view;
  try{
    let raw;
    if(url)raw=await aggregateAt(url);
    else {const dir=await privateDirectory();if(!dir)return null;raw=await smallJson(join(dir,"summary.json"),LIMIT)}
    if(!validSummary(raw,season,now))return null;
    const view={schema:raw.schema,season:raw.season,asOf:raw.asOf,evaluation:raw.evaluation,cohorts:raw.cohorts,rounds:raw.rounds};
    if(url)saved={key,at:now,view};
    return view;
  }catch{return null}
}

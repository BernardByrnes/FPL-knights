import "server-only";
import {readFile} from "node:fs/promises";
import {gzipSync,gunzipSync} from "node:zlib";
import {unstable_cache} from "next/cache";
import {chooseSeason,validSeason} from "./data-validation";
// Next's data-cache items have a 2 MiB limit. Cache the compressed verified public feed,
// never a manager's data; this retains the 300s refresh cadence as checked history grows.
const remoteSnapshot=unstable_cache(async()=>{
 const res=await fetch("https://raw.githubusercontent.com/BernardByrnes/FPL-knights/main/public/data/season.json",{cache:"no-store",signal:AbortSignal.timeout(5000)});
 if(!res.ok)throw Error("Season source unavailable");
 const value:unknown=await res.json();if(!validSeason(value))throw Error("Season source invalid");
 return gzipSync(JSON.stringify(value)).toString("base64");
},["fpl-public-season-v2-gz"],{revalidate:300});
export async function readSeason(){
 const [a,b]=await Promise.allSettled([readFile(process.cwd()+"/public/data/season.json","utf8").then(s=>JSON.parse(s) as unknown),
 remoteSnapshot().then(s=>JSON.parse(gunzipSync(Buffer.from(s,"base64")).toString("utf8")) as unknown)]);
 return chooseSeason(a.status==="fulfilled"?a.value:null,b.status==="fulfilled"?b.value:null);
}

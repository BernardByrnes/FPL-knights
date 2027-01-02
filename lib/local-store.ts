import { ideaIdentity, ideaKeys, exact, integer, type IdeaData } from "./local-idea";
import { validTeamData, validBaseline, validSeason, stores, watchRow, teamRow, ideaRow, type StoreName, type WatchRow, type TeamRow, type IdeaRow } from "./local-schema";
import type { TeamData, TeamPlayer } from "./local-team-data";
import { validateTeam } from "./local-team-data";
import type { WatchBaseline } from "./local-watch";
export type {WatchRow,TeamRow,IdeaRow,StoreName} from "./local-schema";
export type {WatchBaseline} from "./local-watch";
export type {TeamData} from "./local-team-data";
export {watchBaseline,watchDiff} from "./local-watch";
export const SAVING_UNAVAILABLE="Saving unavailable. Keep editing in this session; reopen this page to retry.";
const retryMessage="Nothing was saved. Your previous data is unchanged. Retry.";
const conflictMessage="The saved team changed. Keep your draft or reload the saved team.";
const keys:Record<StoreName,string|string[]>={watch:["season","playerId"],teams:"season",ideas:["season","targetGW","ideaId"]};
const channelName="fpl-knights:invalidate:v1";
function request<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error??new Error(retryMessage));
});}
const revision=(before?:{revision:number})=>Math.max(Date.now(),(before?.revision??0)+1);
function openDatabase():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    let settled=false;
    const fail=()=>{settled=true;reject(new Error(SAVING_UNAVAILABLE));};
    let r:IDBOpenDBRequest;try{r=indexedDB.open("fpl-knights",1);}catch{fail();return;}
    r.onblocked=fail;r.onerror=fail;
    r.onupgradeneeded=e=>{if(e.oldVersion===0&&!settled){ for(const k of stores) r.result.createObjectStore(k,{keyPath:keys[k]}); }else {r.transaction?.abort();}};
    r.onsuccess=()=>{if(settled){r.result.close();return;}
      try{
        const db=r.result;
        if(db.objectStoreNames.length!==stores.length||stores.some(k=>!db.objectStoreNames.contains(k)))throw Error();
        const tx=db.transaction([...stores],"readonly");
        if(stores.some(k=>JSON.stringify(tx.objectStore(k).keyPath)!==JSON.stringify(keys[k])))throw Error();
        settled=true;resolve(db);
      }catch{r.result.close();fail();}
    };
  });
}
export type Review={playerId:number;revision:number;baseline:WatchBaseline};
type WithDirty<T> = {value:T;changed:boolean};
export async function openLocalStore(season:string){
  if(!validSeason(season))throw new Error(SAVING_UNAVAILABLE);
  const db=await openDatabase();
  let closed=false,corrupt=false;
  const listeners=new Set<(store:StoreName)=>void>();
  let channel:BroadcastChannel|null=null;
  const notify=(store:StoreName)=>{for(const f of listeners) f(store);};
  const refresh=()=>{ for(const k of stores)notify(k); };
  const unavailable=():never=>{corrupt=true;throw new Error(SAVING_UNAVAILABLE);};
  const range=()=>IDBKeyRange.bound([season],[season,[]]); // prefix: all numeric player/round keys in this season
  const validate=<T>(x:unknown,guard:(x:unknown,s:string)=>x is T):T=>guard(x,season)?x:unavailable();
  const transact=<T>(name:StoreName,mode:IDBTransactionMode,act:(s:IDBObjectStore)=>Promise<WithDirty<T>>):Promise<T>=>{
    if(closed||corrupt)return Promise.reject(new Error(SAVING_UNAVAILABLE));
    return new Promise((resolve,reject)=>{
      let value:T, changed=false, failure:unknown;
      const tx=db.transaction(name,mode);
      tx.oncomplete=()=>{
        if(failure){reject(failure);return;}
        if(changed){try{channel?.postMessage({season,store:name});}catch{} notify(name);}
        resolve(value);
      };
      tx.onabort=()=>reject(failure instanceof Error?failure:new Error(retryMessage));
      // Request errors abort the entire transaction. Never signal success at put.onsuccess.
      void act(tx.objectStore(name)).then(r=>{value=r.value;changed=r.changed;}).catch(e=>{
        failure=e instanceof Error&&!(e instanceof DOMException)?e:new Error(retryMessage);
        try{tx.abort();}catch{reject(failure);}
      });
    });
  };
  async function readWatch(){return transact("watch","readonly",async s=>({value:(await request(s.getAll(range()))).map(v=>validate(v,watchRow))
    .sort((a,b)=>b.addedAt-a.addedAt||a.playerId-b.playerId),changed:false}));}
  async function readTeam(){return transact("teams","readonly",async s=>{const v:unknown=await request(s.get(season));return {value:v===undefined?null:validate(v,teamRow),changed:false};});}
  async function readIdeas(){return transact("ideas","readonly",async s=>({value:(await request(s.getAll(range()))).map(v=>validate(v,ideaRow))
    .sort((a,b)=>b.decisionAt-a.decisionAt||a.ideaId.localeCompare(b.ideaId)),changed:false}));}
  const visibility=()=>{if(typeof document!=="undefined"&&document.visibilityState==="visible")refresh();};
  function close(){if(!closed){closed=true;channel?.close();if(typeof document!=="undefined")document.removeEventListener("visibilitychange",visibility);db.close();listeners.clear();}}
  db.onversionchange=()=>{corrupt=true;refresh();close();};
  db.onclose=()=>{corrupt=true;refresh();};
  try{
    if(typeof BroadcastChannel!=="undefined"){
      try{channel=new BroadcastChannel(channelName);channel.onmessage=(e)=>{const v=e.data;if(v?.season===season&&stores.includes(v.store))notify(v.store);};}catch{}
    }
    if(typeof document!=="undefined")document.addEventListener("visibilitychange",visibility);
    // Quarantine malformed rows in this season without changing or erasing any record.
    await Promise.all([readWatch(),readTeam(),readIdeas()]);
  }catch{close();throw new Error(SAVING_UNAVAILABLE);}
  return {readWatch,readTeam,readIdeas,close,
    subscribe(listener:(store:StoreName)=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
    async addWatch(playerId:number,baseline:WatchBaseline){
      if(!integer(playerId,1)||!validBaseline(baseline))throw new Error("Invalid watch baseline. Nothing was saved.");
      return transact("watch","readwrite",async s=>{
        const old=await request(s.get([season,playerId]));
        if(old!==undefined)return {value:validate(old,watchRow),changed:false};
        const now=Date.now(),value:WatchRow={schemaVersion:1,revision:revision(),season,playerId,addedAt:now,savedAt:now,baseline};
        await request(s.add(value));return {value,changed:true};
      });
    },
    async removeWatch(playerId:number){
      if(!integer(playerId,1))throw new Error("Invalid player.");
      return transact("watch","readwrite",async s=>{const key=[season,playerId],old=await request(s.get(key));
        if(old===undefined)return {value:false,changed:false};
        validate(old,watchRow);await request(s.delete(key));return {value:true,changed:true};
      });
    },
    async reviewWatch(reviews:readonly Review[],currentSourceRevision?:string){
      if(new Set(reviews.map(r=>r.playerId)).size!==reviews.length||reviews.some(r=>!integer(r.playerId,1)||!integer(r.revision,1)||!validBaseline(r.baseline)
         ||(currentSourceRevision!==undefined&&r.baseline.sourceRevision!==currentSourceRevision))) throw new Error("Refresh the watchlist before reviewing.");
      return transact("watch","readwrite",async s=>{
        let updated=0; const conflicts:number[]=[];
        for(const r of reviews){
          const value=await request(s.get([season,r.playerId]));
          if(value===undefined){conflicts.push(r.playerId);continue;}
          const old=validate(value,watchRow);
          if(old.revision!==r.revision){conflicts.push(r.playerId);continue;}
          await request(s.put({...old,savedAt:Date.now(),revision:revision(old),baseline:r.baseline}));updated++;
        }
        return {value:{updated,conflicts},changed:updated>0};
      });
    },
    async saveTeam(team:TeamData,expectedRevision:number|null,players?:readonly TeamPlayer[]){
      if(!validTeamData(team))throw new Error("Save a complete team with valid optional finance inputs.");
      if(players){const errors=validateTeam(team,players);if(errors.length)throw new Error(errors.join(" "));}
      return transact("teams","readwrite",async s=>{const v=await request(s.get(season)),old=v===undefined?null:validate(v,teamRow);
        if((old?.revision??null)!==expectedRevision)throw new Error(conflictMessage);
        // Explicit projection: no lookup ID, upstream object, metadata or display names can leak.
        const value:TeamRow={schemaVersion:1,season,ids:[...team.ids],sell10:{...team.sell10},ft:team.ft,bank10:team.bank10,financeGW:team.financeGW,financeAt:team.financeAt,savedAt:Date.now(),revision:revision(old??undefined)};
        await request(s.put(value));return {value,changed:true};
      });
    },
    async clearTeam(expectedRevision:number|null){
      return transact("teams","readwrite",async s=>{const v=await request(s.get(season)),old=v===undefined?null:validate(v,teamRow);
        if((old?.revision??null)!==expectedRevision)throw new Error(conflictMessage);
        if(!old)return {value:false,changed:false};
        await request(s.delete(season));return {value:true,changed:true};
      });
    },
    async trackIdea(data:IdeaData,gate:{confirmed:boolean;targetGW:number;forecastRevision:string}){
      if(!gate.confirmed||gate.targetGW!==data.targetGW||gate.forecastRevision!==data.forecastRevision||Date.now()>=data.deadline||
        !exact(data as unknown as Record<string,unknown>,ideaKeys))throw new Error("Only a current, confirmed pre-deadline decision can be tracked.");
      const ideaId=await ideaIdentity(season,data);
      return transact("ideas","readwrite",async s=>{const old=await request(s.get([season,data.targetGW,ideaId]));
        if(Date.now()>=data.deadline)throw new Error("Deadline passed. No decision saved.");
        if(old!==undefined)return {value:validate(old,ideaRow),changed:false};
        const value:IdeaRow={...data,ideaId,season,schemaVersion:1,savedAt:Date.now(),revision:revision()};
        await request(s.add(value));return {value,changed:true};
      });
    },
    async removeIdea(targetGW:number,ideaId:string){
      if(!integer(targetGW,1,38)||!/^[0-9a-f]{64}$/.test(ideaId))throw new Error("Invalid tracked decision.");
      return transact("ideas","readwrite",async s=>{const key=[season,targetGW,ideaId],old=await request(s.get(key));
        if(old===undefined)return {value:false,changed:false};
        validate(old,ideaRow);await request(s.delete(key));return {value:true,changed:true};
      });
    },
  };
}
export type LocalStore=Awaited<ReturnType<typeof openLocalStore>>;

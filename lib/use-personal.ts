"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {openLocalStore,SAVING_UNAVAILABLE,watchBaseline,type LocalStore,type TeamRow,type WatchRow,type IdeaRow} from './local-store';
import type {DatasetView,ProjectionView,Player} from './types';
type Session={season:string;ready:boolean;store:LocalStore|null;watch:WatchRow[];team:TeamRow|null;ideas:IdeaRow[]};
const empty:Session={season:'',ready:false,store:null,watch:[],team:null,ideas:[]};
export function usePersonal(data:DatasetView|null,projection:ProjectionView|null){
 const season=data?.season??'', [snap,setSnap]=useState<Session>(empty),[message,setMessage]=useState(''),[attempt,retry]=useState(0);
 const counter=useRef(0); const service=useRef<LocalStore|null>(null);
 const refresh=useCallback(async()=>{
  const db=service.current;if(!db)return;
  const n=++counter.current;
  try{const [watch,team,ideas]=await Promise.all([db.readWatch(),db.readTeam(),db.readIdeas()]);
   if(service.current===db&&counter.current===n)setSnap({season,ready:true,store:db,watch,team,ideas});
  }catch{if(service.current===db&&counter.current===n){
     setMessage(SAVING_UNAVAILABLE);setSnap(last=>({...((last.season===season)?last:empty),season,ready:true,store:null}));
   }}
 },[season]);
 useEffect(()=>{
  let alive=true;let opened:LocalStore|null=null;let unsub:(()=>void)|undefined;
  if(season)openLocalStore(season).then(async db=>{
   if(!alive){db.close();return;}opened=db;service.current=db;
   unsub=db.subscribe(()=>{void refresh()});await refresh();
  }).catch(()=>{if(alive){setMessage(SAVING_UNAVAILABLE);setSnap({season,ready:true,store:null,watch:[],team:null,ideas:[]});}});
  return ()=>{alive=false;unsub?.();if(service.current===opened)service.current=null;opened?.close();};
 },[season,attempt,refresh]);
 const session=snap.season===season?snap:empty;
 const watchedIds=useMemo(()=>new Set(session.watch.map(r=>r.playerId)),[session.watch]);
 const toggle=async(p:Player)=>{
  const db=session.store;if(!db||!data){setMessage(SAVING_UNAVAILABLE);return;}
  try {if(watchedIds.has(p.id))await db.removeWatch(p.id);else await db.addWatch(p.id,watchBaseline(p,data,projection));await refresh();
   setMessage(watchedIds.has(p.id)?p.name+' removed from your watchlist.':p.name+' added to your watchlist.');
  }catch{setMessage('Watchlist unchanged. Retry the watch button.');}
 };
 return {...session,watchedIds,toggle,refresh,message,setMessage,retry:()=>{setMessage('Reopening device storage…');retry(a=>a+1)}};
}

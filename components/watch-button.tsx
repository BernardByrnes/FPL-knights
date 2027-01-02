"use client";
import { useRef, useState } from "react";
import { Star } from "lucide-react";
import type { Player } from "../lib/types";
import s from "./watchlist.module.css";
type Props={player:Player;watched:boolean;disabled?:boolean;onToggle:(p:Player)=>Promise<void>|void};
export default function WatchButton({player,watched,disabled,onToggle}:Props){
  const [pending,busy]=useState(false),[error,setError]=useState("");
  const inFlight=useRef(false);
  const label=(watched?"Unwatch ":"Watch ")+player.name+" ("+player.team+")";
  return <span className={s.starWrap}><button type="button" className={s.star} aria-label={label} title={label}
    aria-pressed={watched} disabled={disabled} aria-disabled={disabled||pending} onClick={async()=>{if(inFlight.current||disabled)return;inFlight.current=true;busy(true);setError("");
      try{await onToggle(player);}catch{setError("Watchlist unchanged. Try this button again.");}finally{inFlight.current=false;busy(false);}
    }}><Star size={17} fill={watched?"currentColor":"none"}/></button>{error&&<small className={s.warning} role="status">{error}</small>}</span>;
}

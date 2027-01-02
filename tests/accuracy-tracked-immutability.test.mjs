import {expect,test} from "vitest";
import {scoreTracked} from "../lib/accuracy.ts";

test("A25.frozen-idea: corrections change only replay, not saved recommendations or forecast scores",()=>{
  const xi=Array.from({length:11},(_,i)=>i+1);
  const idea={targetGW:20,horizon:1,hit:4,original:[{gw:20,xi,captain:1,score:61.5}],
    proposed:[{gw:20,xi:[...xi.slice(0,10),12],captain:1,score:68.5}]};
  const original=JSON.stringify(idea);
  const data={season:"2026-2027",completedGameweeks:[],players:Array.from({length:12},(_,i)=>
    ({id:i+1,weeks:[{gw:20,points:i+1===12?15:10}]}))};
  expect(scoreTracked(idea,data).status).toBe("pending");
  data.completedGameweeks=[20];
  expect(scoreTracked(idea,data)).toEqual({status:"scored",hold:120,proposed:125,gross:5,net:1,outcome:"win"});
  data.players[11].weeks[0].points=11;
  expect(scoreTracked(idea,data)).toEqual({status:"scored",hold:120,proposed:121,gross:1,net:-3,outcome:"loss"});
  expect(JSON.stringify(idea)).toBe(original);
});

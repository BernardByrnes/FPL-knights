import { it,expect } from "vitest";
import { watchBaseline,watchDiff } from "../lib/local-watch";
import type { Player,DatasetView,ProjectionView } from "../lib/types";
const p={id:2,name:"Synthetic",team:"ABC",price:5.0,ownership:8,status:"a",news:"",weeks:[{gw:17,points:0},{gw:18,points:5},{gw:19,points:3}]} as Player;
const data={players:[p],updatedAt:"2027-01-01T00:00:00Z",completedGameweeks:[17,18,19],nextGameweek:20,fixtures:[{gw:20,home:"ABC",away:"DEF"}]} as DatasetView;
const projection={updatedAt:"2027-01-01T00:00:00Z",gameweeks:[20,21],rows:[{id:2,weeks:{20:{points:0,minutes:0},21:{points:5,minutes:90}}}]} as ProjectionView;
it("A13.price, ownership percentage points and injury; rendering never marks reviewed",()=>{
  const prev=watchBaseline(p,data,projection),current=watchBaseline({...p,price:5.2,ownership:9.5,news:"Injury",status:"i"},data,projection);
  expect(watchDiff(prev,current)).toMatchObject({price10:2,ownershipPp:1.5,news:["","Injury"],status:["a","i"],xPts:0});
  expect(prev.price10).toBe(50);expect(prev.lastThreePoints).toBe(8);expect(prev.xMins).toBe(90);
  const next=watchBaseline(p,data,projection,[21]);expect(watchDiff(prev,next)).toMatchObject({newWindow:true,xPts:null,xMins:null});
  const missing=watchBaseline(p,data,null);expect(missing.xPts).toBe(null);
});

import {describe,it,expect} from "vitest";
import {cents,chooseLineup,planTransfers,validateLineup,validateTransfer} from "../lib/planning";
import {small,brute} from "./planning-fixture";
describe("A16 legal XI and bench",()=>{
  it("enumerates the legal toy XI across both weeks and validates all selections",()=>{
    const ps=small().players.slice(0,15),a=chooseLineup(ps,0)!,b=chooseLineup(ps,1)!;
    expect(a).toEqual({xi:[1,3,4,5,8,9,10,11,13,14,15],captain:8,vice:13,bench:[2,6,12,7],score:71});
    expect(b).toMatchObject({score:69,captain:13,vice:9});expect([a.score,b.score]).toEqual([brute(ps,0),brute(ps,1)]);
    expect(validateLineup(ps,0,a)).toBe(true);expect(chooseLineup([...ps].reverse(),0)).toEqual(a);
    for(const x of [{...a,xi:[2,...a.xi.slice(1)]},{...a,xi:[1,1,...a.xi.slice(2)]},{...a,xi:[1,2,...a.xi.slice(2)]},
        {...a,xi:a.xi.slice(1)},{...a,captain:2},{...a,vice:a.captain},{...a,score:72},{...a,bench:[2,7,12,6]}])
      expect(validateLineup(ps,0,x)).toBe(false);
    ps[0].points[0]=null;expect(chooseLineup(ps,0)).toBeNull();
  });
  it("revalidates clubs, status, fit bench order and decimal ties",()=>{
    const ps=small().players.slice(0,15);ps[5].status="i";expect(chooseLineup(ps,0)?.bench).toEqual([2,12,7,6]);
    ps[0].chanceNext=0;ps[1].status="s";expect(chooseLineup(ps,0)).toBeNull();expect(chooseLineup(ps,1)?.score).toBe(69);
    ps[2].team=ps[0].team;expect(chooseLineup(ps,1)).toBeNull();
    expect([cents(1.005),cents(-1.005),cents(-.015),cents(0)]).toEqual([101,-101,-2,0]);
  });
});
describe("A18 hold and paired plans",()=>{
  it("includes changed captain, selling prices, FT and hit in net",()=>{
    const s=small(),a=planTransfers(s);expect(a).toMatchObject({kind:"move",out:[15],in:[16],hold:140,gross:6,hit:4,net:2,remaining10:0});
    expect(validateTransfer(s,a)).toBe(true);expect(planTransfers({...s,ft:1})).toMatchObject({net:6});
    expect(planTransfers({...s,bank10:3})).toMatchObject({kind:"hold",net:0});
    s.players[14].sell10=49;expect(planTransfers(s).kind).toBe("hold");s.players[14].sell10=50;
    s.players[15].points=[10,0];expect(planTransfers(s).kind).toBe("hold");s.players[15].status="i";expect(planTransfers(s)).toMatchObject({kind:"hold",alternatives:[]});
    s.players[0].points[0]=null;expect(planTransfers(s).kind).toBe("unavailable");
  });
  it("independently enumerates the jointly funded two-move winner",()=>{
    const s=small();s.bank10=0;s.ft=1;s.players.push({...s.players[6],id:17,team:"C7",price10:46,sell10:null});
    const original=s.players.slice(0,15),alternatives=[];
    for(const d of [3,4,5,6,7])for(const f of [13,14,15]){
      const roster=[...original.filter(p=>p.id!==d&&p.id!==f),...s.players.slice(15)];
      alternatives.push({out:[d,f],net:brute(roster,0)+brute(roster,1)-140-4});
    }
    const max=Math.max(...alternatives.map(p=>p.net));
    expect(alternatives.filter(p=>p.net===max)).toEqual([{out:[6,15],net:2},{out:[7,15],net:2}]);
    const v=planTransfers(s);expect(v).toMatchObject({kind:"move",out:[6,15],in:[17,16],net:2});
    expect(validateTransfer(s,v)).toBe(true);if(v.kind==="unavailable")throw Error();
    expect(validateTransfer(s,{...v,in:[16,16]})).toBe(false);
    expect(validateTransfer(s,{...v,weeks:[{...v.weeks[0],score:90},v.weeks[1]]})).toBe(false);
    s.players[15].team="C3";expect(planTransfers(s).kind).toBe("hold");
  });
});

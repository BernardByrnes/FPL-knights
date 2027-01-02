import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, request, type Server, type IncomingMessage } from "node:http";
import { once } from "node:events";
import { handleTeamLookup, latestPublished, type LookupSeason } from "../lib/team-provider";

const ids=Array.from({length:15},(_,i)=>i+1);
const positions=["Goalkeeper","Defender","Midfielder","Forward"], role=(id:number)=>positions[id<3?0:id<8?1:id<13?2:3];
const base:LookupSeason={season:"2026-2027",players:[...ids,16].map(id=>({id,position:role(id),team:"C"+((id-1)%5)})),
  completedGameweeks:[17,18],nextGameweek:20,deadline:"2027-01-20T10:00:00Z",roundDeadlines:[{gw:19,deadline:"2027-01-13T10:00:00Z"}]};
const now=()=>Date.parse("2027-01-14T00:00:00Z");
const responseIds={season:base.season,gw:19,ids};
const listen=async(s:Server)=>{s.listen(0,"127.0.0.1");await once(s,"listening");return "http://127.0.0.1:"+(s.address() as {port:number}).port;};
const close=async(s:Server)=>{const done=once(s,"close");s.close();s.closeAllConnections();await done;};
const read=async(r:IncomingMessage)=>{const a:Buffer[]=[];for await(const c of r)a.push(Buffer.from(c));return Buffer.concat(a).toString("utf8");};
describe.sequential("A14: real local provider and HTTP route service",()=>{
  let app:Server,provider:Server,site="",upstream="",serverCalls=0,host="",outboundPath="",lastKeys:string[]=[],sentPrivate=false,through=0;
  let enabled=true,approved="https://permitted-provider.test",snapshot=base,normalizedNextUrl=false;
  let status=200,reply:unknown=responseIds,mode:"json"|"large"|"redirect"|"timeout"="json";
  beforeAll(async()=>{
    provider=createServer(async(req,res)=>{
      ++serverCalls;outboundPath=req.url||"";const raw=JSON.parse(await read(req));lastKeys=Object.keys(raw).sort();through=raw.throughGw;
      sentPrivate=Boolean(req.headers.cookie||req.headers.authorization||req.headers.referer);
      if(mode==="timeout")return;
      if(mode==="redirect"){res.writeHead(302,{Location:upstream+"/unexpected"});res.end();return;}
      res.writeHead(status,{"Content-Type":"application/json"});
      if(mode==="large"){res.write(" ".repeat(9000));res.end(" ".repeat(7400));return;}
      res.end(JSON.stringify(reply));
    });
    upstream=await listen(provider);
    app=createServer(async(req,res)=>{
      const headers=new Headers();for(const [k,v] of Object.entries(req.headers)){if(typeof v==="string")headers.set(k,v);}
      const body=await read(req);
      const input=new Request((normalizedNextUrl?site.replace("127.0.0.1","localhost"):site)+req.url,{method:req.method,headers,body:req.method==="GET"||req.method==="HEAD"?undefined:body});
      const result=await handleTeamLookup(input,{enabled,providerOrigin:approved,season:async()=>snapshot,now,transport:(u,init)=>{
        const url=new URL(String(u));host=url.origin;
        if(url.origin!=="https://permitted-provider.test")throw Error("Unexpected destination");
        return fetch(upstream+url.pathname,init);
      }});
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
    });
    site=await listen(app);
  });
  afterAll(async()=>{await close(app);await close(provider);});
  const send=(extra:RequestInit={},suffix="")=>fetch(site+"/api/team-lookup"+suffix,{method:"POST",body:JSON.stringify({entryId:"1000000001"}),...extra,
    headers:{Origin:site,"Content-Type":"application/json",...extra.headers}});
  // Undici may replace an explicit Host header with the URL's authority.
  // Use node:http for raw conflicting-authority regression requests.
  const sendRaw=(headers:Record<string,string>)=>new Promise<Response>((resolve,reject)=>{
    const r=request(site+"/api/team-lookup",{method:"POST",headers:{"Origin":site,"Content-Type":"application/json",...headers}},async incoming=>{
      try{
        const resultHeaders=new Headers();
        for(const [k,v] of Object.entries(incoming.headers))if(typeof v==="string")resultHeaders.set(k,v);
        resolve(new Response(await read(incoming),{status:incoming.statusCode,headers:resultHeaders}));
      }catch(error){reject(error);}
    });
    r.on("error",reject);r.end(JSON.stringify({entryId:"1000000001"}));
  });
  async function check(code:number,error:string,doSend:()=>Promise<Response>=send,increment=0){
    const before=serverCalls;const result=await doSend();expect(result.status).toBe(code);
    expect(result.headers.get("cache-control")).toBe("no-store");expect(result.headers.has("access-control-allow-origin")).toBe(false);
    expect(await result.json()).toEqual({error});expect(serverCalls-before).toBe(increment);
  }
  it("A14.rejected inputs cause no provider calls or reflected data",async()=>{
    await check(403,"forbidden",()=>send({headers:{Origin:"https://foreign.test"}}));
    await check(403,"forbidden",()=>send({headers:{Origin:"null"}}));
    await check(405,"method_not_allowed",()=>send({method:"GET",body:null}));
    await check(400,"invalid_request",()=>send({},"?entryId=synthetic"));
    await check(400,"invalid_request",()=>send({headers:{"Content-Type":"text/plain"}}));
    for(const body of ["{",JSON.stringify({entryId:"01"}),JSON.stringify({entryId:"123",extra:true}),JSON.stringify({entryId:123}),JSON.stringify({entryId:"١٢٣"})]){
      await check(400,"invalid_request",()=>send({body}));
    }
    await check(413,"too_large",()=>send({body:" ".repeat(1025)}));
  });
  it("A14.Next loopback URL normalization accepts only exact browser origin authority",async()=>{
    normalizedNextUrl=true;
    try {
      const before=serverCalls;
      const r=await send();
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual(responseIds);
      expect(serverCalls-before).toBe(1);
      const origin=new URL(site);
      await check(403,"forbidden",()=>send({headers:{Origin:site.replace("127.0.0.1","localhost")}}));
      await check(403,"forbidden",()=>send({headers:{Origin:site.replace("http:","https:")}}));
      await check(403,"forbidden",()=>sendRaw({Origin:site,Host:"127.0.0.1:1"}));
      await check(403,"forbidden",()=>send({headers:{Origin:"https://foreign.test", "X-Forwarded-Host":"foreign.test", "X-Forwarded-Proto":"https"}}));
      await check(403,"forbidden",()=>sendRaw({Origin:"http://foreign.test:"+origin.port,Host:"foreign.test:"+origin.port}));
      await check(403,"forbidden",()=>sendRaw({Origin:"http://127.0.0.1.evil.test:"+origin.port,Host:"127.0.0.1.evil.test:"+origin.port}));
    } finally { normalizedNextUrl=false; }
  });
  it("A14.disabled defaults and lack of published GW fail closed",async()=>{
    enabled=false;await check(503,"lookup_disabled");enabled=true;
    for(const invalid of ["","http://127.0.0.1","https://u:p@permitted-provider.test","https://permitted-provider.test/path"]){
      approved=invalid;await check(503,"lookup_disabled");
    }
    approved="https://permitted-provider.test";
    snapshot={...base,completedGameweeks:[],roundDeadlines:[]};await check(404,"not_published");snapshot=base;
  });
  it("A14.valid published and older previews; allowlisted response and transport",async()=>{
    for(const gw of [19,18]){
      reply={...responseIds,gw};const before=serverCalls;
      const r=await send({headers:{Cookie:"synthetic=true",Authorization:"unused",Referer:site+"/tab"}});
      expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toBe("no-store");expect(r.headers.get("X-FK-Lookup-Basis")).toBe("deadline");
      expect(r.headers.get("X-FK-Through-GW")).toBe("19");expect(await r.json()).toEqual({...responseIds,gw});
      expect(serverCalls-before).toBe(1);expect(host).toBe("https://permitted-provider.test");
      expect(outboundPath).toBe("/v1/published-picks");expect(lastKeys).toEqual(["entryId","season","throughGw"]);expect(through).toBe(19);expect(sentPrivate).toBe(false);
    }
    snapshot={...base,roundDeadlines:[]};const r=await send();expect(r.headers.get("X-FK-Lookup-Basis")).toBe("latest-checked");expect(through).toBe(18);snapshot=base;
  });
  it("A14.roster, season, published bounds, duplicate and field validation",async()=>{
    for(const bad of [{...responseIds,ids:ids.slice(1)},{...responseIds,ids:[...ids.slice(0,14),14]},{...responseIds,season:"2025-2026"},
      {...responseIds,ids:[...ids.slice(0,14),16]},{...responseIds,gw:20},{...responseIds,gw:0},{...responseIds,manager:"forbidden"}]){
      reply=bad;await check(502,"invalid_provider",send,1);
    }
    reply=responseIds;
  });
  it("A14.statuses, redirect refused, oversized upstream and five second timeout",async()=>{
    for(const [s,error] of [[404,"not_published"],[429,"busy"],[500,"invalid_provider"]] as const){
      status=s;await check(s===500?502:s,error,send,1);
    }
    status=200;mode="redirect";await check(502,"invalid_provider",send,1);mode="large";await check(502,"invalid_provider",send,1);
    mode="timeout";await check(504,"timeout",send,1);mode="json";
  },12000);
  it("A14.deadline boundary includes in-progress round; checked fallback is labelled",()=>{
    expect(latestPublished(base,Date.parse(base.deadline!))).toEqual({gw:20,basis:"deadline"});
    expect(latestPublished({...base,roundDeadlines:[]},now())).toEqual({gw:18,basis:"latest-checked"});
  });
});

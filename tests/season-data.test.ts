import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {chooseSeason,validSeason} from '../lib/data-validation';
import {windowGws,forecastState} from '../lib/advice';
import type {Dataset} from '../lib/types';
const data=JSON.parse(readFileSync('public/data/season.json','utf8')) as Dataset;
describe('A02 server dataset selection',()=>{
 it('rejects invalid newer input without losing a valid independent source',()=>{expect(validSeason(data)).toBe(true);const bad={...data,updatedAt:new Date().toISOString(),players:[...data.players,data.players[0]]};expect(chooseSeason(data,bad)).toBe(data);expect(chooseSeason(bad,data)).toBe(data);expect(chooseSeason(null,bad)).toBeNull()});
 it('preserves v1 and resolves ties by schema then locality',()=>{const {schemaVersion:version,...legacy}=data;void version;expect(validSeason(legacy)).toBe(true);const clone=structuredClone(legacy);expect(chooseSeason(legacy,clone)).toBe(legacy);if(data.schemaVersion===2)expect(chooseSeason(legacy,data)).toBe(data);expect(chooseSeason(data,{...legacy,updatedAt:"1980-01-01T00:00:00.000Z"})).toBe(data)});
 it('rejects non-contiguous rounds, invalid times, roles and week ranges',()=>{for(const bad of [{...data,completedGameweeks:[1,3]},{...data,deadline:'later'},{...data,players:[{...data.players[0],position:'Keeper'},...data.players.slice(1)]},{...data,players:[{...data.players[0],weeks:[{...data.players[0].weeks[0],gw:38}]},...data.players.slice(1)]}])expect(validSeason(bad)).toBe(false)});
});
describe('A03 two independent clocks and horizon',()=>{
 it('checks exact expiry, future and missing dates and deadline precedence',()=>{const t=2_000_000_000,d=t+100;expect(forecastState(t,d,t,t-172800000)).toBe('ready');expect(forecastState(t,d,t-172800001,t)).toBe('stale');expect(forecastState(t,d,t,t-172800001)).toBe('stale');expect(forecastState(t,d,t+1,t)).toBe('missing');expect(forecastState(t,d,t,t+1)).toBe('missing');expect(forecastState(t,d,null,t)).toBe('missing');expect(forecastState(d,d,null,null)).toBe('closed');});
 it('never wraps or invents gameweeks at season end',()=>{expect(windowGws(37)).toEqual([37,38]);expect(windowGws(38)).toEqual([38]);for(const bad of [null,0,39,1.5,NaN])expect(windowGws(bad)).toEqual([])});
});

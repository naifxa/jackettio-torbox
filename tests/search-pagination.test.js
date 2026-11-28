import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectSearchPage,maxSearchResults,searchOffset} from '../src/lib/searchPagination.js';
import {searchTorrentsPage} from '../src/lib/keywordTorrents.js';
const row=i=>({hash:i.toString(16).padStart(40,'0'),title:'Open video '+i,source:'Knaben',seeders:10000-i,size:100});
test('loads next batches lazily and deduplicates across pages',async()=>{
  const calls=[];
  const providers={knaben:async(q,from,size)=>{calls.push(from);assert.equal(size,300);return {rows:from===0?Array.from({length:300},(_,i)=>row(i)):from===300?[row(299),...Array.from({length:200},(_,i)=>row(i+300))]:[],more:from===0}},nyaa:async()=>[]};
  const c={directMaxResults:500};
  const first=await searchTorrentsPage('Open video',c,{providers});
  assert.equal(first.length,100);assert.deepEqual(calls,[0]);
  const second=await searchTorrentsPage('Open video',c,{providers,skip:100});
  const fourth=await searchTorrentsPage('Open video',c,{providers,skip:300});
  assert.equal(second.length,100);assert.equal(fourth.length,100);assert.equal(fourth[0].hash,row(300).hash);
  assert.equal(new Set([...first,...second,...fourth].map(x=>x.hash)).size,300);
});
test('filter before offset, cap results, end of catalog',async()=>{
  const providers={knaben:async(q,from)=>({rows:Array.from({length:300},(_,i)=>row(i+from)),more:from<600})};
  const c={directMaxResults:100};
  const a=await searchTorrentsPage('Open',c,{providers,match:r=>Number.parseInt(r.hash,16)%4===0});
  assert.equal(a.length,100);
  assert.deepEqual(await searchTorrentsPage('Open',c,{providers,skip:100}),[]);
  assert.equal(maxSearchResults({directMaxResults:999999}),500);
  assert.equal(searchOffset('-5'),0);
});
test('Nyaa single feed is not requested again',async()=>{
  let calls=0;
  const rows=await searchTorrentsPage('Open',{directKnaben:false,directNyaa:true},{providers:{nyaa:async()=>{calls++;return [row(1)]}}});
  assert.equal(rows.length,1);assert.equal(calls,1);
});

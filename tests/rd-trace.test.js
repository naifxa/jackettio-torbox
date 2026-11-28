import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlaybackTrace} from '../src/lib/debrid/rdTrace.js';
import {resolveSelectedVideo} from '../src/lib/debrid/rdPlayback.js';
const hash='a'.repeat(40),token='private-token';
test('safe trace, stable torrent reference, fresh trace id',()=>{
  const rows=[];const a=createPlaybackTrace({token,hash,sink:r=>rows.push(r)}),b=createPlaybackTrace({token,hash,sink:r=>rows.push(r)});
  a.log('api_response',{stage:'add',httpStatus:451,rdCode:35,url:'https://secret.test',token,hash});
  b.log('failure',{error:{rdCode:35,httpStatus:451,rdStage:'add',message:'private response'}});
  assert.equal(rows[0].torrentRef,rows[1].torrentRef);assert.notEqual(a.traceId,b.traceId);
  assert.equal(rows[1].reason,'rd_blocked');
  for(const secret of [token,hash,'https://secret.test','private response'])assert.ok(!JSON.stringify(rows).includes(secret));
});
test('new lawful video path traces lookup, stages and successful link creation',async()=>{
  const rows=[];const {log}=createPlaybackTrace({token,hash,sink:r=>rows.push(r)});
  const file={id:1,path:'/private-name.mp4',bytes:100,selected:1};
  const queue=[[],{id:'private-id'},{status:'waiting_files_selection',files:[file]},{},{status:'downloaded',files:[file],links:['https://secret.test/link']},{download:'https://secret.test/video'}];
  const result=await resolveSelectedVideo({hash,trace:log,request:async(m,p,f,o)=>{o.onResponse({httpStatus:m==='POST'?201:200,rdCode:0});return queue.shift()},sleep:async()=>{}});
  assert.equal(result,'https://secret.test/video');assert.equal(rows.find(r=>r.step==='account_lookup').existing,false);
  assert.equal(rows.find(r=>r.step==='link_ready').extension,'mp4');
  assert.ok(rows.some(r=>r.step==='api_response'&&r.stage==='add'&&r.httpStatus===201));
  assert.ok(!JSON.stringify(rows).includes('private-name'));assert.ok(!JSON.stringify(rows).includes('secret.test'));
});
test('legal refusal does not retry',async()=>{
  const rows=[];const {log}=createPlaybackTrace({token,hash,sink:r=>rows.push(r)});
  let count=0;await assert.rejects(resolveSelectedVideo({hash,trace:log,request:async(m,p,f,o)=>{count++;if(count===1)return [];o.onResponse({httpStatus:451,rdCode:35});throw Object.assign(new Error('private'),{httpStatus:451,rdCode:35})}}),e=>e.rdCode===35);
  assert.equal(count,2);assert.equal(rows.find(r=>r.step==='api_failure').reason,'rd_blocked');
});

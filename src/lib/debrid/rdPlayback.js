import {ERROR} from './const.js';

const pending=new Set(['magnet_conversion','waiting_files_selection','queued','downloading','compressing','uploading']);
const video=f=>/\.(mp4|m4v|mkv|webm|mov|avi|ogv|ts|mpg|mpeg)$/i.test(f?.path||'');
const largest=files=>files.filter(video).sort((a,b)=>Number(b.bytes)-Number(a.bytes))[0];
const selected=f=>f.selected===1||f.selected===true;
export function accountStates(torrents){
  const out=new Map();
  for(const t of Array.isArray(torrents)?torrents:[]){
    const hash=String(t.hash||'').toLowerCase();
    if(!/^[a-f0-9]{40}$/.test(hash))continue;
    const status=t.status==='downloaded'?'ready':pending.has(t.status)?'pending':'unknown';
    if(status==='unknown')continue;
    const progress=Math.min(100,Math.max(0,Math.floor(Number(t.progress)||0)));
    const old=out.get(hash);
    if(!old||status==='ready'||(old.status!=='ready'&&progress>old.progress))out.set(hash,{id:t.id,status,progress});
  }
  return out;
}
export function statusLabel(state){
  return state?.status==='ready'?'Ready in RD account':state?.status==='pending'?'RD pending '+state.progress+'%':'RD availability unknown';
}
export function rankAccountRows(rows,states){
  const rank=s=>s?.status==='ready'?0:s?.status==='pending'?1:2;
  return [...rows].sort((a,b)=>rank(states.get(a.hash))-rank(states.get(b.hash))||b.seeders-a.seeders);
}
// Request receives method/path/form-fields and the remaining time budget.
// Only the explicitly chosen torrent is added; search never adds or deletes transfers.
export async function resolveSelectedVideo({request,hash,buffer,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),budgetMs=7000,maxChecks=7}){
  if(!/^[a-f0-9]{40}$/i.test(hash||''))throw Error('Invalid torrent hash');
  const deadline=clock()+budgetMs;
  const call=(method,path,fields,extra={})=>{
    const left=deadline-clock();
    if(left<=0)throw Error(ERROR.NOT_READY);
    return request(method,path,fields,{...extra,timeoutMs:left});
  };
  const list=await call('GET','/torrents',null,{query:{limit:100}});
  let id=accountStates(list).get(hash.toLowerCase())?.id;
  if(!id){
    const created=buffer?await call('PUT','/torrents/addTorrent',buffer,{raw:true}):await call('POST','/torrents/addMagnet',{magnet:'magnet:?xt=urn:btih:'+hash});
    id=created?.id;
  }
  if(!id)throw Error('Missing torrent ID');
  const path='/torrents/info/'+encodeURIComponent(id);
  let selectionSent=false;
  for(let attempt=0;attempt<maxChecks;attempt++){
    const t=await call('GET',path);
    const files=Array.isArray(t.files)?t.files:[];
    if(t.status==='downloaded'){
      const available=files.filter(selected),file=largest(available);
      if(!file)throw Error('No selected video in completed torrent');
      const link=t.links?.[available.findIndex(f=>String(f.id)===String(file.id))];
      if(!link)throw Error('Missing video download link');
      const r=await call('POST','/unrestrict/link',{link});
      if(typeof r.download!=='string'||!/^https:\/\//i.test(r.download))throw Error('Invalid download URL');
      return r.download;
    }
    if(t.status==='waiting_files_selection'&&!selectionSent&&files.length){
      const file=largest(files);
      if(!file)throw Error('No video in torrent');
      // Do not select all episodes or extras for a single keyword result.
      await call('POST','/torrents/selectFiles/'+encodeURIComponent(id),{files:String(file.id)});
      selectionSent=true;
      continue;
    }
    if(!pending.has(t.status))throw Error('Torrent unavailable: '+String(t.status||'unknown'));
    if(attempt===maxChecks-1||deadline-clock()<450)break;
    await sleep(Math.min(800,deadline-clock()-250));
  }
  throw Error(ERROR.NOT_READY);
}

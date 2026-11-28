import {ERROR} from './const.js';
import {videoExtension} from './rdTrace.js';

const pending=new Set(['magnet_conversion','waiting_files_selection','queued','downloading','compressing','uploading']);
const failed=new Set(['magnet_error','error','virus','dead']);
const fault=(reason,stage,torrentStatus)=>Object.assign(new Error(reason),{rdReason:reason,rdStage:stage,torrentStatus});
const video=f=>/\.(mp4|m4v|mkv|webm|mov|avi|ogv|ts|mpg|mpeg)$/i.test(f?.path||'');
const largest=files=>files.filter(video).sort((a,b)=>Number(b.bytes)-Number(a.bytes))[0];
const selected=f=>f.selected===1||f.selected===true;
export function accountStates(torrents){
  const out=new Map();
  for(const t of Array.isArray(torrents)?torrents:[]){
    const hash=String(t.hash||'').toLowerCase();
    if(!/^[a-f0-9]{40}$/.test(hash))continue;
    const status=t.status==='downloaded'?'ready':pending.has(t.status)?'pending':failed.has(t.status)?'failed':'unknown';
    if(status==='unknown')continue;
    const progress=Math.min(100,Math.max(0,Math.floor(Number(t.progress)||0)));
    const old=out.get(hash);
    const rank={ready:3,pending:2,failed:1};
    if(!old||rank[status]>rank[old.status]||(status===old.status&&progress>old.progress))out.set(hash,{id:t.id,status,progress,...(status==='failed'?{torrentStatus:t.status}:{})});
  }
  return out;
}
export function statusLabel(state){
  return state?.status==='ready'?'Ready in RD account':state?.status==='pending'?'RD pending '+state.progress+'%':state?.status==='failed'?'RD failed: '+state.torrentStatus:'RD availability unknown';
}
export function rankAccountRows(rows,states){
  const rank=s=>s?.status==='ready'?0:s?.status==='pending'?1:s?.status==='failed'?3:2;
  return [...rows].sort((a,b)=>rank(states.get(a.hash))-rank(states.get(b.hash))||b.seeders-a.seeders);
}
// Request receives method/path/form-fields and the remaining time budget.
// Only the explicitly chosen torrent is added; search never adds or deletes transfers.
export async function resolveSelectedVideo({request,hash,buffer,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),budgetMs=7000,maxChecks=7,trace=()=>{}}){
  if(!/^[a-f0-9]{40}$/i.test(hash||''))throw Error('Invalid torrent hash');
  const deadline=clock()+budgetMs;
  const call=async(method,path,fields,extra={})=>{
    const stage=path==='/torrents'?'list':path.includes('/addMagnet')||path.includes('/addTorrent')?'add':path.includes('/selectFiles/')?'select':path.includes('/info/')?'info':'unrestrict';
    const left=deadline-clock();
    if(left<=0)throw fault('timeout',stage);
    const started=clock();
    trace('api_start',{stage,method});
    try{return await request(method,path,fields,{...extra,timeoutMs:left,onResponse:({httpStatus,rdCode})=>trace('api_response',{stage,method,httpStatus,rdCode,durationMs:clock()-started})})}
    catch(e){e.rdStage=stage;trace('api_failure',{stage,method,durationMs:clock()-started,error:e});throw e}
  };
  const list=await call('GET','/torrents',null,{query:{limit:100}});
  const existing=accountStates(list).get(hash.toLowerCase());
  trace('account_lookup',{existing:!!existing,status:existing?.status||'unknown',progress:existing?.progress});
  if(existing?.status==='failed')throw fault('torrent_unavailable','list',existing.torrentStatus);
  let id=existing?.id;
  if(!id){
    const created=buffer?await call('PUT','/torrents/addTorrent',buffer,{raw:true}):await call('POST','/torrents/addMagnet',{magnet:'magnet:?xt=urn:btih:'+hash});
    id=created?.id;
  }
  if(!id)throw fault('missing_torrent_id','add');
  const path='/torrents/info/'+encodeURIComponent(id);
  let selectionSent=false;
  for(let attempt=0;attempt<maxChecks;attempt++){
    const t=await call('GET',path);
    const files=Array.isArray(t.files)?t.files:[];
    trace('torrent_status',{stage:'info',attempt:attempt+1,status:t.status,progress:Math.max(0,Math.min(100,Math.floor(Number(t.progress)||0))),fileCount:files.length,videoCount:files.filter(video).length});
    if(t.status==='downloaded'){
      const available=files.filter(selected),file=largest(available);
      if(!file)throw fault('no_selected_video','info',t.status);
      trace('file_selected',{stage:'info',extension:videoExtension(file.path),fileBytes:Number(file.bytes),existing:true});
      const link=t.links?.[available.findIndex(f=>String(f.id)===String(file.id))];
      if(!link)throw fault('missing_download_link','info',t.status);
      const r=await call('POST','/unrestrict/link',{link});
      if(typeof r.download!=='string'||!/^https:\/\//i.test(r.download))throw fault('invalid_download_url','unrestrict',t.status);
      trace('link_ready',{stage:'unrestrict',extension:videoExtension(file.path)});
      return r.download;
    }
    if(t.status==='waiting_files_selection'&&!selectionSent&&files.length){
      const file=largest(files);
      if(!file)throw fault('no_video_file','select',t.status);
      // Do not select all episodes or extras for a single keyword result.
      trace('file_selected',{stage:'select',extension:videoExtension(file.path),fileBytes:Number(file.bytes),existing:false});
      await call('POST','/torrents/selectFiles/'+encodeURIComponent(id),{files:String(file.id)});
      selectionSent=true;
      continue;
    }
    if(!pending.has(t.status))throw fault('torrent_unavailable','info',t.status);
    if(attempt===maxChecks-1||deadline-clock()<450)break;
    await sleep(Math.min(800,deadline-clock()-250));
  }
  throw Object.assign(new Error(ERROR.NOT_READY),{rdStage:'poll'});
}

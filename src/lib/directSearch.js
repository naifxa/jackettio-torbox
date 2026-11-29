// Direct search integration. No external Jackett server is required for these providers.
import express from 'express';
import parseTorrent from 'parse-torrent';
import RealDebrid from './debrid/realdebrid.js';
import {ERROR} from './debrid/const.js';
import {statusLabel,rankAccountRows} from './debrid/rdPlayback.js';
import {playbackFailure} from './debrid/rdDiagnostics.js';
import {createPlaybackTrace} from './debrid/rdTrace.js';
import {blockedTorrents} from './debrid/rdBlocked.js';
import {GENRES,CATEGORY_GROUPS,parseSearchFilters,filterTorrentRows} from './torrentFilters.js';
import {facetRows,categoryGroup} from './torrentMetadata.js';
import {categoryDirectory,categoryMatches} from './categoryDirectory.js';
import {createSourceReport} from './sourceReport.js';
import {searchOffset} from './searchPagination.js';
import {PREFIX,enabledProviders,searchTorrentsPage,decodeResult,resultEnabled,torrentMeta} from './keywordTorrents.js';

const router=express.Router({mergeParams:true});
const ARCHIVE='directia:', COMMONS='directcommons:';
const demo={id:ARCHIVE+'demo-bbb',type:'movie',name:'Big Buck Bunny',poster:'https://archive.org/services/img/BigBuckBunny1280x720Stereo',description:'Blender Foundation • CC BY 3.0'};
const demoUrl='https://download.blender.org/demo/movies/BBB/bbb_sunflower_1080p_30fps_normal.mp4';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_.-]{1,180}$/.test(id);
const validPage=id=>/^[1-9][0-9]{0,14}$/.test(id);
const video=name=>/\.(mp4|m4v|mkv|webm|mov|avi|ogv)$/i.test(name||'');
export const licensed=v=>[].concat(v||[]).some(x=>{try{const u=new URL(x);return ['creativecommons.org','www.creativecommons.org'].includes(u.hostname)&&/^\/(?:licenses\/(?:by|by-sa|by-nc|by-nc-sa|by-nd|by-nc-nd)\/[0-9.]+|publicdomain\/(?:zero|mark)\/[0-9.]+)\/?$/.test(u.pathname)}catch{return false}});
const plain=s=>String(s||'').replace(/<[^>]*>/g,' ').slice(0,350);
const cleanQuery=q=>String(q||'').slice(0,100).replace(/[^\p{L}\p{N}\s-]/gu,' ').trim();
const archiveEnabled=c=>c.directArchive!==false;
const commonsEnabled=c=>c.directCommons!==false;
const archiveFile=(id,name)=>'https://archive.org/download/'+encodeURIComponent(id)+'/'+String(name).split('/').map(encodeURIComponent).join('/');
const archiveItem=(id,name)=>({id:ARCHIVE+id,type:'movie',name:plain(name)||id,poster:'https://archive.org/services/img/'+encodeURIComponent(id),description:'Internet Archive • open-license metadata'});
const get=async url=>{const r=await fetch(url,{headers:{'User-Agent':'JackettioDirectSearch/1.0 (https://github.com/naifxa/jackettio-torbox)'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error('Source unavailable');return r.json()};
const posterOrigin=req=>(process.env.VERCEL?'https':req.protocol)+'://'+req.get('host');
const withPoster=(req,m)=>m.poster?m:{...m,poster:`${posterOrigin(req)}/poster.png?${new URLSearchParams({title:String(m.name||'Video').slice(0,120),tag:'Video'})}`};
const json=(res,data)=>res.set({'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).json(data);
const safe=(fn,fallback)=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(()=>json(res,fallback));
function cfg(req){try{return JSON.parse(atob(req.params.userConfig))||{}}catch{return {}}}
function providerOn(id,c){return id.startsWith(ARCHIVE)?archiveEnabled(c):id.startsWith(COMMONS)&&commonsEnabled(c)}
function directId(id){return typeof id==='string'&&(id.startsWith(ARCHIVE)||id.startsWith(COMMONS))}
function archiveAllowed(x){return x&&!x.is_dark&&x.metadata?.mediatype==='movies'&&licensed(x.metadata.licenseurl)&&!x.metadata['access-restricted-item']}
async function archiveMeta(id){if(!validId(id))return null;const x=await get('https://archive.org/metadata/'+encodeURIComponent(id));return archiveAllowed(x)?x:null}
async function archiveSearch(q){
  const u=new URL('https://archive.org/advancedsearch.php');
  const words=q.split(/\s+/).map(w=>'"'+w+'"').join(' AND ');
  u.searchParams.set('q','mediatype:movies AND licenseurl:http*creativecommons.org* AND ('+words+')');
  for(const f of ['identifier','title','licenseurl'])u.searchParams.append('fl[]',f);
  u.searchParams.set('rows','40');u.searchParams.set('output','json');
  const x=await get(u);
  return (x.response?.docs||[]).filter(d=>validId(d.identifier)&&licensed(d.licenseurl)).map(d=>archiveItem(d.identifier,d.title));
}
function commonsUrl(params){
  const u=new URL('https://commons.wikimedia.org/w/api.php');
  for(const [k,v] of Object.entries({action:'query',format:'json',formatversion:'2',prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'320',iiextmetadatafilter:'LicenseUrl|LicenseShortName|Artist',...params}))u.searchParams.set(k,v);
  return u;
}
function commonsInfo(p){
  const i=p?.imageinfo?.[0];if(!i||!String(i.mime||'').startsWith('video/')||!licensed(i.extmetadata?.LicenseUrl?.value)||!validPage(String(p.pageid)))return null;
  let url;try{url=new URL(i.url);if(url.protocol!=='https:'||url.hostname!=='upload.wikimedia.org')return null}catch{return null}
  const name=plain(String(p.title||'').replace(/^File:/,'').replace(/\.[^.]+$/,'').replace(/_/g,' '));
  const m={id:COMMONS+p.pageid,type:'movie',name:name||String(p.pageid),description:'Wikimedia Commons • '+plain(i.extmetadata?.LicenseShortName?.value)};
  if(i.thumburl&&String(i.thumburl).startsWith('https://upload.wikimedia.org/'))m.poster=i.thumburl;
  return {meta:m,url:url.href};
}
async function commonsSearch(q){
  const x=await get(commonsUrl({generator:'search',gsrnamespace:'6',gsrsearch:'filetype:video '+q,gsrlimit:'25'}));
  return (x.query?.pages||[]).map(commonsInfo).filter(Boolean).map(x=>x.meta);
}
async function commonsMeta(id){
  if(!validPage(id))return null;
  const x=await get(commonsUrl({pageids:id}));
  return commonsInfo(x.query?.pages?.[0]);
}
export async function searchDirect(q,c,providers={archive:archiveSearch,commons:commonsSearch}){
  q=cleanQuery(q);if(!q)return [];
  const tasks=[];
  if(archiveEnabled(c))tasks.push(Promise.resolve().then(()=>providers.archive(q)));
  if(commonsEnabled(c))tasks.push(Promise.resolve().then(()=>providers.commons(q)));
  const results=await Promise.allSettled(tasks);
  const rows=results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value);
  if(archiveEnabled(c)&&demo.name.toLowerCase().includes(q.toLowerCase()))rows.unshift(demo);
  return [...new Map(rows.map(m=>[m.id,m])).values()].slice(0,60);
}
export function addDirectCatalogs(manifest,c){
  if(!archiveEnabled(c)&&!commonsEnabled(c)&&!enabledProviders(c).length)return manifest;
  manifest.resources=[...new Set([...manifest.resources,'catalog','meta'])];
  manifest.idPrefixes=[...new Set([...manifest.idPrefixes,ARCHIVE,COMMONS,PREFIX])];
  if(archiveEnabled(c)||commonsEnabled(c))manifest.catalogs.push({type:'movie',id:'direct-search',name:'Direct Video Search',extra:[{name:'search',isRequired:true}],extraSupported:['search'],extraRequired:['search']});
  if(enabledProviders(c).length){
    const catalog=(id,name,genres)=>({type:'movie',id,name,extra:[{name:'search',isRequired:false},{name:'genre',isRequired:false,options:genres},{name:'skip',isRequired:false}],extraSupported:['search','genre','skip'],extraRequired:[],genres});
    manifest.catalogs.push(catalog('torrent-all-media','Jackettio • All Media',GENRES));
    manifest.catalogs.push(catalog('torrent-all-videos','Jackettio • All Videos',GENRES));
    manifest.catalogs.push(catalog('torrent-keyword-search','Jackettio Torrent Search',GENRES));
    for(const group of CATEGORY_GROUPS)manifest.catalogs.push(catalog('torrent-section-'+group.toLowerCase().replace(/[^a-z0-9]+/g,'-'),'Jackettio • '+group,GENRES.filter(g=>g==='All'||g.startsWith('Source:')||g.startsWith('Quality:')||g.startsWith('Seeders:'))));
  }
  if(archiveEnabled(c))manifest.catalogs.push({type:'movie',id:'direct-demo',name:'Open Video Demo'});
  return manifest;
}
router.get('/catalog/movie/direct-demo.json',(req,res)=>json(res,{metas:archiveEnabled(cfg(req))?[demo]:[]}));
router.get('/catalog/movie/direct-search.json',(req,res)=>json(res,{metas:[]}));
router.get('/catalog/movie/direct-search/:extra.json',safe(async(req,res)=>json(res,{metas:(await searchDirect(new URLSearchParams(req.params.extra).get('search'),cfg(req))).map(m=>withPoster(req,m))}),{metas:[]}));
async function rdStates(c,req){
  if(!rdAvailable(c))return new Map();
  try{return await new RealDebrid({debridApiKey:c.debridApiKey,ip:req.clientIp}).getAccountTorrentStates()}catch{return new Map()}
}
async function keywordPage(req,c,query,filter,skip,group,report){
  const stateJob=rdStates(c,req);
  const filterStates=filter.rd?await stateJob:new Map();
  const providerFilter=group&&!filter.category?{...filter,category:group}:filter;
  const rows=await searchTorrentsPage(query,c,{skip,filter:providerFilter,report,match:r=>(!group||categoryMatches(r,group))&&filterTorrentRows([r],filterStates,filter).length>0});
  const states=await stateJob;
  const ordered=filter.sort==='seeders'?rankAccountRows(rows,states):rows;
  return {rows:ordered,metas:ordered.map(r=>{const m=torrentMeta(r,undefined,posterOrigin(req));return {...m,description:(isBlocked(c,r)?'Previously blocked by Real-Debrid':statusLabel(states.get(r.hash)))+' • '+m.description}})};
}
const sectionId=g=>'torrent-section-'+g.toLowerCase().replace(/[^a-z0-9]+/g,'-');
const catalogPaths=['torrent-all-media','torrent-all-videos','torrent-keyword-search',...CATEGORY_GROUPS.map(sectionId)].flatMap(id=>['/catalog/movie/'+id+'.json','/catalog/movie/'+id+'/:extra.json']);
router.get(catalogPaths,safe(async(req,res)=>{
  const c=cfg(req),extra=new URLSearchParams(req.params.extra||'');
  const group=CATEGORY_GROUPS.find(g=>req.path.startsWith('/catalog/movie/'+sectionId(g)+'.')||req.path.startsWith('/catalog/movie/'+sectionId(g)+'/'));
  const isVideoOnly=req.path.startsWith('/catalog/movie/torrent-all-videos.')||req.path.startsWith('/catalog/movie/torrent-all-videos/');
  const isAll=isVideoOnly||req.path.startsWith('/catalog/movie/torrent-all-media.')||req.path.startsWith('/catalog/movie/torrent-all-media/');
  const {query,filter}=parseSearchFilters(extra.get('search'),extra.get('genre'),{...c,allowEmptyQuery:!!group||isAll});
  if(isAll&&!query&&!extra.get('search'))filter.sort='newest';
  const {metas}=await keywordPage(req,c,query,filter,searchOffset(extra.get('skip')),isVideoOnly?'All Videos':group);
  return json(res,{metas});
},{metas:[]}));
router.get('/advanced-sources.json',(req,res)=>{const c=cfg(req);return json(res,{...createSourceReport(c).result(),categories:categoryDirectory(c)})});
router.get('/advanced-search.json',safe(async(req,res)=>{
  const c=cfg(req);
  const parts=['source','provider','category','tag','quality','seeds','rd','sort'].flatMap(k=>{
    const v=typeof req.query[k]==='string'?req.query[k].replace(/["\\\r\n]/g,' ').slice(0,80).trim():'';
    return v?[k+':"'+v+'"']:[];
  });
  const raw=[String(req.query.q||'').slice(0,120),...parts].join(' ');
  const {query,filter}=parseSearchFilters(raw,null,{...c,allowEmptyQuery:true});
  const skip=searchOffset(req.query.skip);
  const report=createSourceReport(c);
  const {rows,metas}=await keywordPage(req,c,query,filter,skip,undefined,report);
  const sourceReport=report.result(),facets=facetRows(rows);
  return json(res,{metas,facets:{...facets,categories:[...new Map([...categoryDirectory(c),...facets.categories].map(v=>[v.value,v])).values()],sources:[...new Set([...sourceReport.sources,...facets.sources])]},sourceReport,nextSkip:metas.length===100?skip+100:null});
},{metas:[],facets:{sources:[],categories:[],tags:[]},nextSkip:null}));
router.get('/meta/movie/:id.json',safe(async(req,res,next)=>{
  if(req.params.id.startsWith(PREFIX)){const r=decodeResult(req.params.id);return json(res,{meta:resultEnabled(r,cfg(req))?torrentMeta(r,req.params.id,posterOrigin(req)):{}})}

  const id=req.params.id,c=cfg(req);if(!directId(id))return next();if(!providerOn(id,c))return json(res,{meta:{}});
  if(id===demo.id)return json(res,{meta:demo});
  if(id.startsWith(ARCHIVE)){const key=id.slice(ARCHIVE.length),x=await archiveMeta(key);return json(res,{meta:x?archiveItem(key,x.metadata.title):{}})}
  const x=await commonsMeta(id.slice(COMMONS.length));return json(res,{meta:x?.meta?withPoster(req,x.meta):{}});
},{meta:{}}));
const isBlocked=(c,r)=>rdAvailable(c)&&blockedTorrents.has(c.debridApiKey,r?.hash);
function rdAvailable(c){return c.debridId==='realdebrid'&&typeof c.debridApiKey==='string'&&c.debridApiKey.length>0}
const torrentFile=x=>x?.files?.find(f=>!f.private&&/_archive\.torrent$/i.test(f.name)&&Number(f.size)>0&&Number(f.size)<5000000);
router.get('/stream/movie/:id.json',safe(async(req,res,next)=>{
  if(req.params.id.startsWith(PREFIX)){
    const c=cfg(req),r=decodeResult(req.params.id);
    if(!resultEnabled(r,c)||!rdAvailable(c)||categoryGroup(r)==='Audio / Music')return json(res,{streams:[]});
    const origin=(process.env.VERCEL?'https':req.protocol)+'://'+req.get('host');
    if(isBlocked(c,r))return json(res,{streams:[{name:'Real-Debrid • Blocked',title:'Legal restriction (451 / 35)',url:origin+'/videos/rd_blocked.mp4'}]});
    const states=await rdStates(c,req);
    return json(res,{streams:[{name:'Real-Debrid • '+r.source,title:statusLabel(states.get(r.hash))+' • '+torrentMeta(r).description,url:origin+req.baseUrl+'/keyword-play/'+encodeURIComponent(req.params.id)}]});
  }

  const id=req.params.id,c=cfg(req);if(!directId(id))return next();if(!providerOn(id,c))return json(res,{streams:[]});
  if(id===demo.id)return json(res,{streams:[{name:'Blender HTTP',title:'1080p • CC BY',url:demoUrl}]});
  if(id.startsWith(COMMONS)){const x=await commonsMeta(id.slice(COMMONS.length));return json(res,{streams:x?[{name:'Wikimedia HTTP',title:x.meta.name,url:x.url}]:[]})}
  const key=id.slice(ARCHIVE.length),x=await archiveMeta(key);if(!x)return json(res,{streams:[]});
  const streams=(x.files||[]).filter(f=>!f.private&&video(f.name)).sort((a,b)=>Number(b.size)-Number(a.size)).slice(0,8).map(f=>({name:'Internet Archive HTTP',title:f.name,url:archiveFile(key,f.name)}));
  if(rdAvailable(c)&&torrentFile(x)){const origin=(process.env.VERCEL?'https':req.protocol)+'://'+req.get('host');streams.unshift({name:'Real-Debrid',title:'Archive torrent • readiness unknown',url:origin+req.baseUrl+'/direct-play/'+encodeURIComponent(key)})}
  return json(res,{streams});
},{streams:[]}));
router.get('/keyword-play/:id',async(req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  if(req.method!=='GET')return res.status(405).end();
  const c=cfg(req),r=decodeResult(req.params.id);
  const trace=createPlaybackTrace({token:c.debridApiKey,hash:r?.hash});
  res.set('X-Jackettio-Trace',trace.traceId);
  trace.log('start');
  try{
    if(!rdAvailable(c)||!resultEnabled(r,c)||categoryGroup(r)==='Audio / Music'){trace.log('invalid_config');return res.status(403).end()}
    if(isBlocked(c,r)){trace.log('cached_block',{stage:'cached_block'});return playbackFailure(res,{rdReason:'rd_blocked',rdStage:'cached_block'},'keyword-play',trace.traceId)}
    const rd=new RealDebrid({debridApiKey:c.debridApiKey,ip:req.clientIp});
    const url=await rd.resolveVideo({hash:r.hash,budgetMs:7000,trace:trace.log});if(!/^https:\/\//i.test(url))throw Object.assign(new Error('Invalid download URL'),{rdReason:'invalid_download_url',rdStage:'unrestrict'});
    trace.log('redirect',{target:'video',httpStatus:302});
    return res.redirect(302,url);
  }catch(e){trace.log('failure',{error:e,target:'error_clip'});if(rdAvailable(c)&&r)blockedTorrents.remember(c.debridApiKey,r.hash,e);return playbackFailure(res,e,'keyword-play',trace.traceId)}
});
router.get('/direct-play/:id',async(req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  if(req.method!=='GET')return res.status(405).end();
  try{
    const c=cfg(req),key=req.params.id;if(!archiveEnabled(c)||!rdAvailable(c)||!validId(key))return res.status(403).end();
    const x=await archiveMeta(key),t=torrentFile(x);if(!t)return res.status(404).end();
    const r=await fetch(archiveFile(key,t.name),{signal:AbortSignal.timeout(10000)});
    if(!r.ok)return res.status(502).end();
    const b=new Uint8Array(await r.arrayBuffer());if(b.length>5000000)return res.status(413).end();
    const info=await parseTorrent(b);if(!info.infoHash||info.private)return res.status(400).end();
    const rd=new RealDebrid({debridApiKey:c.debridApiKey,ip:req.clientIp});
    const files=await rd.getFilesFromBuffer(b,info.infoHash);
    const f=(files||[]).filter(f=>video(f.name)).sort((a,b)=>b.size-a.size)[0];
    if(!f)return res.redirect(302,'/videos/not_ready.mp4');
    const url=await rd.getDownload(f);if(!/^https:\/\//i.test(url))return res.status(502).end();
    return res.redirect(302,url);
  }catch(e){return playbackFailure(res,e,'direct-play')}
});
export default router;

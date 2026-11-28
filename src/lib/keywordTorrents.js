// Keyword-only provider interface, inspired by Magnetio's Apache-2.0
// scraper provider architecture. Independently implemented for Jackettio.
import {parseStringPromise} from 'xml2js';
import {hitSource,sourceName} from './sourceReport.js';
import {knabenVideo,knabenCategories,nyaaCategories,validNyaaCategory,categoryGroup} from './categoryDirectory.js';
import {normalizeMetadata,videoCategoryId,sortSpec,compareRows} from './torrentMetadata.js';
import {RAW_PAGE_SIZE,collectSearchPage,maxSearchResults} from './searchPagination.js';

export const PREFIX='directtorrent:';
const MAX_RESULTS=60, TTL=120000, MAX_CACHE=100;
const cache=new Map(), inflight=new Map();
const queryText=q=>String(q||'').trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,120);
const count=v=>Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.floor(Number(v)||0)));
export function hashHex(value){
  const s=String(value||'').trim();
  if(/^[a-f0-9]{40}$/i.test(s))return s.toLowerCase();
  if(!/^[a-z2-7]{32}$/i.test(s))return null;
  let bits=0,buf=0,out='';
  for(const ch of s.toUpperCase()){buf=(buf<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){bits-=8;out+=((buf>>>bits)&255).toString(16).padStart(2,'0')}}
  return out.length===40?out:null;
}
const magnetHash=m=>hashHex(String(m||'').match(/(?:\?|&)xt=urn:btih:([a-z0-9]+)/i)?.[1]);
const titleText=s=>String(s||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,220);
export function bytesFrom(s){const m=String(s||'').match(/^\s*([\d.]+)\s*(B|[KMGT]i?B)\s*$/i);return m?count(Number(m[1])*1024**'BKMGT'.indexOf(m[2][0].toUpperCase())):count(s)}
const originName=v=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,32):'';
function originNames(values){return [...new Set((Array.isArray(values)?values:[]).map(originName).filter(Boolean))].slice(0,6)}
function record(hash,title,source,size,seeders,origins=[],metadata={}){
  hash=hashHex(hash);title=titleText(title);origins=originNames(origins);
  metadata=normalizeMetadata(metadata);
  return hash&&title?{hash,title,source,size:count(size),seeders:count(seeders),...(origins.length?{origins}:{}),...(Object.keys(metadata).length?{metadata}:{})}:null
}
export function parseKnaben(data){
  return (Array.isArray(data?.hits)?data.hits:[]).flatMap(h=>{
    // Require an eligible audio/video category; keep unsafe and adult filtering.
    const cats=[].concat(h.categoryId||[]).map(Number).filter(Number.isFinite);
    if(!cats.length||!knabenVideo(cats,h.category))return [];
    if(h.unsafe===true||h.xxx===true)return [];
    const row=record(magnetHash(h.magnetUrl)||h.hash,h.title,'Knaben',h.bytes,h.liveSeeders||h.seeders,[hitSource(h)],{category:h.category,categoryIds:cats,description:h.description,tags:h.tags,date:h.date,peers:h.peers});
    return row?[row]:[];
  });
}
export function parseNyaa(data){
  return (data?.rss?.channel?.[0]?.item||[]).flatMap(h=>{
    const value=k=>h[k]?.[0];
    if(value('nyaa:categoryId')&&!validNyaaCategory(value('nyaa:categoryId')))return [];
    const row=record(value('nyaa:infoHash'),value('title'),'Nyaa',bytesFrom(value('nyaa:size')),value('nyaa:seeders'),['Nyaa'],{category:value('nyaa:category'),nyaaCategory:value('nyaa:categoryId'),date:value('pubDate'),description:value('description'),tags:h['nyaa:tag']});
    return row?[row]:[];
  });
}
async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{'User-Agent':'JackettioKeywordSearch/1.0','Accept':'application/json, application/rss+xml, application/xml',...options.headers},signal:options.signal||AbortSignal.timeout(6500),redirect:'error'});
  if(!r.ok)throw Error('Provider HTTP '+r.status);
  return r;
}
async function knabenBatch(q,from=0,size=RAW_PAGE_SIZE,timeoutMs=6500,filter={}){
  const categories=knabenCategories(filter.category);
  const r=await request('https://api.knaben.org/v1',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(Math.max(1,Math.min(6500,Math.floor(timeoutMs)))),body:JSON.stringify({...(q?{query:q}:{}),search_type:'100%',from,size,...sortSpec(filter.sort),...(categories?{categories}:{}),hide_unsafe:true,hide_xxx:true})});
  const data=await r.json();
  if(!Array.isArray(data?.hits))throw Error('Invalid provider response');
  const total=data.total;
  const more=data.hits.length===size && !(total?.relation==='eq'&&Number(total.value)<=from+size);
  const rows=parseKnaben(data),counts=new Map();
  for(const hit of data.hits){
    const source=hitSource(hit),s=counts.get(source)||{source,returned:0,eligible:0,missingHash:0,excluded:0};
    s.returned++;
    const accepted=parseKnaben({hits:[hit]}).length>0;
    if(accepted)s.eligible++;
    else if(!magnetHash(hit.magnetUrl)&&!hashHex(hit.hash))s.missingHash++;
    else s.excluded++;
    counts.set(source,s);
  }
  return {rows,more,stats:[...counts.values()]};
}
async function knaben(q){return (await knabenBatch(q,0,50)).rows}
async function nyaa(q,timeoutMs=6500,filter={}){
  const results=await Promise.allSettled(nyaaCategories(filter.category).map(async cat=>{
    const url=new URL('https://nyaa.si/');
    for(const [k,v] of Object.entries({page:'rss',q,c:cat,f:'0',s:filter.sort==='newest'?'id':['largest','smallest'].includes(filter.sort)?'size':'seeders',o:filter.sort==='smallest'?'asc':'desc'}))url.searchParams.set(k,v);
    const r=await request(url,{signal:AbortSignal.timeout(Math.max(1,Math.min(6500,Math.floor(timeoutMs))))});
    return parseNyaa(await parseStringPromise(await r.text(),{explicitArray:true}));
  }));
  if(results.length&&results.every(r=>r.status==='rejected'))throw Error('Nyaa unavailable');
  return results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value);
}
export function enabledProviders(c){return [c.directKnaben!==false?'knaben':null,c.directNyaa===true?'nyaa':null].filter(Boolean)}
export function mergeRows(rows,max=MAX_RESULTS,sort='seeders'){
  const byHash=new Map();
  for(const r of rows){
    if(!r)continue;
    const previous=byHash.get(r.hash);
    if(!previous){byHash.set(r.hash,r);continue}
    const best=r.seeders>previous.seeders?r:previous;
    const other=best===r?previous:r;
    const origins=originNames([...(best.origins||[]),...(other.origins||[])]);
    byHash.set(r.hash,{...best,...(origins.length?{origins}:{})});
  }
  return [...byHash.values()].sort((a,b)=>compareRows(a,b,sort)).slice(0,max);
}
export async function searchTorrentsByText(q,c,providers={knaben,nyaa}){
  q=queryText(q);const ids=enabledProviders(c);if(!q||!ids.length)return [];
  // Shared bounded cache stores only public search metadata, never user configuration.
  const key=JSON.stringify([q.toLowerCase(),ids]),useCache=providers.knaben===knaben&&providers.nyaa===nyaa;
  if(useCache){const hit=cache.get(key);if(hit&&hit.expires>Date.now())return hit.rows;if(inflight.has(key))return inflight.get(key)}
  const job=(async()=>{
    const settled=await Promise.allSettled(ids.map(id=>Promise.resolve().then(()=>providers[id](q))));
    const rows=mergeRows(settled.filter(r=>r.status==='fulfilled').flatMap(r=>r.value));
    if(useCache&&rows.length){cache.delete(key);cache.set(key,{rows,expires:Date.now()+TTL});while(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value)}
    return rows;
  })();
  if(useCache&&inflight.size<100)inflight.set(key,job);
  try{return await job}finally{if(inflight.get(key)===job)inflight.delete(key)}
}
// Cache individual provider batches, not user account state or credentials.
const batchCache=new Map(),batchInflight=new Map();
const BATCH_TTL=120000, MAX_BATCH_CACHE=64;
async function cachedBatch(key,loader){
  const hit=batchCache.get(key);
  if(hit&&hit.expires>Date.now())return hit.value;
  if(batchInflight.has(key))return batchInflight.get(key);
  const job=Promise.resolve().then(loader).then(value=>{
    batchCache.delete(key);batchCache.set(key,{value,expires:Date.now()+BATCH_TTL});
    while(batchCache.size>MAX_BATCH_CACHE)batchCache.delete(batchCache.keys().next().value);
    return value;
  });
  if(batchInflight.size<64)batchInflight.set(key,job);
  try{return await job}finally{if(batchInflight.get(key)===job)batchInflight.delete(key)}
}
export async function searchTorrentsPage(q,c,{skip=0,match=()=>true,filter={},providers={knaben:knabenBatch,nyaa},budgetMs=7200,report}={}){
  q=queryText(q);const ids=enabledProviders(c).filter(id=>(!/^knaben(?:label)?:/.test(filter.category||'')||id==='knaben')&&(!String(filter.category||'').startsWith('nyaa:')||id==='nyaa')&&(!filter.provider||filter.provider.toLowerCase()===id));if(!ids.length)return [];
  const useCache=providers.knaben===knabenBatch&&providers.nyaa===nyaa;
  const load=(id,offset,fn)=>useCache?cachedBatch(JSON.stringify([id,q,offset,filter.category||'',filter.sort||'seeders']),fn):fn();
  return collectSearchPage({skip,limit:maxSearchResults(c),match,budgetMs,mergeBatch:rows=>mergeRows(rows,RAW_PAGE_SIZE+500,filter.sort),loadBatch:async(offset,left)=>{
    const tasks=[];
    if(ids.includes('knaben'))tasks.push(load('knaben',offset,()=>providers.knaben(q,offset,RAW_PAGE_SIZE,left,filter)).then(x=>{report?.note('knaben','ok',x.stats||[]);return {id:'knaben',...x}},e=>{report?.note('knaben','error');throw e}));
    // RSS is a single feed; do not invent upstream pagination.
    if(offset===0&&ids.includes('nyaa'))tasks.push(load('nyaa',0,()=>providers.nyaa(q,left,filter)).then(rows=>{report?.note('nyaa','ok',[{source:'Nyaa',returned:rows.length,eligible:rows.length}]);return {id:'nyaa',rows,more:false}},e=>{report?.note('nyaa','error');throw e}));
    const results=(await Promise.allSettled(tasks)).filter(x=>x.status==='fulfilled').map(x=>x.value);
    return {rows:results.flatMap(x=>x.rows),more:results.some(x=>x.id==='knaben'&&x.more)};
  }});
}
export function encodeResult(r){
  const fields=[r.title,r.source,r.size,r.seeders,r.origins||[]];
  if(r.metadata){const m=normalizeMetadata(r.metadata);fields.push(m);
    while(Buffer.from(JSON.stringify(fields)).toString('base64url').length>2000){
      if(m.description){delete m.description;continue}
      if(m.tags?.length){m.tags.pop();continue}
      fields.pop();break;
    }
  }
  return PREFIX+r.hash+':'+Buffer.from(JSON.stringify(fields)).toString('base64url');
}
export function decodeResult(id){
  const m=/^directtorrent:([a-f0-9]{40}):([A-Za-z0-9_-]{1,2000})$/.exec(id||'');
  if(!m)return null;
  try{const [title,source,size,seeders,origins,metadata]=JSON.parse(Buffer.from(m[2],'base64url').toString('utf8'));if(!['Knaben','Nyaa'].includes(source))return null;return record(m[1],title,source,size,seeders,origins,metadata)}catch{return null}
}
export function resultEnabled(r,c){return r&&enabledProviders(c).includes(r.source.toLowerCase())}
export function torrentMeta(r,id=encodeResult(r),origin=''){
  const size=r.size?(r.size>=1024**3?(r.size/1024**3).toFixed(2)+' GB':(r.size/1024**2).toFixed(1)+' MB'):'Unknown size';
  const quality=r.title.match(/\b(2160p|1080p|720p|480p|4k|8k)\b/i)?.[0]||'';
  const origins=originNames(r.origins);
  const original=origins[0]||(r.source==='Nyaa'?'Nyaa':'Unknown');
  const originLabel='Source: '+original+(origins.length>1?' +'+(origins.length-1):'');
  const via='via '+r.source;
  const poster=origin?`${origin}/poster.png?${new URLSearchParams({title:r.title.replace(/[._]+/g,' ').slice(0,120),tag:[[quality||'Quality unknown',size].join(' • '),'Seeders: '+r.seeders,originLabel.slice(0,32),via].join('\n')})}`:null;
  const m=r.metadata||{};
  return {id,type:'movie',name:r.title,posterShape:'poster',...(m.category||m.tags?.length?{genres:[m.category,...(m.tags||[])].filter(Boolean)}:{}),...(m.date?{releaseInfo:m.date.slice(0,10)}:{}),...(poster?{poster,background:poster}:{}),description:[categoryGroup(r)==='Audio / Music'?'Audio metadata • playback not supported by the current video resolver':'',m.description,m.category&&'Category: '+m.category,m.tags?.length&&'Tags: '+m.tags.join(', '),`Source: ${origins.length?origins.join(', '):original}`,via,quality,size,r.seeders+' seeders'].filter(Boolean).join(' • ')};
}

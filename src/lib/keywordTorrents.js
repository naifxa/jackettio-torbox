// Keyword-only provider interface, inspired by Magnetio's Apache-2.0
// scraper provider architecture. Independently implemented for Jackettio.
import {parseStringPromise} from 'xml2js';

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
function record(hash,title,source,size,seeders,origins=[]){
  hash=hashHex(hash);title=titleText(title);origins=originNames(origins);
  return hash&&title?{hash,title,source,size:count(size),seeders:count(seeders),...(origins.length?{origins}:{})}:null
}
export function parseKnaben(data){
  return (Array.isArray(data?.hits)?data.hits:[]).flatMap(h=>{
    // Require an explicit video category when supplied; no adult or software categories.
    const cats=[].concat(h.categoryId||[]).map(Number).filter(Number.isFinite);
    if(!cats.length||!cats.some(n=>Math.floor(n/1000000)===2||Math.floor(n/1000000)===5||(n>=100000&&n<200000)))return [];
    if(h.unsafe===true||h.xxx===true)return [];
    const row=record(magnetHash(h.magnetUrl)||h.hash,h.title,'Knaben',h.bytes,h.liveSeeders||h.seeders,[h.tracker||h.cachedOrigin||h.trackerId]);
    return row?[row]:[];
  });
}
export function parseNyaa(data){
  return (data?.rss?.channel?.[0]?.item||[]).flatMap(h=>{
    const value=k=>h[k]?.[0];
    const row=record(value('nyaa:infoHash'),value('title'),'Nyaa',bytesFrom(value('nyaa:size')),value('nyaa:seeders'),['Nyaa']);
    return row?[row]:[];
  });
}
async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{'User-Agent':'JackettioKeywordSearch/1.0','Accept':'application/json, application/rss+xml, application/xml',...options.headers},signal:AbortSignal.timeout(6500),redirect:'error'});
  if(!r.ok)throw Error('Provider HTTP '+r.status);
  return r;
}
async function knaben(q){
  const r=await request('https://api.knaben.org/v1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q,search_type:'100%',size:50,order_by:'seeders',order_direction:'desc',hide_unsafe:true})});
  return parseKnaben(await r.json());
}
async function nyaa(q){
  const url=new URL('https://nyaa.si/');
  for(const [k,v] of Object.entries({page:'rss',q,c:'1_0',f:'0',s:'seeders',o:'desc'}))url.searchParams.set(k,v);
  const r=await request(url);
  return parseNyaa(await parseStringPromise(await r.text(),{explicitArray:true}));
}
export function enabledProviders(c){return [c.directKnaben!==false?'knaben':null,c.directNyaa===true?'nyaa':null].filter(Boolean)}
export function mergeRows(rows){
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
  return [...byHash.values()].sort((a,b)=>b.seeders-a.seeders||a.title.localeCompare(b.title)).slice(0,MAX_RESULTS);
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
export function encodeResult(r){
  return PREFIX+r.hash+':'+Buffer.from(JSON.stringify([r.title,r.source,r.size,r.seeders,r.origins||[]])).toString('base64url');
}
export function decodeResult(id){
  const m=/^directtorrent:([a-f0-9]{40}):([A-Za-z0-9_-]{1,2000})$/.exec(id||'');
  if(!m)return null;
  try{const [title,source,size,seeders,origins]=JSON.parse(Buffer.from(m[2],'base64url').toString('utf8'));if(!['Knaben','Nyaa'].includes(source))return null;return record(m[1],title,source,size,seeders,origins)}catch{return null}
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
  return {id,type:'movie',name:r.title,posterShape:'poster',...(poster?{poster,background:poster}:{}),description:[`Source: ${origins.length?origins.join(', '):original}`,via,quality,size,r.seeders+' seeders'].filter(Boolean).join(' • ')};
}

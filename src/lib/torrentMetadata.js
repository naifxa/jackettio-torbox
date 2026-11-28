const clean=(v,n)=>typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
export const videoCategoryId=n=>Number.isSafeInteger(n)&&((n>=2000000&&n<3000000)||(n>=5000000&&n<6000000)||(n>=100000&&n<200000));
export function normalizeMetadata(m={}){
  if(!m||typeof m!=='object')return {};
  const category=clean(m.category,90),description=clean(m.description,250);
  const categoryIds=[...new Set((Array.isArray(m.categoryIds)?m.categoryIds:[]).map(Number).filter(videoCategoryId))].slice(0,5);
  const tags=[...new Set((Array.isArray(m.tags)?m.tags:[]).map(v=>clean(v,32)).filter(Boolean))].slice(0,4);
  const nyaaCategory=/^1_[0-4]$/.test(m.nyaaCategory||'')?m.nyaaCategory:'';
  const d=typeof m.date==='string'?Date.parse(m.date):NaN;
  const date=Number.isFinite(d)?new Date(d).toISOString():'';
  return {...(category?{category}:{}),...(categoryIds.length?{categoryIds}:{}),...(nyaaCategory?{nyaaCategory}:{}),...(tags.length?{tags}:{}),...(description?{description}:{}),...(date?{date}:{}),...(Number.isSafeInteger(m.peers)&&m.peers>=0?{peers:m.peers}:{})};
}
export function categoryGroup(r){
  const c=(r.metadata?.category||'').toLowerCase();
  if(/documentar/.test(c))return 'Documentary';
  if(r.source==='Nyaa'||/\banime\b/.test(c))return 'Anime';
  if(/\bmovies?\b|\bfilms?\b/.test(c))return 'Movies';
  if(/\btv\b|television/.test(c))return 'TV';
  return 'Other Videos';
}
export function categoryValue(r){
  const m=r.metadata||{};
  if(r.source==='Nyaa'&&m.nyaaCategory)return 'nyaa:'+m.nyaaCategory;
  if(r.source==='Knaben'&&m.categoryIds?.length)return 'knaben:'+Math.max(...m.categoryIds);
  return m.category?'label:'+m.category:'';
}
export function facetRows(rows){
  const categories=new Map(),sources=new Set(),tags=new Set();
  for(const r of rows){for(const s of r.origins||[])sources.add(s);const v=categoryValue(r);if(v&&r.metadata?.category)categories.set(v,r.metadata.category);for(const t of r.metadata?.tags||[])tags.add(t)}
  return {sources:[...sources].sort(),categories:[...categories].map(([value,label])=>({value,label})),tags:[...tags].sort()};
}
export const sortSpec=s=>s==='newest'?{order_by:'date',order_direction:'desc'}:s==='largest'?{order_by:'bytes',order_direction:'desc'}:s==='smallest'?{order_by:'bytes',order_direction:'asc'}:{order_by:'seeders',order_direction:'desc'};
export function compareRows(a,b,s){return (s==='newest'?(Date.parse(b.metadata?.date||'')||0)-(Date.parse(a.metadata?.date||'')||0):s==='largest'?b.size-a.size:s==='smallest'?a.size-b.size:b.seeders-a.seeders)||a.title.localeCompare(b.title)||a.hash.localeCompare(b.hash)}

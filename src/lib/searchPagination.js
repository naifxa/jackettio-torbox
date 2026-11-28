// Stable prefix pagination: append batches in provider order; do not re-sort
// already emitted pages when a new batch is fetched.
export const PAGE_SIZE=100, RAW_PAGE_SIZE=300, MAX_SCAN=3000;
export function maxSearchResults(c={}){
  const n=Number(c.directMaxResults);
  return [100,300,500,1000].includes(n)?n:500;
}
export function searchOffset(value){
  const s=String(value??'0');
  return /^\d{1,4}$/.test(s)?Number(s):0;
}
export async function collectSearchPage({skip=0,limit=500,loadBatch,match=()=>true,mergeBatch,budgetMs=7200,clock=Date.now}){
  if(skip>=limit)return [];
  const target=Math.min(skip+PAGE_SIZE,limit);
  const deadline=clock()+budgetMs;
  const seen=new Set(),matched=[];
  for(let offset=0;offset<MAX_SCAN;offset+=RAW_PAGE_SIZE){
    const left=deadline-clock();if(left<=100)break;
    let batch;
    try{batch=await loadBatch(offset,left)}catch{break}
    if(!batch)break;
    // Deduplicate by canonical hash before applying the requested filter.
    // Merge duplicates within each batch; later batches cannot reorder older cards.
    for(const r of mergeBatch(batch.rows||[])){
      if(seen.has(r.hash))continue;
      seen.add(r.hash);
      if(match(r))matched.push(r);
    }
    if(matched.length>=target||!batch.more)break;
  }
  return matched.slice(skip,target);
}

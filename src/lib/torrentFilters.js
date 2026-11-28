// Filters apply to the provider result set, not the entire remote index.
export const GENRES=['All','Source: The Pirate Bay','Source: 1337x','Source: RuTracker','Source: YTS','Source: EZTV','Source: Nyaa','Source: Unknown','Provider: Knaben','Provider: Nyaa','Quality: 4K','Quality: 1080p','Quality: 720p','Seeders: 10+','Seeders: 50+','Seeders: 100+','RD: Ready','RD: Pending'];
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={tpb:'thepiratebay',piratebay:'thepiratebay',rutrackerorg:'rutracker',ytsmx:'yts',nyaasi:'nyaa','2160p':'4k',uhd:'4k'};
const canonical=s=>aliases[norm(s)]||norm(s);
const qualityOf=r=>canonical(String(r.title||'').match(/\b(?:2160p|1080p|720p|480p|4k|8k)\b/i)?.[0]);
export function parseSearchFilters(raw,genre,config={}){
  const filter={source:'',provider:'',quality:'',seeds:0,rd:''};
  function set(k,v){
    const key=k.toLowerCase(),val=String(v||'').trim().slice(0,80);
    if(key==='seeds'||key==='seeders'){if(/^\d+\+?$/.test(val))filter.seeds=Math.min(100000,parseInt(val,10));return}
    if(key==='rd'){if(['ready','pending','unknown'].includes(val.toLowerCase()))filter.rd=val.toLowerCase();return}
    if(['source','provider','quality'].includes(key))filter[key]=val;
  }
  if(typeof genre==='string'&&GENRES.includes(genre)&&genre.includes(':')){const i=genre.indexOf(':');set(genre.slice(0,i),genre.slice(i+1))}
  const query=String(raw||'').slice(0,320).replace(/(?:^|\s)(source|provider|quality|seeds|seeders|rd):(?:"([^"]{1,80})"|([^\s]{1,80}))/gi,(_,k,quoted,plain)=>{set(k,quoted||plain);return ' '}).replace(/\s+/g,' ').trim().slice(0,120);
  return {query:query||String(config.directBrowseQuery||'Big Buck Bunny').trim().slice(0,120)||'Big Buck Bunny',filter};
}
export function filterTorrentRows(rows,states,filter){
  return rows.filter(r=>{
    const origins=Array.isArray(r.origins)&&r.origins.length?r.origins:r.source==='Nyaa'?['Nyaa']:['Unknown'];
    if(filter.source&&!origins.some(x=>canonical(x)===canonical(filter.source)))return false;
    if(filter.provider&&canonical(r.source)!==canonical(filter.provider))return false;
    if(filter.quality&&qualityOf(r)!==canonical(filter.quality))return false;
    if(filter.seeds&&Number(r.seeders)<filter.seeds)return false;
    if(filter.rd&&(states.get(r.hash)?.status||'unknown')!==filter.rd)return false;
    return true;
  });
}

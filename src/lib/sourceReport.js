// Source labels documented on Knaben's RSS configuration page; these are not
// claims of current reachability or a complete tracker inventory.
export const KNABEN_SOURCES=['1337x','EZTV','Nyaa','RuTracker','The Pirate Bay','Tokyo Toshokan','YTS'];
const key=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={thepiratebayproxy:'The Pirate Bay',piratebay:'The Pirate Bay',tpb:'The Pirate Bay',rutrackerorg:'RuTracker',nyaasi:'Nyaa',ytsmx:'YTS',ytsag:'YTS',tokyotoshokan:'Tokyo Toshokan'};
export function sourceName(v){
  if(typeof v!=='string')return '';
  const s=v.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,40);
  return aliases[key(s)]||KNABEN_SOURCES.find(n=>key(n)===key(s))||s;
}
export function hitSource(h){return sourceName(h?.tracker)||sourceName(h?.trackerId)||sourceName(h?.cachedOrigin)||'Unknown'}
export function createSourceReport(c){
  const providers={};
  const sourceCounts=new Map();
  function note(id,outcome,stats=[]){
    const p=providers[id]||(providers[id]={attempts:0,success:0,failures:0,returned:0,eligible:0});
    p.attempts++;if(outcome==='ok')p.success++;else p.failures++;
    for(const s of stats){
      if(!s||typeof s.source!=='string')continue;
      const source=sourceName(s.source)||'Unknown',k=id+':'+source;
      const a=sourceCounts.get(k)||{provider:id,source,returned:0,eligible:0,missingHash:0,excluded:0};
      for(const n of ['returned','eligible','missingHash','excluded']){const x=s[n];if(Number.isSafeInteger(x)&&x>=0)a[n]+=x}
      p.returned+=Number.isSafeInteger(s.returned)?s.returned:0;
      p.eligible+=Number.isSafeInteger(s.eligible)?s.eligible:0;
      sourceCounts.set(k,a);
    }
  }
  function result(){
    const names=[...(c.directKnaben!==false?KNABEN_SOURCES:[]),...(c.directNyaa===true?['Nyaa']:[]),...[...sourceCounts.values()].map(s=>s.source)];
    return {sources:[...new Set(names)].sort(),providers:['knaben','nyaa'].map(id=>{
      const enabled=id==='knaben'?c.directKnaben!==false:c.directNyaa===true,p=providers[id];
      return {id,enabled,status:!enabled?'disabled':!p?'not_requested':p.success?(p.failures?'partial':'responded'):'error',...(p||{})}
    }),counts:[...sourceCounts.values()].sort((a,b)=>b.returned-a.returned||a.source.localeCompare(b.source))};
  }
  return {note,result};
}

// Video category labels documented by Knaben RSS and Nyaa category mappings.
// Exact Knaben subcategory IDs are learned from responses, not guessed.
const catKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const tree={TV:['HD','SD','UHD','Documentary','Foreign','Sport','Cartoon','Other'],Movies:['HD','SD','UHD','DVD','Foreign','Bollywood','3D','Other'],Anime:['Subbed','Dubbed','Dual audio','Raw','Music Video','non-english translated'],Audio:['Video']};
const nyaaTree={'1_0':'Anime','1_1':'Anime - Anime Music Video','1_2':'Anime - English-translated','1_3':'Anime - Non-English-translated','1_4':'Anime - Raw','4_0':'Live Action','4_1':'Live Action - English-translated','4_2':'Live Action - Idol/Promotional Video','4_3':'Live Action - Non-English-translated','4_4':'Live Action - Raw'};
export const CATEGORY_GROUPS=['Movies','TV','Anime','Documentary','Sports','Cartoons','Music Videos','Live Action','Other Videos'];
const roots={TV:2000000,Movies:3000000,Anime:6000000,Audio:1000000};
export const validNyaaCategory=v=>/^[14]_[0-4]$/.test(v||'');
export const videoCategoryId=n=>Number.isSafeInteger(n)&&[2,3,6].includes(Math.floor(n/1000000));
export function knabenVideo(ids,label=''){
  const l=catKey(label);
  if(ids.some(n=>Math.floor(n/1000000)===5)||/^(xxx|adult)/.test(l))return false;
  if(/^anime/.test(l)&&(/literature|manga|books/.test(l)||(/music/.test(l)&&!/musicvideo/.test(l))))return false;
  return ids.some(videoCategoryId)||(ids.some(n=>Math.floor(n/1000000)===1)&&l==='audiovideo');
}
export function categoryDirectory(c={}){
  return [...(c.directKnaben!==false?Object.entries(tree).flatMap(([parent,children])=>children.map(child=>({value:'knabenlabel:'+parent+' / '+child,label:'Knaben • '+parent+' / '+child}))):[]),...(c.directNyaa===true?Object.entries(nyaaTree).map(([id,label])=>({value:'nyaa:'+id,label:'Nyaa • '+label})):[])];
}
export function nativeLabel(r){const m=r.metadata||{};return m.category||(r.source==='Nyaa'?nyaaTree[m.nyaaCategory]:'')||''}
export function categoryGroup(r){
  const l=catKey(nativeLabel(r)),ids=r.metadata?.categoryIds||[];
  if(/documentar/.test(l))return 'Documentary';
  if(/sport/.test(l))return 'Sports';
  if(/cartoon/.test(l))return 'Cartoons';
  if(/musicvideo/.test(l)||l==='audiovideo')return 'Music Videos';
  if(/^liveaction/.test(l)||r.metadata?.nyaaCategory?.startsWith('4_'))return 'Live Action';
  if(r.source==='Nyaa'||/^anime/.test(l)||ids.some(n=>Math.floor(n/1000000)===6))return 'Anime';
  if(/^movies|^films/.test(l)||ids.some(n=>Math.floor(n/1000000)===3))return 'Movies';
  if(/^tv|^television/.test(l)||ids.some(n=>Math.floor(n/1000000)===2))return 'TV';
  return 'Other Videos';
}
export function categoryMatches(r,selection){
  if(!selection||['allvideos','allcategories'].includes(catKey(selection)))return true;
  const m=r.metadata||{},s=String(selection),l=catKey(nativeLabel(r)),group=categoryGroup(r);
  if(s.startsWith('knaben:'))return r.source==='Knaben'&&m.categoryIds?.includes(Number(s.slice(7)))===true;
  if(s.startsWith('knabenlabel:'))return r.source==='Knaben'&&l===catKey(s.slice(12));
  if(s.startsWith('nyaa:')){const id=s.slice(5);return r.source==='Nyaa'&&(id.endsWith('_0')?m.nyaaCategory?.startsWith(id[0]+'_'):m.nyaaCategory===id)}
  if(s.startsWith('label:'))return l===catKey(s.slice(6));
  if(catKey(s)==='tv')return group==='TV'||['Documentary','Sports','Cartoons'].includes(group)&&(/^tv/.test(l)||(m.categoryIds||[]).some(n=>Math.floor(n/1000000)===2));
  if(catKey(s)==='anime')return group==='Anime'||(group==='Music Videos'&&(/^anime/.test(l)||m.nyaaCategory?.startsWith('1_')));
  return catKey(group)===catKey(s)||l===catKey(s);
}
export function knabenCategories(selection){
  const s=String(selection||'');
  if(s.startsWith('knaben:')&&videoCategoryId(Number(s.slice(7))))return [Number(s.slice(7))];
  if(s.startsWith('knabenlabel:')){const parent=s.slice(12).split(' / ')[0];if(roots[parent])return [roots[parent]]}
  return ({movies:[3000000],tv:[2000000],documentary:[2000000],sports:[2000000],cartoons:[2000000],anime:[6000000],musicvideos:[1000000,6000000]}[catKey(s)])||[2000000,3000000,6000000,1000000];
}
export function nyaaCategories(selection){
  const s=String(selection||'');
  if(s.startsWith('nyaa:')&&validNyaaCategory(s.slice(5)))return [s.slice(5)];
  if(catKey(s)==='anime')return ['1_0'];
  if(catKey(s)==='liveaction')return ['4_0'];
  if(catKey(s)==='musicvideos')return ['1_1'];
  if(['movies','tv','documentary','sports','cartoons'].includes(catKey(s)))return [];
  return ['1_0','4_0'];
}

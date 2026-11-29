// Video category labels documented by Knaben RSS and Nyaa category mappings.
// Exact Knaben subcategory IDs are learned from responses, not guessed.
const catKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const tree={TV:['HD','SD','UHD','Documentary','Foreign','Sport','Cartoon','Other'],Movies:['HD','SD','UHD','DVD','Foreign','Bollywood','3D','Other'],Anime:['Subbed','Dubbed','Dual audio','Raw','Music Video','non-english translated','Music'],Audio:['MP3','Lossless','Audiobook','Video','Radio','Other']};
const nyaaTree={'1_0':'Anime','1_1':'Anime - Anime Music Video','1_2':'Anime - English-translated','1_3':'Anime - Non-English-translated','1_4':'Anime - Raw','2_0':'Audio','2_1':'Audio - Lossless','2_2':'Audio - Lossy','4_0':'Live Action','4_1':'Live Action - English-translated','4_2':'Live Action - Idol/Promotional Video','4_3':'Live Action - Non-English-translated','4_4':'Live Action - Raw'};
// Test catalog uses an existing supported Knaben category (Movies).
export const TEST_SECTION={name:'Test',categoryId:5000000};
export const CATEGORY_GROUPS=['Movies','TV','Anime','Documentary','Sports','Cartoons','Music Videos','mp3','Live Action','Other Videos',TEST_SECTION.name];
const roots={TV:2000000,Movies:3000000,Anime:6000000,Audio:1000000};
export const validNyaaCategory=v=>(/^[14]_[0-4]$/.test(v||'')||/^2_[0-2]$/.test(v||''));
export const videoCategoryId=n=>Number.isSafeInteger(n)&&[1,2,3,4,5,6].includes(Math.floor(n/1000000));
export function knabenVideo(ids,label=''){
  const l=catKey(label);
  if(/^anime/.test(l)&&/literature|manga|books/.test(l))return false;
  return ids.some(videoCategoryId);
}
export function categoryDirectory(c={}){
  return [...(c.directKnaben!==false?[{value:TEST_SECTION.name,label:TEST_SECTION.name}]:[]),...(c.directKnaben!==false?Object.entries(tree).flatMap(([parent,children])=>children.map(child=>({value:'knabenlabel:'+parent+' / '+child,label:'Knaben • '+parent+' / '+child}))):[]),...(c.directNyaa===true?Object.entries(nyaaTree).map(([id,label])=>({value:'nyaa:'+id,label:'Nyaa • '+label})):[])];
}
export function nativeLabel(r){const m=r.metadata||{};return m.category||(r.source==='Nyaa'?nyaaTree[m.nyaaCategory]:'')||''}
export function categoryGroup(r){
  const l=catKey(nativeLabel(r)),ids=r.metadata?.categoryIds||[];
  if(/documentar/.test(l))return 'Documentary';
  if(/sport/.test(l))return 'Sports';
  if(/cartoon/.test(l))return 'Cartoons';
  if(/musicvideo/.test(l)||l==='audiovideo')return 'Music Videos';
  if(/^audio/.test(l)||/^animemusic/.test(l)||r.metadata?.nyaaCategory?.startsWith('2_')||ids.some(n=>Math.floor(n/1000000)===1))return 'Audio / Music';
  if(/^liveaction/.test(l)||r.metadata?.nyaaCategory?.startsWith('4_'))return 'Live Action';
  if(r.source==='Nyaa'||/^anime/.test(l)||ids.some(n=>Math.floor(n/1000000)===6))return 'Anime';
  if(/^movies|^films/.test(l)||ids.some(n=>Math.floor(n/1000000)===3))return 'Movies';
  if(/^tv|^television/.test(l)||ids.some(n=>Math.floor(n/1000000)===2))return 'TV';
  return 'Other Videos';
}
export function categoryMatches(r,selection){
  if(!selection||['allmedia','allcategories'].includes(catKey(selection)))return true;
  if(catKey(selection)==='allvideos')return categoryGroup(r)!=='Audio / Music';
  const m=r.metadata||{},s=String(selection),l=catKey(nativeLabel(r)),group=categoryGroup(r);
  if(catKey(s)===catKey(TEST_SECTION.name))return categoryMatches(r,'knaben:'+TEST_SECTION.categoryId);
  if(s.startsWith('knaben:'))return r.source==='Knaben'&&m.categoryIds?.includes(Number(s.slice(7)))===true;
  if(s.startsWith('knabenlabel:')){const wanted=s.slice(12).split(/\s*\/\s*/).map(catKey),actual=nativeLabel(r).split(/\s*\/\s*/).map(catKey);return r.source==='Knaben'&&wanted.every((v,i)=>v===actual[i])}
  if(s.startsWith('nyaa:')){const id=s.slice(5);return r.source==='Nyaa'&&(id.endsWith('_0')?m.nyaaCategory?.startsWith(id[0]+'_'):m.nyaaCategory===id)}
  if(s.startsWith('label:'))return l===catKey(s.slice(6));
  if(catKey(s)==='othervideos')return group==='Other Videos'||(r.source==='Knaben'&&['tvother','moviesother'].includes(l));
  if(catKey(s)==='tv')return group==='TV'||['Documentary','Sports','Cartoons'].includes(group)&&(/^tv/.test(l)||(m.categoryIds||[]).some(n=>Math.floor(n/1000000)===2));
  if(catKey(s)==='anime')return group==='Anime'||(group==='Music Videos'&&(/^anime/.test(l)||m.nyaaCategory?.startsWith('1_')));
  return catKey(group)===catKey(s)||l===catKey(s);
}
export function knabenCategories(selection){
  const s=String(selection||'');
  if(catKey(s)===catKey(TEST_SECTION.name))return knabenCategories('knaben:'+TEST_SECTION.categoryId);
  if(s.startsWith('knaben:')&&videoCategoryId(Number(s.slice(7))))return [Number(s.slice(7))];
  if(s.startsWith('knabenlabel:')){const parent=s.slice(12).split(' / ')[0];if(roots[parent])return [roots[parent]]}
  return ({movies:[3000000],tv:[2000000],documentary:[2000000],sports:[2000000],cartoons:[2000000],anime:[6000000],musicvideos:[1000000,6000000],audiomusic:[1000000,6000000]}[catKey(s)])||[2000000,3000000,6000000,1000000];
}
export function nyaaCategories(selection){
  const s=String(selection||'');
  if(catKey(s)===catKey(TEST_SECTION.name))return [];
  if(s.startsWith('nyaa:')&&validNyaaCategory(s.slice(5)))return [s.slice(5)];
  if(catKey(s)==='anime')return ['1_0'];
  if(catKey(s)==='liveaction')return ['4_0'];
  if(catKey(s)==='musicvideos')return ['1_1'];
  if(catKey(s)==='audiomusic')return ['2_0'];
  if(catKey(s)==='allvideos')return ['1_0','4_0'];
  if(['movies','tv','documentary','sports','cartoons'].includes(catKey(s)))return [];
  return ['1_0','2_0','4_0'];
}

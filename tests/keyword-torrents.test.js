import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hashHex,parseKnaben,parseNyaa,searchTorrentsByText,encodeResult,decodeResult,bytesFrom,torrentMeta} from '../src/lib/keywordTorrents.js';
const h='a'.repeat(40),h2='b'.repeat(40);
test('canonical hash and size',()=>{assert.equal(hashHex('A'.repeat(32)),'0'.repeat(40));assert.equal(hashHex('bad'),null);assert.equal(bytesFrom('1.5 GiB'),1610612736)});
test('Knaben selects video and normalizes hashes',()=>{const rows=parseKnaben({hits:[{hash:h.toUpperCase(),title:'Open Movie',categoryId:[2000000],bytes:1024,seeders:9},{hash:h2,title:'Software',categoryId:[4000000]}]});assert.equal(rows.length,1);assert.equal(rows[0].hash,h)});
test('RSS size and fields',()=>{const rows=parseNyaa({rss:{channel:[{item:[{title:['Open Animation'],'nyaa:infoHash':[h],'nyaa:size':['2 GiB'],'nyaa:seeders':['7']}]}]}});assert.equal(rows[0].size,2147483648);assert.equal(rows[0].seeders,7)});
test('raw keyword, parallel results, deduplication and highest seed count',async()=>{const row={hash:h,title:'Open Movie',source:'Knaben',size:1,seeders:2};let observed;const rows=await searchTorrentsByText('Open Movie', {directNyaa:true},{knaben:async q=>{observed=q;return [row]},nyaa:async()=>[{...row,source:'Nyaa',seeders:9}]});assert.equal(observed,'Open Movie');assert.equal(rows.length,1);assert.equal(rows[0].seeders,9);assert.deepEqual(decodeResult(encodeResult(row)),row)});
test('provider failure isolated and opt-out respected',async()=>{const row={hash:h,title:'Open Movie',source:'Nyaa',size:1,seeders:2};assert.deepEqual(await searchTorrentsByText('Open Movie',{directNyaa:true},{knaben:async()=>{throw Error('offline')},nyaa:async()=>[row]}),[row]);assert.deepEqual(await searchTorrentsByText('Open Movie',{directKnaben:false},{knaben:async()=>{throw Error('must not call')}}),[])});

test('torrent poster URL uses public root and encodes title without user configuration',()=>{const row={hash:h,title:'Open.Movie & Nature 1080p',source:'Knaben',size:1,seeders:2};const meta=torrentMeta(row,undefined,'https://example.test');const u=new URL(meta.poster);assert.equal(u.pathname,'/poster.png');assert.equal(u.searchParams.get('title'),'Open Movie & Nature 1080p');assert.equal(u.searchParams.get('tag'),'1080p • 0.0 MB\nSeeders: 2\nSource: Unknown\nvia Knaben');assert.equal(meta.background,meta.poster)});

test('original source is preserved, distinct from the search provider',()=>{
  const row=parseKnaben({hits:[{hash:h,title:'Open Movie 1080p',categoryId:[2000000],tracker:'Example Index',cachedOrigin:'Other',bytes:1024,seeders:9}]})[0];
  assert.deepEqual(row.origins,['Example Index']);
  assert.deepEqual(decodeResult(encodeResult(row)),row);
  const meta=torrentMeta(row,undefined,'https://example.test');
  assert.match(meta.description,/Source: Example Index/);
  assert.match(meta.description,/via Knaben/);
  assert.match(new URL(meta.poster).searchParams.get('tag'),/Source: Example Index/);
});
test('deduplicated results retain reported origins and old IDs still work',async()=>{
  const row={hash:h,title:'Open Movie',source:'Knaben',size:1,seeders:2,origins:['Example Index']};
  const rows=await searchTorrentsByText('Open Movie',{directNyaa:true},{knaben:async()=>[row],nyaa:async()=>[{...row,source:'Nyaa',seeders:9,origins:['Nyaa']}]});
  assert.deepEqual(rows[0].origins,['Nyaa','Example Index']);
  const old='directtorrent:'+h+':'+Buffer.from(JSON.stringify(['Old video','Knaben',1,2])).toString('base64url');
  assert.equal(decodeResult(old).source,'Knaben');
});

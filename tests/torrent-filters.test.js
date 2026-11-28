import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSearchFilters,filterTorrentRows} from '../src/lib/torrentFilters.js';
test('discover default and original source filter',()=>{const x=parseSearchFilters('', 'Source: The Pirate Bay',{directBrowseQuery:'Open video'});assert.equal(x.query,'Open video');assert.equal(x.filter.source,'The Pirate Bay')});
test('combined filters',()=>{const x=parseSearchFilters('Open video source:"Example Index" quality:1080p seeds:10 rd:ready');const rows=[{hash:'a',title:'Open 1080p',source:'Knaben',origins:['Example Index'],seeders:20},{hash:'b',title:'Open 720p',source:'Knaben',origins:['Example Index'],seeders:20}];assert.equal(x.query,'Open video');assert.deepEqual(filterTorrentRows(rows,new Map([['a',{status:'ready'}]]),x.filter),[rows[0]])});

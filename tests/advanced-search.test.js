import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseKnaben,encodeResult,decodeResult,searchTorrentsPage} from '../src/lib/keywordTorrents.js';
import {facetRows} from '../src/lib/torrentMetadata.js';
import {parseSearchFilters,filterTorrentRows} from '../src/lib/torrentFilters.js';
test('metadata and filters',()=>{const r=parseKnaben({hits:[{hash:'a'.repeat(40),title:'Open nature 1080p',categoryId:[2000000,2004000],category:'TV / Documentary',tags:['Nature'],description:'<b>Open film</b>'}]})[0];assert.equal(r.metadata.description,'Open film');assert.deepEqual(decodeResult(encodeResult(r)),r);assert.deepEqual(facetRows([r]).tags,['Nature']);const {filter}=parseSearchFilters('Open category:Documentary tag:Nature quality:1080p',null,{});assert.equal(filterTorrentRows([r],new Map(),filter).length,1)});

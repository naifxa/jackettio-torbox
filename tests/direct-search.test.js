import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addDirectCatalogs,searchDirect,licensed} from '../src/lib/directSearch.js';
test('adds search to configured RD manifest without dropping original resources',()=>{const m={resources:['stream'],idPrefixes:['tt'],catalogs:[]};addDirectCatalogs(m,{debridId:'realdebrid'});assert.ok(m.resources.includes('meta'));assert.ok(m.idPrefixes.includes('tt'));assert.equal(m.catalogs[0].id,'direct-search')});
test('disabling both sources preserves the original manifest',()=>{const m={resources:['stream'],idPrefixes:['tt'],catalogs:[]};addDirectCatalogs(m,{directArchive:false,directCommons:false});assert.equal(m.catalogs.length,0)});
test('arbitrary query survives a failing provider; duplicates removed',async()=>{const data={id:'directcommons:12',name:'Ocean waves'};let query;const rows=await searchDirect('Ocean waves',{}, {archive:async()=>{throw Error('offline')},commons:async q=>{query=q;return [data,data]}});assert.equal(query,'Ocean waves');assert.deepEqual(rows,[data])});
test('disabled providers not invoked',async()=>{const r=await searchDirect('test',{directArchive:false,directCommons:false},{archive:()=>{throw Error('unexpected')},commons:()=>{throw Error('unexpected')}});assert.deepEqual(r,[])});
test('license URL validation',()=>{assert.equal(licensed('https://creativecommons.org/licenses/by/4.0/'),true);assert.equal(licensed('https://example.org/licenses/by/4.0/'),false)});

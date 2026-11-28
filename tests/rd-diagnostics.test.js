import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyPlaybackError} from '../src/lib/debrid/rdDiagnostics.js';
test('timeout and safe diagnostics',()=>{const d=classifyPlaybackError({name:'TimeoutError',rdStage:'info',message:'sensitive'});assert.equal(d.reason,'timeout');assert.equal(d.stage,'info');assert.ok(!JSON.stringify(d).includes('sensitive'));assert.equal(classifyPlaybackError({rdCode:34,httpStatus:429}).reason,'rate_limit')});

test('legal restriction gets a distinct clip, no raw payload',()=>{for(const e of [{rdCode:35,httpStatus:451},{httpStatus:451},{rdReason:'rd_blocked'}]){const d=classifyPlaybackError(e);assert.equal(d.reason,'rd_blocked');assert.equal(d.clip,'rd_blocked')}});

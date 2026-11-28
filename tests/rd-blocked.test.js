import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBlockedCache} from '../src/lib/debrid/rdBlocked.js';
test('cache scoped to account, expires, and only remembers add-stage confirmed refusal',()=>{let now=0;const c=createBlockedCache({clock:()=>now,ttl:100,max:2});const h='a'.repeat(40);assert.equal(c.remember('account',h,{rdCode:35,rdStage:'unrestrict'}),false);assert.equal(c.remember('account',h,{rdCode:8,rdStage:'add'}),false);assert.equal(c.remember('account',h,{rdCode:35,rdStage:'add'}),true);assert.equal(c.has('account',h),true);assert.equal(c.has('other',h),false);now=101;assert.equal(c.has('account',h),false)});

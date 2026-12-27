import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireCompleteUniversityCatalogue} from '../src/utils/completeUniversityCatalogue.ts';
import fs from 'node:fs';
test('partial providers and unavailable linked projection cannot overwrite verified bank counts',()=>{
 const complete={storageComplete:true,linkedCountsComplete:true,universities:[{mcq_count:3100,accessible_mcq_count:8133}]};
 assert.equal(requireCompleteUniversityCatalogue(complete),complete);
 assert.throws(()=>requireCompleteUniversityCatalogue({...complete,storageComplete:false,universities:[{mcq_count:3100}]}),/unavailable/);
 assert.throws(()=>requireCompleteUniversityCatalogue({...complete,linkedCountsComplete:false,universities:[{mcq_count:3100}]}),/unavailable/);
});
test('actual list route publishes projection completeness, and client validates before cache write',()=>{
 const worker=fs.readFileSync(new URL('../cloudflare/worker.ts',import.meta.url),'utf8');
 assert.match(worker,/universities, storageComplete:summary\?\.complete\?\?true, linkedCountsComplete:linkedCounts!==null/);
 const service=fs.readFileSync(new URL('../src/services/universityMcqService.ts',import.meta.url),'utf8');
 const list=service.slice(service.indexOf('export async function fetchUniversities'),service.indexOf('export async function createUniversity'));
 assert.ok(list.indexOf('requireCompleteUniversityCatalogue(res)')>=0);
 assert.ok(list.indexOf('requireCompleteUniversityCatalogue(res)')<list.indexOf('saveLocalD1Mirror(mirror)'));
});

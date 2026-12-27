import assert from 'node:assert/strict';
import {test} from 'node:test';
import {arenaDisplayMarks,arenaScoreText} from '../src/utils/arenaDisplayMarks.ts';
test('UET ECAT Arena full and topic mocks display correct marks, without changing raw correct counts',()=>{
 for(const title of ['UET (ECAT) · Pre-Engineering · Full Mock 01 · 2026-12-28','UET (ECAT) · Algebra Topic Mock 01 · 2026-12-28','UET ECAT — Practice']){
  assert.deepEqual(arenaDisplayMarks(title,'Full Mock',75,100),{score:300,maxScore:400,isUetEcat:true});
  assert.equal(arenaScoreText(title,'Math',0,50),'0/200 marks');
 }
 assert.equal(arenaScoreText('Other title','UET ECAT',7,10),'28/40 marks');
});
test('unrelated Arena and Taxila tests retain their own score display',()=>{
 for(const title of ['Taxila TCAT','FAST-NUCES · Full Mock','My tips for UET ECAT','ECAT tips'])assert.equal(arenaScoreText(title,'Mathematics',75,100),'75/100');
});

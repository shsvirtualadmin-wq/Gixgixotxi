import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterStudyParams, chapterStudyHref, parseChapterStudyPage } from '../src/utils/chapterStudy.ts';

test('combined chapter browse preserves target, flags linked mode and accepts exact donor ownership only',()=>{
 const scope={universityId:'uni_nust_net',subject:'Mathematics',topic:'Algebra',linkedMastery:true};
 const href=new URL(chapterStudyHref(scope,'NUST'),'https://boardly.cfd');
 assert.equal(href.searchParams.get('bank'),'uni_nust_net');
 assert.equal(href.searchParams.get('linkedMastery'),'1');
 assert.equal(chapterStudyParams({...scope,attemptId:'launch-1'},0).get('attempt_id'),'launch-1');
 assert.equal(chapterStudyParams(scope,0).get('linked_mastery'),'1');
 assert.equal(chapterStudyParams({...scope,linkedMastery:false},0).has('linked_mastery'),false);
 const q={id:'ext-1',university_id:'uni_uet_ecat',subject:'Mathematics',topic:'algebra',question:'Q',option_a:'a',option_b:'b',option_c:'c',option_d:'d'};
 const page={success:true,total:1,offset:0,mcqs:[q],sources:[{universityId:'uni_uet_ecat',subject:'Mathematics',topic:'algebra',count:1}]};
 assert.equal(parseChapterStudyPage(page,scope,0).mcqs[0].university_id,'uni_uet_ecat');
 assert.throws(()=>parseChapterStudyPage({...page,mcqs:[{...q,university_id:'uni_sat'}]},scope,0));
 assert.throws(()=>parseChapterStudyPage({...page,mcqs:[{...q,topic:'Geometry'}]},scope,0));
 assert.throws(()=>parseChapterStudyPage({...page,sources:[{...page.sources[0],count:2}]},scope,0));
 assert.throws(()=>parseChapterStudyPage({...page,sources:[{...page.sources[0],topic:'Geometry'}]},scope,0));
 assert.throws(()=>parseChapterStudyPage(page,{...scope,linkedMastery:false},0));
});

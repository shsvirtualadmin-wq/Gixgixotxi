import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({stdin:{contents:`
export { linkedMasteryInventory, masteryChapterScopes } from './src/utils/linkedMastery';
export { calculateLinkedPracticeCounts } from './src/utils/linkedPracticeBanks';
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'node'});
const {linkedMasteryInventory,masteryChapterScopes,calculateLinkedPracticeCounts}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

// All 49 catalogue identities observed in the audited public snapshot, with
// synthetic subject counts. No production question or student data is used.
const slugs=["fast-nuces", "nust-net", "giki", "comsats", "lums-lcat", "iba-karachi", "uet-ecat", "pieas", "air-university", "bahria-university", "ned-university", "tcat", "mdcat", "nums", "etea", "nts-nat", "usat-hec", "aku", "acca", "ca", "ielts", "sat", "university-of-turbat", "bahauddin-zakariya-university", "university-of-management-and-technology", "sir-syed-university", "university-of-karachi", "habib-university", "university-of-the-punjab", "sukkur-iba", "muet", "kiet", "university-of-lahore", "iqra-university", "bnu", "szabist", "act", "ntu", "sabs-university", "aror-university", "gu-tech", "university-of-sindh", "uajk", "sir-syed-case", "ksbl", "iobm", "itu", "cust", "numl"];
test('all 49 bank identities use the same linked projection as dashboard and exact chapter scopes',async()=>{
 const banks=slugs.map((slug,i)=>({id:'bank-'+i,slug,name:slug,mcq_count:70}));
 const subjects=['Mathematics','English','Physics','Chemistry','Biology','Computer Science','Analytical Reasoning'];
 const groups=banks.flatMap(b=>subjects.map(subject=>({university_id:b.id,subject,question_count:10})));
 const projection=calculateLinkedPracticeCounts(banks,groups);
 for(const bank of banks){
   const loadIds=[];
   const inventory=await linkedMasteryInventory(bank,banks,async id=>{loadIds.push(id);return subjects.map(subject=>({subject,total:10,topics:[{topic:'Fixture',count:10}]}));});
   assert.ok(loadIds.length<=3,bank.slug);
   assert.equal(inventory.subjects.reduce((n,s)=>n+s.total,0),bank.mcq_count+projection[bank.id],bank.slug);
   for(const subject of inventory.subjects){
     const scopes=masteryChapterScopes(inventory,subject.subject,'Fixture');
     assert.equal(scopes.reduce((n,s)=>n+s.count,0),subject.total,bank.slug);
     assert.ok(scopes.every(s=>s.subject===subject.subject&&s.topic==='Fixture'&&loadIds.includes(s.universityId)));
   }
   assert.deepEqual(masteryChapterScopes(inventory,'Mathematics','Unrelated'),[]);
 }
});

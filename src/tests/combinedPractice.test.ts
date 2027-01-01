import { requireCompletePractice } from '../utils/practiceSampler';
import { UNIVERSITY_PAPERS, buildPaperDraws } from '../constants/universityTracks';
import test from 'node:test';
import assert from 'node:assert/strict';
import type {D1UniversityRow} from '../constants/d1Universities';
import {loadPracticePool,combinedPracticeSubjects,planCombinedPractice,executeCombinedPractice} from '../utils/combinedPractice';
import {readUniversityResume,writeUniversityResume,type UniversityResume} from '../components/test/universityRunnerResume';

const bank=(slug:string,total:number):D1UniversityRow=>({id:'uni_'+slug,slug,name:slug,logo_url:'',sort_order:1,mcq_count:total,is_live:1,created_at:''});
const target=bank('bahauddin-zakariya-university',224), nat=bank('nts-nat',1701),iba=bank('iba-karachi',3200),foreign=bank('unknown',100);
const s=(subject:string,total:number,topic='Practice')=>({subject,total,topics:[{topic,count:total}]});
const native=[s('Mathematics',47),s('English',45),s('Reasoning',132)];
const other={
  [nat.id]:[s('Mathematics',800),s('English',700),s('Biology',201)],
  [iba.id]:[s('Mathematics',1993),s('English',1000),s('Biology',207)]
};
const setup=()=>loadPracticePool(target,native,[target,nat,iba,foreign],async id=>({subjects:other[id]}));
test('BZU-style outside total and inside subject counts agree; only compatible donor subjects included',async()=>{
  const pool=await setup();
  const subjects=combinedPracticeSubjects(pool);
  assert.equal(subjects.reduce((n,r)=>n+r.total,0),4717);
  assert.equal(subjects.find(r=>r.subject==='Mathematics')?.total,2840);
  assert.ok(!subjects.some(r=>r.subject==='Biology'));
  const draws=planCombinedPractice(pool);
  assert.equal(draws.reduce((n,d)=>n+d.limit,0),100);
  assert.equal(new Set(draws.map(d=>d.bankId)).size,3);
  assert.ok(draws.length<=9);
  assert.equal(target.mcq_count,224);
});
test('missing donor fails instead of showing misleading smaller totals',async()=>{
  await assert.rejects(loadPracticePool(target,native,[target,nat,iba],async()=>({subjects:[],storageComplete:false})));
});
test('exact subject and chapter filters apply to all sources, no unrelated fallback',async()=>{
  const pool=await setup();
  const draws=planCombinedPractice(pool,{subject:'Mathematics',topic:'Practice'});
  assert.equal(draws.reduce((n,d)=>n+d.limit,0),100);
  assert.ok(draws.every(d=>d.subject==='Mathematics'&&d.topic==='Practice'));
  assert.deepEqual(planCombinedPractice(pool,{subject:'Biology'}),[]);
  assert.deepEqual(planCombinedPractice(pool,{subject:'Mathematics',topic:'Missing'}),[]);
});
test('actual samples keep original IDs, skip wrong-bank/subject/topic and duplicate stems',async()=>{
  const draws=planCombinedPractice(await setup(),{subject:'Mathematics',topic:'Practice'});
  const rows=await executeCombinedPractice(draws,async d=>[
    {id:'bad',university_id:foreign.id,subject:d.subject!,topic:d.topic!,question:'wrong bank'},
    {id:'bad2',university_id:d.bankId,subject:'Biology',topic:d.topic!,question:'wrong subject'},
    {id:'bad3',university_id:d.bankId,subject:d.subject!,topic:'wrong topic',question:'wrong topic'},
    ...Array.from({length:d.limit},(_,i)=>({id:d.bankId+i,university_id:d.bankId,subject:d.subject!,topic:d.topic!,question:d.bankId+' question '+i}))
  ]);
  assert.equal(rows.length,100);assert.equal(new Set(rows.map(r=>r.id)).size,100);
  assert.ok(rows.every(r=>r.university_id!==foreign.id&&r.subject==='Mathematics'&&r.topic==='Practice'));
});
test('linked resume keeps actual source ownership; official/native resume still refuses foreign bank',()=>{
  const map=new Map<string,string>();const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)},removeItem:(k:string)=>{map.delete(k)}};
  const q={id:'ext-neon-q1',university_id:nat.id,subject:'Math',topic:'Practice',question:'question',option_a:'a',option_b:'b',option_c:'c',option_d:'d',difficulty:'hard'} as const;
  const state:UniversityResume={uid:'synthetic',attemptId:'test',universityId:target.id,subject:'all',topic:'all',startedAt:1000,deadline:61000,questions:[q],answers:{'ext-neon-q1':'A'},flags:{},index:0,notice:null,linkedSourceIds:[nat.id]};
  writeUniversityResume(storage,state);assert.equal(readUniversityResume(storage,'synthetic',2000)?.questions[0].university_id,nat.id);
  writeUniversityResume(storage,{...state,linkedSourceIds:[]});assert.equal(readUniversityResume(storage,'synthetic',2000),null);
  writeUniversityResume(storage,{...state,paperId:'official'});assert.equal(readUniversityResume(storage,'synthetic',2000),null);
});

const fixture = (bankId:string, i:number) => ({
  id:bankId+i, university_id:bankId, subject:'Physics', topic:'Motion', question:'Stem '+i,
});
for (const overlap of [3,14]) {
  test('refills a '+(100-overlap)+' question draw after cross-bank duplicates',async()=>{
    const calls = new Map<string,number>();
    const draws = ['ntu','linked'].map(bankId=>({bankId,limit:50}));
    const rows = await executeCombinedPractice(draws,async ({bankId})=>{
      const round = calls.get(bankId) ?? 0;
      calls.set(bankId,round+1);
      return Array.from({length:50},(_,i)=>fixture(bankId,round*100+(bankId==='ntu'?0:50-overlap)+i));
    });
    assert.equal(rows.length,100);
    assert.equal(new Set(rows.map(r=>r.question)).size,100);
    assert.ok(rows.some(r=>r.university_id==='linked'));
  });
}
test('section shortfall never borrows from a different section or loops indefinitely',async()=>{
  let calls=0;
  const rows=await executeCombinedPractice(['Physics','English'].map(subject=>({bankId:'u',subject,limit:50})),
    async ({subject,limit})=>{
      calls++;
      if(subject==='Physics')return [fixture('u',0)];
      return Array.from({length:limit},(_,i)=>({...fixture('u',i+1),subject:'English'}));
    },true);
  assert.equal(rows.length,51);
  assert.equal(calls,4);
});
test('native practice uses reserves without exceeding the configured cap',async()=>{
  const rows=await executeCombinedPractice([{bankId:'ntu',limit:50}],async ({limit})=>
    Array.from({length:limit},(_,i)=>fixture('ntu',Math.max(0,i-5))));
  assert.equal(rows.length,50);
  assert.equal(new Set(rows.map(r=>r.id)).size,50);
});

test('every configured paper preserves its own section targets after duplicate rows',async()=>{
  for (const [bankId,papers] of Object.entries(UNIVERSITY_PAPERS)) {
    for (const paper of papers) {
      const inventory=paper.sections.map(section=>s(section.label,500));
      const plan=buildPaperDraws(paper,inventory).map(draw=>({...draw,bankId}));
      const rows=await executeCombinedPractice(plan,async ({subject,limit})=>
        Array.from({length:limit},(_,i)=>({
          ...fixture(bankId,i),subject:subject!,id:subject+'-'+i,question:subject+' '+Math.max(0,i-1),
        })),true);
      for(const draw of plan) {
        assert.equal(rows.filter(q=>q.subject===draw.subject).length,draw.limit,bankId+' '+paper.id);
      }
      assert.equal(new Set(rows.map(q=>q.question)).size,rows.length);
    }
  }
});

test('mixed practice retries every eligible draw rather than abandoning low-allocation sources',async()=>{
  const counts=[12,12,12,12,11,11,11,11,8];
  const draws=counts.map((limit,i)=>({bankId:'bank'+i,limit}));
  const calls=new Map<string,number>();
  const rows=await executeCombinedPractice(draws,async ({bankId,limit})=>{
    const prior=calls.get(bankId)??0;calls.set(bankId,prior+1);
    // Only a lower-ranked donor's next sample has fresh stems; all others
    // repeatedly return the same near-duplicate sample.
    if (bankId==='bank8' && prior>0) return Array.from({length:limit},(_,i)=>fixture(bankId,200+i));
    return Array.from({length:limit},(_,i)=>fixture(bankId,i%14));
  });
  assert.equal(rows.length,100);
  assert.equal(new Set(rows.map(q=>q.question)).size,100);
  assert.equal(calls.get('bank8'),2);
  assert.ok([...calls.values()].every(n=>n<=2));
});


// Public directory snapshot, Jan 1. Questions below are fully synthetic;
// this exercises the shared code path for every current bank, not live attempts.
const directorySlugs = [
  "fast-nuces",
  "nust-net",
  "giki",
  "comsats",
  "lums-lcat",
  "iba-karachi",
  "uet-ecat",
  "pieas",
  "air-university",
  "bahria-university",
  "ned-university",
  "tcat",
  "mdcat",
  "nums",
  "etea",
  "nts-nat",
  "usat-hec",
  "aku",
  "acca",
  "ca",
  "ielts",
  "sat",
  "university-of-turbat",
  "bahauddin-zakariya-university",
  "university-of-management-and-technology",
  "sir-syed-university",
  "university-of-karachi",
  "habib-university",
  "university-of-the-punjab",
  "sukkur-iba",
  "muet",
  "kiet",
  "university-of-lahore",
  "iqra-university",
  "bnu",
  "szabist",
  "act",
  "ntu",
  "sabs-university",
  "aror-university",
  "gu-tech",
  "university-of-sindh",
  "uajk",
  "sir-syed-case",
  "ksbl",
  "iobm",
  "itu",
  "cust",
  "numl"
];
test('all 49 current bank IDs fill a 100-question plan from only compatible sources',async()=>{
  const banks=directorySlugs.map(slug=>bank(slug,980));
  assert.equal(new Set(banks.map(b=>b.id)).size,49);
  const inventory=[s('Mathematics',200),s('English',200),s('Reasoning',160),
    s('Physics',110),s('Chemistry',110),s('Biology',100),s('Computer Science',100)];
  for (const target of banks) {
    const pool=await loadPracticePool(target,inventory,banks,async()=>({subjects:inventory}));
    const draws=planCombinedPractice(pool);
    assert.equal(draws.reduce((n,d)=>n+d.limit,0),100,target.slug);
    const validIds=new Set(pool.map(p=>p.bank.id));
    const rows=await executeCombinedPractice(draws,async ({bankId,subject,topic,limit})=>
      Array.from({length:limit},(_,i)=>({
        id:bankId+'-'+(subject??'native')+'-'+i,university_id:bankId,
        subject:subject??'Physics',topic:topic??'Practice',
        question:bankId+' '+(subject??'native')+' '+i,
      })));
    assert.equal(requireCompletePractice(rows,100).length,100,target.slug);
    assert.ok(rows.every(q=>validIds.has(q.university_id)),target.slug);
  }
});
test('partial draws cannot pass the launch count check; truly smaller plans remain usable',()=>{
  assert.throws(()=>requireCompletePractice(Array.from({length:86},(_,i)=>i),100),/Loaded 86 of 100.*No test was started/);
  assert.throws(()=>requireCompletePractice(Array.from({length:97},(_,i)=>i),100),/Loaded 97 of 100/);
  assert.equal(requireCompletePractice([1,2,3],3).length,3);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type {D1UniversityRow,D1McqRow} from '../constants/d1Universities';
import {linkedSourcePlans,restrictLinkedInventory,buildLinkedDraws,executeLinkedDraws,linkedSubjectFamily,calculateLinkedPracticeCounts,accessiblePracticeCount} from '../utils/linkedPracticeBanks';
const bank=(slug:string,total:number):D1UniversityRow=>({id:'uni_'+slug,slug,name:slug,logo_url:'',sort_order:1,mcq_count:total,is_live:total>0?1:0,created_at:''});
const nat=bank('nts-nat',1602),iba=bank('iba-karachi',3811),nust=bank('nust-net',3100),fast=bank('fast-nuces',3080),mdcat=bank('mdcat',2782),kiet=bank('kiet',44);
const banks=[nat,iba,nust,fast,mdcat,kiet,bank('accа',2892),bank('empty',0)];
const subject=(subject:string,total:number,topic='Practice')=>({subject,total,topics:[{topic,count:total}]});
test('verified aptitude target can link eligible live sources without changing own count',()=>{
 const plans=linkedSourcePlans(kiet,[subject('Maths',20),subject('English',10)],banks);
 assert.deepEqual(plans.map(p=>p.bank.slug),['nts-nat','iba-karachi']);assert.equal(kiet.mcq_count,44);
 const source=restrictLinkedInventory(plans[0],[subject('Quantitative Reasoning',672),subject('Analytical Reasoning',520),subject('English',410),subject('Biology',999)]);
 assert.equal(source.total,1602);assert.ok(!source.subjects.some(s=>s.subject==='Biology'));
});
test('only supported subject families, not entire unrelated bank or universal fallback',()=>{
 const target=bank('uajk',55);
 const plans=linkedSourcePlans(target,[subject('Physics',12),subject('Computer Science',20)],banks);
 assert.deepEqual(plans.map(p=>[p.bank.slug,p.families]),[['nust-net',['physics']],['fast-nuces',['computing']]]);
 assert.deepEqual(linkedSourcePlans(bank('ca',3000),[subject('Mathematics',10)],banks),[]);
 assert.deepEqual(linkedSourcePlans(bank('ielts',500),[subject('English',30)],banks),[]);
 assert.deepEqual(linkedSourcePlans(bank('unknown',3),[subject('Mathematics',3)],banks),[]);
 assert.equal(linkedSubjectFamily('General Knowledge'),undefined);
});
test('empty verified bank accepts compatible source; unknown or other empty bank remains separate',()=>{
 const plans=linkedSourcePlans(bank('kiet',0),[],banks);assert.equal(plans.length,2);
 assert.equal(linkedSourcePlans(bank('unknown',0),[],banks).length,0);
 assert.equal(linkedSourcePlans(bank('uajk',0),[],banks).length,0);
});
test('self-link and duplicate source/count excluded and exact topic selection bounded',()=>{
 const plans=linkedSourcePlans(nat,[subject('Quantitative Reasoning',200)],banks);
 assert.deepEqual(plans.map(p=>p.bank.id),[iba.id]);
 const src=restrictLinkedInventory(plans[0],[subject('Mathematics',1510,'Fractions'),subject('Mathematics',1510,'Fractions'),subject('Biology',999)]);
 assert.equal(src.total,1510);
 assert.deepEqual(buildLinkedDraws(src,{subject:'Mathematics',topic:'Fractions',cap:1000}),[{subject:'Mathematics',topic:'Fractions',limit:40}]);
 assert.deepEqual(buildLinkedDraws(src,{subject:'Mathematics',topic:'Wrong'}),[]);
 assert.deepEqual(buildLinkedDraws(src,{topic:'Fractions'}),[]);
});
test('actual draws preserve ownership and refuse wrong-bank, wrong-topic, missing answer and repeated stems',async()=>{
 const plan=linkedSourcePlans(kiet,[subject('Maths',10)],banks)[0];
 const source=restrictLinkedInventory(plan,[subject('Quantitative Reasoning',20,'Ratios')]);
 const row=(id:string,question:string,override:Partial<D1McqRow>={}):D1McqRow=>({id,university_id:nat.id,subject:'Quantitative Reasoning',topic:'Ratios',question,option_a:'1',option_b:'2',option_c:'3',option_d:'4',correct_answer:'A',explanation:'Working',difficulty:'hard',created_at:'',...override});
 const result=await executeLinkedDraws(source,buildLinkedDraws(source,{subject:'Quantitative Reasoning',topic:'Ratios',cap:10}),async()=>[
  row('1','Unique question'),row('2',' UNIQUE  question '),row('3','Wrong bank',{university_id:kiet.id}),row('4','Wrong topic',{topic:'Other'}),row('5','Wrong subject',{subject:'Biology'}),row('6','Another valid question'),row('7','Wrong answer',{correct_answer:'Z' as never}),
 ]);
 assert.deepEqual(result.map(q=>q.id).sort(),['1','6']);assert.ok(result.every(q=>q.university_id===nat.id));
});

test('science practice shares only science subjects; IELTS and unrelated professional exams remain isolated',()=>{
 const umt=bank('university-of-management-and-technology',39);
 const plans=linkedSourcePlans(umt,[subject('Biology',15),subject('English',14)],banks);
 assert.deepEqual(plans.map(p=>[p.bank.slug,p.families]),[['nts-nat',['english']],['mdcat',['biology']]]);
 const bio=restrictLinkedInventory(plans[1],[subject('Biology',1087),subject('Physics',746),subject('English',164)]);
 assert.equal(bio.total,1087);
});

test('outside cards display one combined count without changing native totals',()=>{
 const ielts=bank('ielts',540);
 const list=[...banks,ielts];
 const counts=calculateLinkedPracticeCounts(list,[
   {university_id:nat.id,subject:'English',question_count:410},
   {university_id:nat.id,subject:'Quantitative Reasoning',question_count:672},
   {university_id:nat.id,subject:'Analytical Reasoning',question_count:520},
   {university_id:iba.id,subject:'Maths',question_count:2235},
   {university_id:iba.id,subject:'English',question_count:1176},
   {university_id:iba.id,subject:'Analytical Reasoning',question_count:400},
   {university_id:iba.id,subject:'Biology',question_count:999},
   {university_id:kiet.id,subject:'English',question_count:44},
   {university_id:ielts.id,subject:'Reading',question_count:220},
 ]);
 assert.equal(counts[kiet.id],5413);
 assert.equal(accessiblePracticeCount({...kiet,accessible_mcq_count:kiet.mcq_count+counts[kiet.id]}),5457);
 assert.equal(kiet.mcq_count,44);
 assert.equal(counts[ielts.id],0);
 assert.equal(accessiblePracticeCount(ielts),540);
 assert.equal(accessiblePracticeCount({...kiet,accessible_mcq_count:1}),44);
});

test('linked practice replaces repeats and invalid answers without exceeding 24',async()=>{
  const source={bank:nat,subjects:[subject('Physics',80)],total:80};
  const result=await executeLinkedDraws(source,buildLinkedDraws(source),async draw=>
    Array.from({length:draw.limit},(_,i):D1McqRow=>({
      id:String(i),university_id:nat.id,subject:'Physics',topic:'Practice',
      question:'Motion '+Math.max(0,i-4),option_a:'1',option_b:'2',option_c:'3',option_d:'4',
      correct_answer:i===7?'Z' as never:'A',explanation:'',difficulty:'hard',created_at:''
    })));
  assert.equal(result.length,24);
  assert.equal(new Set(result.map(q=>q.question)).size,24);
  assert.ok(result.every(q=>q.correct_answer==='A'));
});

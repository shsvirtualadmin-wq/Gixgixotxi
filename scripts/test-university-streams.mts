import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNIVERSITY_PAPERS, buildPaperDraws, executePaperDraws, getUniversityPapers, resolveUniversityPaper, restrictPaperTopics } from '../src/constants/universityTracks.ts';
import { DEFAULT_D1_UNIVERSITIES } from '../src/constants/d1Universities.ts';
import { gradeUniversityQuestions } from '../src/components/test/configureTestHelpers.ts';

const subjects = ['Mathematics','English','Advanced Mathematics','Basic Mathematics','Intelligence','Physics','Chemistry','Computer Science','Biology','Statistics','Analytical Reasoning','Quantitative Reasoning'];
const inventory = subjects.map((subject) => ({ subject, total: 150, topics: [{ topic:'Shared topic', count: 10 }] }));

test('all production bank slugs have an explicit subject/evidence decision', () => {
  assert.equal(Object.keys(UNIVERSITY_PAPERS).length, 22);
  for (const bank of DEFAULT_D1_UNIVERSITIES) assert.ok(getUniversityPapers(bank).length > 0, bank.slug);
  assert.equal(getUniversityPapers('random-bank').length, 0);
  assert.equal(resolveUniversityPaper('comsats'), null);
  assert.equal(resolveUniversityPaper('uet-ecat', 'bogus'), null);
});

test('ICS draws never include Chemistry and Pre-Engineering never includes Computer Science', () => {
  for (const [bank, ics] of [['comsats','ics'],['air-university','ics'],['ned-university','ics-physics'],['uet-ecat','ics-physics'],['pieas','ics'],['tcat','ics'],['nts-nat','ics']]) {
    const engineering = resolveUniversityPaper(bank, 'pre-engineering');
    const computer = resolveUniversityPaper(bank, ics);
    assert.ok(engineering, bank);
    assert.ok(computer, bank);
    const preSubjects = buildPaperDraws(engineering,inventory).map(x => x.subject);
    const icsSubjects = buildPaperDraws(computer,inventory).map(x => x.subject);
    assert.ok(preSubjects.includes('Chemistry'), bank);
    assert.ok(icsSubjects.includes('Computer Science'), bank);
    assert.ok(!preSubjects.includes('Computer Science'), bank);
    assert.ok(!icsSubjects.includes('Chemistry'), bank);
    assert.deepEqual(buildPaperDraws(computer,inventory,{subject:'Chemistry'}), [], bank);
  }
});

test('selection also governs topic inventory, single-topic selection and insufficient stock', () => {
  const scope = resolveUniversityPaper('uet-ecat','ics-physics')!;
  const stock = inventory.filter(x => x.subject !== 'Computer Science');
  assert.deepEqual(restrictPaperTopics(scope, stock).map(x => x.subject), ['Mathematics','English','Physics']);
  const draws = buildPaperDraws(scope, stock);
  assert.equal(draws.reduce((n,row)=>n+row.limit,0),70);
  assert.deepEqual(buildPaperDraws(scope,stock,{subject:'Statistics',topic:'Shared topic'}), []);
  assert.deepEqual(buildPaperDraws(scope,stock,{subject:'MathEmatics',topic:'shared topic'}).map(x => [x.subject,x.topic,x.limit]), [['Mathematics','Shared topic',10]]);
  assert.deepEqual(buildPaperDraws(null,stock), []);
  assert.deepEqual(buildPaperDraws(scope,[],{subject:'Mathematics'}), []);
});

test('misrouted, unlabeled and duplicated rows are rejected without fallback requests', async () => {
  const draws = buildPaperDraws(resolveUniversityPaper('comsats','ics'),inventory,{subject:'Physics',topic:'Shared topic'});
  const calls: string[]=[];
  const sample = await executePaperDraws('correct',draws,async (draw) => {
    calls.push(draw.subject);
    return [
      {id:'bad-bank', university_id:'different', subject:'Physics', topic:'Shared topic'},
      {id:'bad-subject', university_id:'correct', subject:'Chemistry', topic:'Shared topic'},
      {id:'bad-topic', university_id:'correct', subject:'Physics', topic:'Another topic'},
      {id:'unknown-bank',subject:'Physics',topic:'Shared topic'},
      {id:'only-good', university_id:'correct', subject:'Physics', topic:'Shared topic'},
      {id:'only-good', university_id:'correct', subject:'Physics', topic:'Shared topic'},
    ];
  });
  assert.deepEqual(calls,['Physics']);
  assert.deepEqual(sample.map(x=>x.id),['only-good']);
});

test('ECAT uses the published +4 without a negative mark; unscoped prior attempts unchanged', () => {
  const paper = resolveUniversityPaper('uet-ecat','pre-engineering');
  const questions = [{id:'1',subject:'Math',topic:'Algebra'},{id:'2',subject:'Chemistry',topic:'Organic'}];
  const grading = gradeUniversityQuestions(questions,{'1':'A','2':'B'},{'1':{correctAnswer:'A',explanation:''},'2':{correctAnswer:'A',explanation:''}},null,{positiveMarks:1,negativeMarks:1},paper);
  assert.equal(grading.score,4);
  assert.equal(grading.maxScore,8);
});

test('partial, legacy and unverified material is not represented as an official mock', () => {
  assert.equal(resolveUniversityPaper('etea')?.evidence,'unverified');
  assert.equal(resolveUniversityPaper('tcat','ics')?.evidence,'partial-practice');
  for (const bank of ['ielts','nums','usat-hec']) assert.equal(resolveUniversityPaper(bank)?.evidence,'partial-practice');
  const fast = buildPaperDraws(resolveUniversityPaper('fast-nuces'),inventory.filter(row => row.subject !== 'Analytical Reasoning'));
  assert.deepEqual(fast.map(x=>[x.subject,x.limit]),[['English',10],['Advanced Mathematics',50],['Basic Mathematics',20],['Intelligence',20]]);
});

test('unconfigured native bank mixed practice is bounded and never borrows foreign questions', async () => {
  const { nativeMixedPracticeCount, executeNativeMixedPractice } = await import('../src/constants/universityTracks.ts');
  const karachi = [{ subject: 'English', total: 46, topics: [] }, { subject: 'Mathematics', total: 35, topics: [] }, { subject: 'Physics', total: 162, topics: [] }];
  assert.equal(nativeMixedPracticeCount(karachi), 100);
  assert.equal(nativeMixedPracticeCount(karachi, 50), 50);
  assert.equal(nativeMixedPracticeCount([], 50), 0);
  assert.equal(nativeMixedPracticeCount([{ subject: 'English', total: 12, topics: [] }]), 12);
  assert.deepEqual(buildPaperDraws(null,karachi), []);
  let calls = 0;
  const rows = await executeNativeMixedPractice('karachi', 3, async limit => {
    calls++;
    assert.equal(limit, 3);
    return [{id:'1',university_id:'karachi'}, {id:'1',university_id:'karachi'}, {id:'2',university_id:'other'}, {id:'3',university_id:'karachi'}];
  });
  assert.deepEqual(rows.map(row => row.id), ['1','3']);
  assert.deepEqual(await executeNativeMixedPractice('all', 100, async () => { throw Error('Unscoped fetch'); }), []);
  assert.equal(calls, 1);
});

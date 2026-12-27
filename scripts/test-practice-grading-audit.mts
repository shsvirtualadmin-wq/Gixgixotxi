import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeCorrectAnswer, gradeSelectedIndex, answeredQuestionIds } from '../src/utils/practiceGrading.ts';
import { normalizeCorrectLetter } from '../src/constants/d1Universities.ts';
import { findUniversityCriteria, getSectionCriteria, getUniversityRulesSummary } from '../src/constants/universityCriteria.ts';
import { getSectionMarking, gradeUniversityQuestions } from '../src/components/test/configureTestHelpers.ts';
import { resolveUniversityPaper } from '../src/constants/universityTracks.ts';

test('SI units differing only in case resolve to different choices and selected indices determine correctness', () => {
  const options = ['mW', 'MW', 'W', 'kW'];
  assert.equal(normalizeCorrectAnswer('MW', options)?.correctIndex, 1);
  assert.equal(normalizeCorrectAnswer('mW', options)?.correctIndex, 0);
  assert.equal(normalizeCorrectAnswer('mw', options), null);
  assert.equal(normalizeCorrectLetter('MW', options), 'B');
  assert.equal(normalizeCorrectLetter('mW', options), 'A');
  assert.equal(normalizeCorrectLetter('mw', options), null);
  assert.equal(gradeSelectedIndex(0, 1, 4, [0, 1, 3, 2]), false);
  assert.equal(gradeSelectedIndex(3, 1, 4, [0, 3, 2, 1]), true);
  assert.equal(gradeSelectedIndex(-1, 1, 4), null);
  assert.equal(gradeSelectedIndex(9, 1, 4), null);
  assert.throws(()=>gradeSelectedIndex(1,1,4,[0,0,1,2]));
});
test('only real answered IDs are tracked including non-leading questions and duplicates',()=>{
  const questions=[{id:'a',options:['A','B']},{id:'b',options:['A','B']},{id:'c',options:['A','B']},{id:'c',options:['A','B']}];
  assert.deepEqual(answeredQuestionIds(questions,{}),[]);
  assert.deepEqual(answeredQuestionIds(questions,{'0':-1,'1':4,'2':0,'3':1}),['c']);
});
test('ECAT earns four marks correct, zero wrong in all section variants and live university runner',()=>{
  const criteria=findUniversityCriteria('uet-ecat')!;
  assert.equal(criteria.id,'ECAT');
  for (const subject of ['English','Mathematics','Physics','Biology','Computer Science','Statistics']) {
    const drill=getSectionCriteria('UET ECAT',subject);
    assert.equal(drill.correctMarks,4);
    assert.equal(drill.negativePenalty,0);
    assert.deepEqual(getSectionMarking(criteria,{positiveMarks:1,negativeMarks:1},subject),{positive:4,penalty:0});
  }
  assert.match(getUniversityRulesSummary('UET ECAT'),/No Negative Marking/);
  const paper=resolveUniversityPaper('uet-ecat','pre-engineering')!;
  const result=gradeUniversityQuestions([{id:'q1',subject:'Physics',topic:'Power'},{id:'q2',subject:'English',topic:'Grammar'},{id:'q3',subject:'Math',topic:'Algebra'}],
    {q1:'A',q2:'B'},
    {q1:{correctAnswer:'A',explanation:''},q2:{correctAnswer:'A',explanation:''},q3:{correctAnswer:'A',explanation:''}},
    criteria,{positiveMarks:1,negativeMarks:1},paper);
  assert.equal(result.score,4);
  assert.equal(result.maxScore,12);
  assert.equal(result.answeredCount,2);
  assert.equal(result.wrongCount,1);
});

import { practiceQuestionQueries, drawDistinctPools } from '../src/utils/practiceQuestionFilters.ts';
test('chapter drill keeps university, subject, selected chapters and difficulty in every request',()=>{
 const queries=practiceQuestionQueries({university:'uet-ecat',subject:'mathematics',chapters:['Algebra','Trigonometry'],difficulty:'hard'},10,s=>s,c=>c);
 assert.deepEqual(queries.map(q=>q.get('topic')),['Algebra','Trigonometry']);
 for(const q of queries){assert.equal(q.get('subject'),'mathematics');assert.equal(q.get('difficulty'),'hard');assert.equal(q.get('university'),'uet-ecat');}
 assert.deepEqual(drawDistinctPools([[{id:'a'},{id:'b'}],[{id:'a'},{id:'c'}]],3).map(q=>q.id),['a','b','c']);
 assert.throws(()=>practiceQuestionQueries({chapters:['A','B']},1,s=>s,s=>s));
});

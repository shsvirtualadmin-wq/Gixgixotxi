import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { chapterStudyParams, parseChapterStudyPage, studyAnswerLetter, chapterStudyHref, STUDY_PAGE_SIZE } from '../src/utils/chapterStudy.ts';

const scope = { universityId: 'uni_sat', subject: 'Maths', topic: 'General' };
const row = i => ({ id: 'q'+i, university_id: 'uni_sat', subject: 'Maths', topic: 'General', question: 'Q'+i, option_a:'A',option_b:'B',option_c:'C',option_d:'D', correct_answer:'C',explanation:'Working' });
test('study route encodes exact bank and chapter and requests bounded, nonrandom pages with answers', () => {
  const q = chapterStudyParams(scope, STUDY_PAGE_SIZE);
  assert.equal(q.get('chapter_browse'), '1');
  assert.equal(q.get('topic'), 'General');
  assert.equal(q.get('offset'), '24');
  assert.equal(q.get('include_answers'), '1');
  assert.equal(q.has('sampling'), false);
  assert.throws(() => chapterStudyParams({...scope, topic:''},0));
  const u = new URL(chapterStudyHref({...scope,topic:'Linear equations & graphs'},'SAT', 'sat','paper'), 'https://boardly.cfd');
  assert.equal(u.pathname, '/dashboard/practice/study');
  assert.equal(u.searchParams.get('topic'), 'Linear equations & graphs');
  assert.equal(u.searchParams.get('paper'),'sat');
  const linked = new URL(chapterStudyHref(scope,'SAT',null,null,'uni_target'), 'https://boardly.cfd');
  assert.equal(linked.searchParams.get('bank'),'uni_sat');
  assert.equal(linked.searchParams.get('linkedFrom'),'uni_target');
  assert.equal(linked.searchParams.has('paper'),false);
});
test('350 questions are accessible in exact pages without hidden caps', () => {
  const questions=Array.from({length:350},(_,i)=>row(i));
  const ids=[];
  for(let offset=0;offset<questions.length;offset+=STUDY_PAGE_SIZE) {
    const result=parseChapterStudyPage({success:true,total:350,offset,mcqs:questions.slice(offset,offset+STUDY_PAGE_SIZE)},scope,offset);
    ids.push(...result.mcqs.map(q=>q.id));
  }
  assert.equal(ids.length,350);
  assert.equal(new Set(ids).size,350);
});
test('reject mismatched bank, chapter, duplicates, partial or error data, and distinguish true zero', () => {
  const response={success:true,total:1,offset:0,mcqs:[row(1)]};
  for (const bad of [
    null,{...response,success:false},{...response,total:2},{...response,offset:1},
    {...response,mcqs:[{...row(1),topic:'Mixed'}]},
    {...response,mcqs:[{...row(1),university_id:'uni_other'}]},
    {...response,total:2,mcqs:[row(1),row(1)]},
    {...response,mcqs:[null]}
  ]) assert.throws(()=>parseChapterStudyPage(bad,scope,0));
  assert.deepEqual(parseChapterStudyPage({success:true,total:0,offset:0,mcqs:[]},scope,0).mcqs,[]);
  assert.equal(studyAnswerLetter({correct_answer:'C'}),'C');
  for(const v of [undefined,'X','']) assert.equal(studyAnswerLetter({correct_answer:v}),null);
});
test('worker exact chapter scope never interprets General or Mixed as all topics; stable ordering and nonrandom paging', () => {
  const worker = readFileSync(new URL('../cloudflare/worker.ts',import.meta.url),'utf8');
  const list = worker.slice(worker.indexOf('// GET /api/mcqs (live indexed reads'),worker.indexOf('// POST /api/mcqs — Add single MCQ'));
  assert.match(list,/chapterBrowse && \(isAllFilter\(uniParam\) \|\| !subjectParam \|\| !topicParam \|\| isRandom\)/);
  assert.match(list,/chapterBrowse \|\| !isAllSelection\(topicParam\)/);
  assert.match(list,/!chapterBrowse && total === 0/);
  const sql = list.match(/SELECT \$\{selectCols\} FROM mcqs \$\{whereSql\} ORDER BY created_at DESC, id ASC LIMIT \? OFFSET \?/)[0];
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE mcqs(id TEXT PRIMARY KEY, university_id TEXT, subject TEXT, topic TEXT, created_at INT)');
  const insert=db.prepare('INSERT INTO mcqs VALUES(?,?,?,?,?)');
  for(let i=0;i<350;i++) insert.run('q'+i,'uni_sat','Maths','General',Math.floor(i/10));
  for (const [id,bank,subject,topic] of [['wrongBank','uni_nust','Maths','General'],['wrongSubject','uni_sat','English','General'],['wrongTopic','uni_sat','Maths','Mixed'],['caseVariant','uni_sat','Maths','general']]) insert.run(id,bank,subject,topic,1);
  const statement=db.prepare(sql.replace('${selectCols}','id, university_id, subject, topic').replace('${whereSql}',"WHERE university_id = ? AND subject = ? AND COALESCE(NULLIF(topic, ''), 'General') = ?"));
  const ids=[];
  for(let offset=0;offset<350;offset+=STUDY_PAGE_SIZE) ids.push(...statement.all('uni_sat','Maths','General',STUDY_PAGE_SIZE,offset).map(q=>q.id));
  assert.equal(ids.length,350);assert.equal(new Set(ids).size,350);assert.ok(!ids.some(id=>/wrong|caseVariant/.test(id)));
  assert.deepEqual(statement.all('uni_sat','Maths','Mixed',24,0).map(q=>q.id),['wrongTopic']);
  db.close();
});

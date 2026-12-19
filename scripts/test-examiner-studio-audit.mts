import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { parseAmbassadorQuestionsCsv, examinerCsvCell } from '../src/utils/examinerCsv.ts';
import { readExaminerResultPage, readExaminerResults } from '../cloudflare/examinerResults.js';

test('CSV keeps quoted text and distinguishes explicit zero-based indices from answer numbers', () => {
  const text = '\uFEFFquestion,optionA,optionB,optionC,optionD,correctIndex,explanation\r\n"First, ""quoted""",a,b,c,d,1,"line 1\nline 2"\rSecond,a,b,c,d,3,x';
  const result = parseAmbassadorQuestionsCsv(text);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.questions.map(q => [q.question, q.correctIndex]), [['First, "quoted"', 1], ['Second', 3]]);
  assert.equal(result.questions[0].explanation, 'line 1\nline 2');
  assert.equal(parseAmbassadorQuestionsCsv('question,optionA,optionB,optionC,optionD,correctOption\nQ,a,b,c,d,1').questions[0].correctIndex, 0);
  assert.ok(parseAmbassadorQuestionsCsv('question,optionA,optionB,optionC,optionD,correctOption\n"unfinished,a,b,c,d,1').errors.length);
  assert.ok(parseAmbassadorQuestionsCsv('question,optionA,optionB,optionC,optionD,correctOption').errors.length);
  assert.equal(examinerCsvCell('The "quoted", text'), '"The ""quoted"", text"');
  assert.equal(examinerCsvCell(23), '"23"');
});

test('Examiner result pages load every row, include question diagnostics, and preserve ranking snapshot', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE test_attempts (id TEXT, test_id TEXT, test_title TEXT, subject TEXT, user_uid TEXT, user_name TEXT, user_avatar TEXT, score INTEGER, total_questions INTEGER, percentage INTEGER, time_taken_seconds INTEGER, created_at INTEGER);
      CREATE TABLE user_roles (uid TEXT, email TEXT);
      CREATE TABLE test_questions (id TEXT, test_id TEXT, position INTEGER, question_text TEXT);
      CREATE TABLE attempt_answers (attempt_id TEXT, test_id TEXT, question_id TEXT, is_correct INTEGER, selected_index INTEGER, correct_index INTEGER);
      INSERT INTO test_questions VALUES ('q1','test',0,'Question wording');`);
    const ins = db.prepare("INSERT INTO test_attempts VALUES (?, 'test', 'Mock', 'Math', 's', 'Sample', null, 1, 1, 100, 40, 10)");
    const answer = db.prepare("INSERT INTO attempt_answers VALUES (?, 'test', 'q1', ?, 0, 0)");
    for (let i = 0; i < 237; i++) {
      const id = 'r' + String(i).padStart(3, '0');
      ins.run(id);
      if (i !== 0) answer.run(id, i % 2);
    }
    const adapter = { prepare(sql: string) { const stmt = db.prepare(sql); return { bind(...args: any[]) { return { async all(){ return {results: stmt.all(...args)}; }, async first(){ return stmt.get(...args); } }; } }; } };
    let page = 1;
    const ids: string[] = [];
    while (page) {
      const query = readExaminerResultPage(new URLSearchParams({ page: String(page), through: '100' }), 999);
      assert.ok(query);
      const data = await readExaminerResults(adapter, 'test', query);
      assert.equal(data.total, 237);
      assert.deepEqual(data.questionCatalog, [{ id: 'q1', position: 0, question: 'Question wording' }]);
      if (page === 1) {
        assert.deepEqual(data.rows[0].questionResults, []);
        assert.deepEqual(data.rows[1].questionResults, [['q1', true]]);
        db.exec("INSERT INTO test_attempts VALUES ('newer','test','Mock','Math','s','Late',null,1,1,100,1,200)");
      }
      for (const r of data.rows) { ids.push(r.id); assert.equal(r.rank, ids.length); }
      page = data.nextPage ?? 0;
    }
    assert.equal(new Set(ids).size, 237);
  } finally { db.close(); }
});

test('Studio sends question replacement only for intentional edits, and changes publish status separately', () => {
  const page = readFileSync(new URL('../src/pages/dashboard/AmbassadorDashboardPage.tsx', import.meta.url), 'utf8');
  const edit = page.slice(page.indexOf('await updateAmbassadorTest(editingTestId'), page.indexOf("showApiToast('Test updated.'"));
  assert.match(edit, /writeQuestions \? \{ questions: questionsToSave \}/);
  assert.doesNotMatch(edit, /status:\s*'published'/);
  const worker = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /const nextVisibility = existing\.visibility/);
  assert.match(worker, /mode === 'results' \? readExaminerResultPage/);
  assert.match(worker, /if \(mode === 'results'\) response\.headers\.set\('Cache-Control', 'private, no-store'\)/);
});

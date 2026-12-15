import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { buildStudyMaterialFeedPredicate, isStudyMaterialPost } from '../lib/studyMaterialFeed';

const rows = [
  { type: 'notes', subject: 'News', tags: [], label: 'Scholarship announcement saved as Notes' },
  { type: 'notes', subject: '  nEwS ', tags: [], label: 'Admissions news' },
  { type: 'discussion', subject: 'General', tags: [], label: 'Scholarship discussion' },
  { type: 'doubt', subject: 'Math', tags: [], label: 'Student question' },
  { type: 'notes', subject: 'Physics', tags: ['commons-story'], label: 'Story' },
  { type: 'notes', subject: 'Biology', tags: [], label: 'Biology chapter notes' },
  { type: 'past_paper', subject: 'Physics', tags: [], label: 'Past paper' },
  { type: 'solved_paper', subject: 'Physics', tags: [], label: 'Solved paper' },
  { type: 'formula_sheet', subject: 'Math', tags: [], label: 'Formula sheet' },
  { type: 'resource_link', subject: 'English', tags: [], label: 'Resource link' },
];

const expected = rows.slice(5).map((row) => row.label);
assert.deepEqual(rows.filter(isStudyMaterialPost).map((row) => row.label), expected);
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE posts (type TEXT, subject TEXT, tags_json TEXT, label TEXT, created_at INTEGER)');
const insert = db.prepare('INSERT INTO posts VALUES (?, ?, ?, ?, ?)');
for (const [i, p] of rows.entries()) {
  insert.run(p.type, p.subject, JSON.stringify(p.tags), p.label, rows.length - i);
}
for (let i = 0; i < 105; i++) {
  insert.run('notes', 'News', '[]', 'New scholarship announcement', 100 + i);
}
const predicate = buildStudyMaterialFeedPredicate(() => true);
const matches = db.prepare(`SELECT label FROM posts WHERE ${predicate} ORDER BY created_at DESC LIMIT 5`).all();
assert.deepEqual(matches.map((row) => row.label), expected);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM posts').get()?.n, 115);
db.close();
console.log('Study Material feed checks passed.');

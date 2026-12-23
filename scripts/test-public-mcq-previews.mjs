import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SYLLABUS_MAP } from '../src/constants/syllabusMap.ts';
import { publicChapterPosition, publicChapterSlug } from '../src/pages/mcqs/publicChapters.ts';
import { getPublicMcqPreview } from '../src/pages/mcqs/publicMcqPreviews.ts';

const ordered = [...SYLLABUS_MAP.physics.chaptersClass11, ...SYLLABUS_MAP.physics.chaptersClass12].map(({ name }) => name);
assert.equal(publicChapterPosition(ordered, 'measurements-physical-quantities'), 0);
assert.equal(publicChapterPosition(ordered, 'vectors-and-equilibrium'), 1);
assert.equal(publicChapterPosition(ordered, 'electro'), -1);
assert.equal(publicChapterSlug(ordered.at(2)), 'motion-force-kinematics-dynamics');

const measurements = getPublicMcqPreview('physics', 'phy11-01');
assert.ok(measurements.sampleQuestions.some(({ id }) => id === 'measurement-si-unit'));
assert.ok(measurements.sampleQuestions.some(({ id }) => id === 'measurement-significant-figures'));
assert.equal(measurements.chapterQuestions, measurements.sampleQuestions);
const motion = getPublicMcqPreview('physics', 'phy11-03');
assert.ok(motion.sampleQuestions.some(({ id }) => id === 'sample-phys-1'));
const fallback = getPublicMcqPreview('physics', 'phy11-06');
assert.ok(fallback.chapterQuestions.length >= 2);
assert.equal(fallback.sampleQuestions, fallback.chapterQuestions);
assert.equal(getPublicMcqPreview('physics', 'unknown').chapterQuestions, undefined);
assert.match(getPublicMcqPreview('mathematics', 'math11-01').sampleQuestions[0].question, /irrational/);
for (const { id, options, correctIndex } of [...measurements.sampleQuestions, ...motion.sampleQuestions, ...fallback.sampleQuestions]) {
  assert.ok(options[correctIndex], id);
}

const root = fileURLToPath(new URL('../', import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(root, 'src/pages/mcqs/workedChapters.json'), 'utf8'));
const counts = JSON.parse(fs.readFileSync(path.join(root, 'src/pages/mcqs/publicPracticeCounts.json'), 'utf8'));
const seen = new Set();
let total = 0;
for (const [subject, syllabus] of Object.entries(SYLLABUS_MAP)) {
  for (const { id } of [...syllabus.chaptersClass11, ...syllabus.chaptersClass12]) {
    const { chapterQuestions } = getPublicMcqPreview(subject, id);
    assert.ok(chapterQuestions?.length, id);
    assert.equal(chapterQuestions.length, counts[id]);
    assert.equal(chapterQuestions.length, data[id].length);
    for (const q of chapterQuestions) {
      assert.ok(!seen.has(q.id), q.id);
      seen.add(q.id);
      assert.equal(q.options.length, 4, q.id);
      assert.equal(new Set(q.options).size, 4, q.id);
      assert.ok(q.question.trim() && q.explanation.trim(), q.id);
      assert.ok(Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4, q.id);
      total++;
    }
  }
}
assert.equal(Object.keys(counts).length, 123);
assert.equal(total, 500);
console.log('Verified 500 public questions across 123 syllabus chapters');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'boardly-mcq-prerender-'));
try {
  for (const [input, output] of [
    ['index.html', 'dist/index.html'],
    ['scripts/prerender.mjs', 'scripts/prerender.mjs'],
    ['src/constants/syllabusMap.ts', 'src/constants/syllabusMap.ts'],
    ['src/pages/mcqs/officialExamGuidance.json', 'src/pages/mcqs/officialExamGuidance.json'],
    ['src/pages/mcqs/workedChapters.json', 'src/pages/mcqs/workedChapters.json'],
    ['src/lib/planTier.ts', 'src/lib/planTier.ts'],
    ['src/studyGuides.json', 'src/studyGuides.json'],
    ['src/studyIntro.json', 'src/studyIntro.json'],
  ]) {
    const dest = path.join(fixture, output);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, input), dest);
  }
  fs.mkdirSync(path.join(fixture, 'public'));
  execFileSync(process.execPath, ['scripts/prerender.mjs'], { cwd: fixture, stdio: 'pipe' });
  const read = (route) => fs.readFileSync(path.join(fixture, 'dist', route), 'utf8');
  const chapterRoutes = [
    'mcqs/physics/measurements-physical-quantities',
    'mcqs/mathematics/number-systems',
    'mcqs/mdcat/physics/measurements-physical-quantities',
  ];
  for (const route of chapterRoutes) {
    const html = read(route + '.html');
    assert.ok(html.includes(`rel="canonical" href="https://boardly.cfd/${route}"`), route);
    if (route.includes('/mdcat/')) {
      assert.match(html, /name="robots" content="noindex, follow"/);
      assert.ok(!read('sitemap-static.xml').includes(`/${route}<`), route);
    }
    assert.match(html, /without signing in/);
  }
  assert.match(read('mcqs/physics/measurements-physical-quantities.html'), /Next chapter: Vectors &amp; Equilibrium/);
  assert.match(read('mcqs/physics/vectors-equilibrium.html'), /Next chapter: Motion/);
  assert.doesNotMatch(read(`mcqs/physics/${publicChapterSlug(ordered.at(-1))}.html`), /Next chapter:/);
  assert.match(read('mcqs/mdcat.html'), /180 questions: Biology 81, Chemistry 45, Physics 36, English 9, and Logical Reasoning 9/);
  const nust = read('mcqs/nust.html');
  assert.match(nust, /50% Mathematics, 30% Physics, and 20% English/);
  assert.doesNotMatch(nust, /href="\/mcqs\/nust\/(?:chemistry|computer-science)/);
  console.log('Public MCQ preview checks passed');
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

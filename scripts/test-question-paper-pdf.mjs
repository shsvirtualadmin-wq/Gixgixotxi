// Run with: node scripts/test-question-paper-pdf.mjs [directory-for-renders]
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { extractText } from 'unpdf';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['src/utils/testPdfExporter.ts'],
  platform: 'node',
  format: 'cjs',
  bundle: true,
  packages: 'external',
  write: false,
  plugins: [{
    name: 'paper-fixture',
    setup(builder) {
      builder.onResolve({ filter: /^@\/assets\/pdf-math-sans\.ttf\?url$/ }, () =>
        ({ path: 'font', namespace: 'fixture' }));
      builder.onResolve({ filter: /^@\/(constants\/taxonomy|services\/ambassadorTestService)$/ }, () =>
        ({ path: 'unrelated-services', namespace: 'fixture' }));
      builder.onResolve({ filter: /^@\/services\/generatedPdfQuota$/ }, () =>
        ({ path: 'quota', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, async ({ path }) => {
        if (path === 'quota') return {
          contents: 'export const consumeGeneratedPdfQuota = scope => globalThis.__testPdfQuota(scope);',
        };
        if (path !== 'font') return {
          contents: 'export const formatSubjectName = s => s; export function getMyTestAttemptForTest(){ throw Error("unexpected service call"); }',
        };
        const font = await readFile(join(root, 'src/assets/pdf-math-sans.ttf'));
        return { contents: `export default "data:font/ttf;base64,${font.toString('base64')}";` };
      });
    },
  }],
});
const bundled = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundled, bundled.exports, require);
const { exportDrillResultToPdf, exportTestToPdf } = bundled.exports;
const title = 'IBA Preview';
const opts = {
  title,
  university: 'IBA Karachi',
  durationMinutes: 34,
  markingScheme: '100 Questions (2 Hours) | +1 correct, 0 blank',
  studentName: 'Synthetic Student',
  questions: Array.from({ length: 19 }, (_, i) => ({
    id: String(i), subject: 'mathematics', chapter: 'integration', difficulty: 'hard',
    q: i === 7 ? ('A long reading passage. '.repeat(700) + ' VERY END OF PASSAGE')
      : `Question stem ${i + 1}: ` + String.raw`evaluate $\pi/4$ and $\sqrt{\frac{x^{2}}{2}}$.`,
    options: ['Option A', 'Option B', 'Option C', 'Option D'],
    correct: i === 1 ? undefined : 2,
    explain: 'UNPUBLISHED ANSWER EXPLANATION',
  })),
};

await test('practice PDF exports selectable questions but no answers; opt-in answer section starts on a separate page', async () => {
  const cwd = process.cwd();
  const keep = process.argv[2];
  const dir = keep ? resolve(cwd, keep) : await mkdtemp(join(tmpdir(), 'boardly-paper-'));
  await mkdir(dir, { recursive: true });
  process.chdir(dir);
  try {
    const progress = [];
    await exportTestToPdf({ ...opts, onProgress: p => progress.push(p) });
    const paper = await extractText(new Uint8Array(await readFile('IBA_Preview_Boardly.pdf')));
    assert.ok(paper.totalPages > 4, 'giant question must use continuation pages');
    const flat = paper.text.join(' ');
    assert.match(paper.text[0], /19\b/);
    assert.match(paper.text[0], /34 min/);
    assert.doesNotMatch(paper.text[0], /100 Questions|2 Hours/);
    assert.match(flat, /VERY END OF PASSAGE/);
    assert.match(flat, /Question stem 19/);
    assert.match(flat, /π\/4/);
    assert.match(flat, /√\(x²\/2\)/);
    assert.doesNotMatch(flat, /Answer key|UNPUBLISHED ANSWER EXPLANATION/);
    paper.text.forEach((page, i) => assert.match(page, new RegExp(`Page ${i + 1} of ${paper.totalPages}`)));
    assert.equal(progress.at(-1).totalPages, paper.totalPages);

    await exportTestToPdf({ ...opts, title: 'Authorized review', durationMinutes: undefined, includeAnswerKey: true });
    const key = await extractText(new Uint8Array(await readFile('Authorized_review_Boardly.pdf')));
    assert.match(key.text[0], /Not specified/);
    const firstKey = key.text.findIndex(page => page.includes('Answer key'));
    assert.ok(firstKey > 0);
    assert.doesNotMatch(key.text[firstKey], /Question stem 19/);
    assert.match(key.text[firstKey], /Q1\s*\/\s*C/);
    assert.match(key.text[firstKey], /Q2\s*\/\s*N\/A/);
    assert.match(key.text[firstKey], /UNPUBLISHED ANSWER EXPLANATION/);

    const reportOptions = {
      testTitle: 'Weighted Mock',
      studentName: 'Synthetic Student',
      adminName: 'Synthetic Examiner',
      subject: 'Mathematics',
      date: '2026-01-01T12:00:00Z',
      score: 5,
      maxScore: 8,
      percentage: 62.5,
      timeTakenSeconds: 114,
      totalQuestions: 4,
      gradedQuestions: opts.questions.slice(0, 4).map((q, i) => ({
        position: i,
        question: q.q,
        options: q.options,
        correctIndex: q.correct,
        selectedIndex: i < 2 ? 2 : null,
        isCorrect: i === 0,
        explanation: q.explain,
      })),
    };
    await exportDrillResultToPdf(reportOptions);
    const report = await extractText(new Uint8Array(await readFile('Boardly_Weighted_Mock_Report.pdf')));
    assert.match(report.text[0], /FULL MOCK REPORT/);
    assert.match(report.text[0], /5 \/ 8 \(62.5%\)/);
    assert.match(report.text[0], /Synthetic Student/);
    assert.match(report.text[0], /1m 54s/);
    assert.match(report.text.slice(1).join(' '), /N\/A/);
    assert.match(report.text.slice(1).join(' '), /Your Answer/);
    assert.doesNotMatch(report.text.join(' '), /Synthetic Examiner|Boardly · boardly.cfd/);
    await exportDrillResultToPdf({ ...reportOptions, isAdminAnswerKey: true });
    const verified = await extractText(new Uint8Array(await readFile('Boardly_Weighted_Mock_AnswerKey.pdf')));
    assert.match(verified.text[0], /ANSWER KEY/);
    assert.match(verified.text[0], /Synthetic Examiner/);
    assert.doesNotMatch(verified.text.join(' '), /Your Answer|Synthetic Student|62.5%/);
    for (const output of [report, verified]) {
      output.text.forEach((page, i) => assert.match(page, new RegExp(`Page ${i + 1} of ${output.totalPages}`)));
    }

    const stop = new AbortController();
    await assert.rejects(exportTestToPdf({
      ...opts, title: 'Cancelled', signal: stop.signal,
      onProgress: ({ message }) => { if (message.startsWith('Formatting question')) stop.abort(); },
    }), /PDF export cancelled/);
    await assert.rejects(readFile('Cancelled_Boardly.pdf'), { code: 'ENOENT' });
  } finally {
    process.chdir(cwd);
    if (!keep) await rm(dir, { recursive: true, force: true });
  }
});

await test('all 22 banks resolve their own crests; unavailable crests do not break downloads', async () => {
  const banks = [
    ['fast-nuces', 'FAST-NUCES'], ['nust-net', 'NUST (NET)'], ['giki', 'GIKI'],
    ['comsats', 'COMSATS'], ['lums-lcat', 'LUMS (LCAT)'], ['iba-karachi', 'IBA Karachi'],
    ['uet-ecat', 'UET (ECAT)'], ['pieas', 'PIEAS'], ['air-university', 'Air University'],
    ['bahria-university', 'Bahria University'], ['ned-university', 'NED University'],
    ['tcat', 'TCAT'], ['mdcat', 'MDCAT'], ['nums', 'NUMS'], ['etea', 'ETEA'],
    ['nts-nat', 'NTS NAT'], ['usat-hec', 'USAT (HEC)'], ['aku', 'AKU'],
    ['acca', 'ACCA'], ['ca', 'CA'], ['ielts', 'IELTS'], ['sat', 'SAT'],
  ];
  const cwd = process.cwd();
  const keep = process.argv[2];
  const dir = keep ? resolve(cwd, keep) : await mkdtemp(join(tmpdir(), 'boardly-crests-'));
  await mkdir(dir, { recursive: true });
  const realFetch = globalThis.fetch;
  const requests = [];
  const imageCount = pdf => (pdf.toString('latin1').match(/\/Subtype \/Image\b/g) || []).length;
  let missing = false;
  globalThis.fetch = async (resource, options) => {
    if (!resource.startsWith('/pdf-bank-logos/')) return realFetch(resource, options);
    requests.push(resource);
    if (missing) return new Response('', { status: 404 });
    return new Response(await readFile(join(root, 'public', resource)), {
      headers: { 'Content-Type': 'image/png' },
    });
  };
  process.chdir(dir);
  try {
    for (const [slug, university] of banks) {
      const title = `Cover_${slug}`;
      await exportTestToPdf({ ...opts, title, university, questions: opts.questions.slice(0, 2) });
      assert.equal(requests.at(-1), `/pdf-bank-logos/${slug}.png`);
      const pdf = await readFile(`${title}_Boardly.pdf`);
      // The first two images are the embedded Boardly lockup and print watermark.
      // A successful fetch adds a separate university crest.
      assert.ok(imageCount(pdf) > 2, slug);
      const paper = await extractText(new Uint8Array(pdf));
      assert.ok(paper.text[0].includes(university), slug);
      assert.match(paper.text[0], /2\s+MCQs/);
      assert.match(paper.text[0], /Not an official examination paper/);
      assert.match(paper.text[1], /Question stem 2/);
      assert.doesNotMatch(paper.text.join(' '), /UNPUBLISHED ANSWER EXPLANATION/);
    }
    missing = true;
    await exportTestToPdf({ ...opts, title: 'Offline', university: 'uni_nust_net', questions: opts.questions.slice(0, 2) });
    assert.equal(requests.at(-1), '/pdf-bank-logos/nust-net.png');
    const offline = await readFile('Offline_Boardly.pdf');
    assert.equal(imageCount(offline), 2, 'only the embedded brand mark and watermark remain offline');
    const paper = await extractText(new Uint8Array(offline));
    assert.match(paper.text[0], /NUST \(NET\)/);
  } finally {
    process.chdir(cwd);
    globalThis.fetch = realFetch;
    if (!keep) await rm(dir, { recursive: true, force: true });
  }
});

await test('browser export asks for quota only after rendering and never downloads a denied PDF', async () => {
  const initialDocument = globalThis.document;
  const initialCreate = URL.createObjectURL;
  const initialSetTimeout = globalThis.setTimeout;
  const order = [];
  try {
    globalThis.setTimeout = (cb, delay, ...args) => initialSetTimeout(cb, delay === 30_000 ? 1 : delay, ...args);
    URL.createObjectURL = blob => {
      assert.ok(blob.size > 1000);
      assert.equal(blob.type, 'application/pdf');
      order.push('serialized');
      return 'blob:test-pdf';
    };
    globalThis.document = {
      createElement: () => ({
        style: {},
        click: () => order.push('download'),
        remove: () => order.push('removed'),
      }),
      body: { appendChild: () => order.push('mounted') },
    };
    globalThis.__testPdfQuota = scope => {
      assert.equal(scope, 'question-paper');
      order.push('quota denied');
      return Promise.reject(new Error('Hourly limit reached'));
    };
    await assert.rejects(exportTestToPdf({ ...opts, questions: [] }), /No questions/);
    assert.deepEqual(order, []);
    await assert.rejects(exportTestToPdf({ ...opts, questions: opts.questions.slice(0, 2) }), /Hourly limit reached/);
    assert.deepEqual(order, ['serialized', 'mounted', 'quota denied', 'removed']);
    order.length = 0;
    globalThis.__testPdfQuota = scope => {
      assert.equal(scope, 'question-paper');
      order.push('quota approved');
    };
    await exportTestToPdf({ ...opts, questions: opts.questions.slice(0, 2) });
    assert.deepEqual(order, ['serialized', 'mounted', 'quota approved', 'download', 'removed']);
  } finally {
    delete globalThis.__testPdfQuota;
    if (initialDocument === undefined) delete globalThis.document;
    else globalThis.document = initialDocument;
    URL.createObjectURL = initialCreate;
    globalThis.setTimeout = initialSetTimeout;
  }
});

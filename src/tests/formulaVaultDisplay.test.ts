import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  stripLeadingChapterNumber,
  formatChapterTitleWithNumber,
  splitCompoundFormulaLatex,
  buildEnlargedFormulaPool,
  getFormulaTopicAccent,
  parseFormulaTags,
  normalizeFormulaRecord,
  computePdfQuotaStatus,
  formatPdfQuotaText,
} from '../utils/formulaVaultDisplay';
import { latexToReadablePdfMath } from '../utils/formulaPdfExporter';
import {
  generateFormulaImportTemplateCsv,
  parseFormulaImportInput,
} from '../services/formulaVaultService';

// 1. Duplicate chapter number prevention
assert.equal(stripLeadingChapterNumber('Number System', 1), 'Number System');
assert.equal(stripLeadingChapterNumber('1 Number System', 1), 'Number System');
assert.equal(stripLeadingChapterNumber('01. Number System', 1), 'Number System');
assert.equal(stripLeadingChapterNumber('01 - Number System', 1), 'Number System');
assert.equal(stripLeadingChapterNumber('Chapter 1: Number System', 1), 'Number System');
assert.equal(stripLeadingChapterNumber('1st Law of Motion', 1), '1st Law of Motion');
assert.equal(stripLeadingChapterNumber('2D Kinematics', 3), '2D Kinematics');

assert.equal(formatChapterTitleWithNumber(1, 'Number System'), '01 Number System');
assert.equal(formatChapterTitleWithNumber(1, '1 Number System'), '01 Number System');
assert.equal(formatChapterTitleWithNumber(14, '014. Percentages'), '14 Percentages');

// 2. Compound formula splitting for responsive wrapping (never splits inside braces/environments)
assert.deepEqual(
  splitCompoundFormulaLatex(
    '\\operatorname{HCF} = \\frac{\\operatorname{HCF}(\\text{numerators})}{\\operatorname{LCM}(\\text{denominators})}, \\qquad \\operatorname{LCM} = \\frac{\\operatorname{LCM}(\\text{numerators})}{\\operatorname{HCF}(\\text{denominators})}'
  ),
  [
    '\\operatorname{HCF} = \\frac{\\operatorname{HCF}(\\text{numerators})}{\\operatorname{LCM}(\\text{denominators})},',
    '\\operatorname{LCM} = \\frac{\\operatorname{LCM}(\\text{numerators})}{\\operatorname{HCF}(\\text{denominators})}',
  ]
);

assert.deepEqual(
  splitCompoundFormulaLatex(
    'u_{\\text{mp}} = \\sqrt{\\frac{2RT}{M}}, \\qquad u_{\\text{avg}} = \\sqrt{\\frac{8RT}{\\pi M}}, \\qquad u_{\\text{mp}} : u_{\\text{avg}} : u_{\\text{rms}} = 1 : 1.128 : 1.225'
  ),
  [
    'u_{\\text{mp}} = \\sqrt{\\frac{2RT}{M}},',
    'u_{\\text{avg}} = \\sqrt{\\frac{8RT}{\\pi M}},',
    'u_{\\text{mp}} : u_{\\text{avg}} : u_{\\text{rms}} = 1 : 1.128 : 1.225',
  ]
);

// Must NOT split inside \begin{cases}...\end{cases}
const casesLatex =
  'T(n) = \\begin{cases} \\Theta(n^{\\log_b a}) & \\text{if } a \\\\ \\Theta(f(n)) & \\text{if } b \\end{cases}';
assert.deepEqual(splitCompoundFormulaLatex(casesLatex), [casesLatex]);

// 3. Enlarged dialog pager pool builds full sorted chapter list (e.g. 21 formulas)
const chapter21 = Array.from({ length: 21 }, (_, idx) => ({
  id: `form_ch1_${idx + 1}`,
  formula_no: idx + 1,
  sort_order: idx + 1,
}));
const target = chapter21[6]; // formula #7 of 21
const pool = buildEnlargedFormulaPool(target, [...chapter21].reverse());
assert.equal(pool.length, 21);
assert.equal(pool.findIndex((f) => f.id === target.id), 6);

// Ensures target is included even if missing from candidates
const extraTarget = { id: 'form_extra', formula_no: 22, sort_order: 22 };
const mergedPool = buildEnlargedFormulaPool(extraTarget, chapter21);
assert.equal(mergedPool.length, 22);
assert.equal(mergedPool[21].id, 'form_extra');

// 4. Static regression checks on FormulaVaultPage.tsx & src/index.css
const rootDir = path.resolve(process.cwd());
const pageSrc = fs.readFileSync(
  path.join(rootDir, 'src/pages/formulas/FormulaVaultPage.tsx'),
  'utf8'
);
const cssSrc = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');

// Chapter button does not render `{chapter.chapter_no} {chapter.title}` next to the padded badge
assert.doesNotMatch(
  pageSrc,
  /\{chapter\.chapter_no\}\s+\{chapter\.title\}/,
  'Chapter button must not duplicate chapter_no next to the padded number badge'
);

// Formula of the Day no longer hardcodes `[formulaOfTheDay]` single-item pool
assert.doesNotMatch(
  pageSrc,
  /handleOpenEnlarged\(\s*formulaOfTheDay\s*,\s*\[formulaOfTheDay\]/,
  'Formula of the Day must load its full chapter pool instead of a 1-item array'
);
assert.match(
  pageSrc,
  /hydrateChapterPool:\s*true/,
  'Formula of the Day must hydrate its full chapter formula pool'
);

// Enlarged dialog uses FitFormulaMath variant="enlarged" and CSS does not fade-clip formula text
assert.match(
  pageSrc,
  /<FitFormulaMath[\s\S]*?variant="enlarged"/,
  'Enlarged dialog must use FitFormulaMath with variant="enlarged"'
);
assert.doesNotMatch(
  cssSrc,
  /\.formula-math-scroll--overflow/,
  'Right-edge fade mask must not clip formula text'
);

// 5. Hierarchy, tags, topic accents, and fallback normalization
assert.deepEqual(parseFormulaTags('#division | remainder | #Division | '), ['division', 'remainder']);
assert.match(getFormulaTopicAccent('Divisors'), /^#[0-9a-f]{6}$/i);
const legacyNorm = normalizeFormulaRecord(
  {
    id: 'f1',
    category_id: 'cat_math',
    chapter_id: 'ch_1',
    formula_no: 2,
    title: 'Quadratic Formula',
    formula_latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    plain_text: '',
    note: 'Discriminant >= 0 for real roots',
    status: 'live',
    sort_order: 2,
    is_render_valid: 1,
    render_error: '',
    search_text: '',
    created_at: '',
    updated_at: '',
  },
  { subjectName: 'Mathematics', chapterTitle: '01 Quadratic Equations', chapterNo: 1 }
);
assert.equal(legacyNorm.subject, 'Mathematics');
assert.equal(legacyNorm.chapter, 'Quadratic Equations');
assert.equal(legacyNorm.topic, 'Quadratic Equations');
assert.equal(legacyNorm.subtopic, 'General');

// 6. Rolling-hour PDF quota math (Free=0, Pro=2, Plus=5, Max=10)
const now = 1_700_000_000_000;
const freeQ = computePdfQuotaStatus('free', [], now);
assert.equal(freeQ.limit, 0);
assert.equal(freeQ.left, 0);
assert.equal(formatPdfQuotaText(freeQ), 'PDF downloads require Pro, Plus, or Max');

const proQ0 = computePdfQuotaStatus('pro', [], now);
assert.equal(proQ0.limit, 2);
assert.equal(proQ0.left, 2);
assert.equal(formatPdfQuotaText(proQ0), '2 of 2 PDF downloads left this hour');

const proQ2 = computePdfQuotaStatus('pro', [now - 10 * 60_000, now - 5 * 60_000], now);
assert.equal(proQ2.left, 0);
assert.equal(proQ2.nextInMin, 50);
assert.equal(formatPdfQuotaText(proQ2), '0 of 2 PDF downloads left this hour · next in 50 min');

const plusQ1 = computePdfQuotaStatus('plus', [now - 20 * 60_000], now);
assert.equal(plusQ1.limit, 5);
assert.equal(plusQ1.left, 4);
assert.equal(formatPdfQuotaText(plusQ1), '4 of 5 PDF downloads left this hour');

const maxQ1 = computePdfQuotaStatus('max', [now - 20 * 60_000], now);
assert.equal(maxQ1.limit, 10);
assert.equal(maxQ1.left, 9);
assert.equal(formatPdfQuotaText(maxQ1), '9 of 10 PDF downloads left this hour');

// Expired download (> 60 min ago) restores quota
const proExpired = computePdfQuotaStatus('pro', [now - 61 * 60_000], now);
assert.equal(proExpired.left, 2);

// 7. Unicode math conversion for PDF (no raw x^2 or sqrt(5))
assert.equal(latexToReadablePdfMath('x^2 + \\sqrt{5}'), 'x² + √(5)');
assert.equal(latexToReadablePdfMath('\\frac{n(n+1)}{2}'), '(n(n+1))/2');

// 8. New 9-column CSV schema template and parser
const tpl = generateFormulaImportTemplateCsv('Mathematics');
assert.match(tpl, /^subject,chapter,topic,subtopic,title,formula,note,tags,order\n/);

const parsed = parseFormulaImportInput(
  [
    'subject,chapter,topic,subtopic,title,formula,note,tags,order',
    'Mathematics,Number theory,HCF & LCM,,Division Algorithm,"a = bq + r","Remainder < divisor","#division|remainder",1',
    'Physics,Kinematics,Motion,Linear,First Equation,"v = u + at",SI units,motion|suvat,2',
    'Physics,Kinematics,,Linear,Missing Topic,"s = ut",,,3',
  ].join('\n'),
  { lockedCategoryName: 'Mathematics' }
);
assert.equal(parsed.validCount, 2);
assert.equal(parsed.invalidCount, 1);
assert.equal(parsed.rows[0].subtopic, 'General');
assert.equal(parsed.rows[0].tags, 'division|remainder');
assert.equal(parsed.rows[1].subject, 'Physics');
assert.equal(parsed.rows[1].topic, 'Motion');
assert.equal(parsed.rows[1].subtopic, 'Linear');
assert.match(parsed.rows[2].error || '', /topic/i);

console.log('formulaVaultDisplay tests passed!');

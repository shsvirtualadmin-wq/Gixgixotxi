import { UET_ECAT_SCORING } from './ecatScoring.ts';
// Scope the actual Boardly MCQ bank to the selected admission paper. A source
// confirms subjects; it does not make a Boardly practice set an official exam.
export type PaperEvidence = 'official-subjects' | 'partial-practice' | 'unverified';

export interface PaperSection {
  label: string;
  aliases: readonly string[];
  count?: number;
  marks?: number;
  penalty?: number;
}
export interface UniversityPaper {
  id: string;
  label: string;
  sections: readonly PaperSection[];
  minutes?: number;
  evidence: PaperEvidence;
  source: string;
  note?: string;
}
type UniversityIdentity = string | { slug?: string; id?: string; name?: string };

const subject = (label: string, aliases: string[] = []) => (count?: number, marks?: number, penalty?: number): PaperSection =>
  ({ label, aliases: [label, ...aliases], count, marks, penalty });

const math = subject('Mathematics', ['Math', 'Maths', 'Mathmatics']);
const basic = subject('Basic Mathematics', ['Basic Math']);
const advanced = subject('Advanced Mathematics', ['Advanced Math', 'Advance Math']);
const phy = subject('Physics');
const chem = subject('Chemistry');
const comp = subject('Computer Science', ['Computer', 'Computer Sci', 'CS', 'Computer Studies']);
const bio = subject('Biology');
const eng = subject('English', ['English Language', 'English Comprehension', 'Verbal Ability', 'English (Verbal)', 'Verbal Reasoning']);
const ana = subject('Analytical Reasoning', ['Analytical', 'Analytical Skills & IQ', 'IQ', 'Intelligence', 'Analytical Skills']);
const logical = subject('Logical Reasoning', ['Logic', 'Analytical Reasoning', 'Analytical']);
const quant = subject('Quantitative Reasoning', ['Quantitative', 'Quantitative / Math', 'Quantitative Mathematics']);
const stats = subject('Statistics');
const sr = subject('Science Reasoning');
const mr = subject('Mathematical Reasoning', ['Mathematics', 'Quantitative Reasoning']);
const paper = (id: string, label: string, source: string, sections: PaperSection[], options: Partial<Pick<UniversityPaper, 'note' | 'minutes' | 'evidence'>> = {}): UniversityPaper =>
  ({ id, label, source, sections, evidence: 'official-subjects', ...options });

const nat = 'https://nts.org.pk/Products/NTSNAT/nat-paper-pattern.php';
const natTracks = (source = nat) => [
  paper('pre-engineering', 'Pre-Engineering (NAT-IE)', source, [eng(20), ana(20), quant(20), phy(10), chem(10), math(10)], { minutes: 120 }),
  paper('ics', 'ICS (NAT-ICS)', source, [eng(20), ana(20), quant(20), phy(10), comp(10), math(10)], { minutes: 120 }),
  paper('pre-medical', 'Pre-Medical (NAT-IM)', source, [eng(20), ana(20), quant(20), phy(8), chem(8), bio(14)], { minutes: 120 }),
  paper('general-science', 'General Science (NAT-IGS)', source, [eng(20), ana(20), quant(20), math(10), stats(10), subject('Economics')(10)], { minutes: 120 }),
  paper('arts-humanities', 'Arts & Humanities (NAT-IA)', source, [eng(20), ana(20), quant(20), subject('Islamiyat / Ethics', ['Islamiat', 'Islamic Studies', 'Ethics'])(10), subject('Pakistan Studies')(10), subject('General Knowledge')(10)], { minutes: 120 }),
  paper('commerce', 'Commerce (NAT-ICOM)', source, [eng(20), ana(20), quant(20), subject('Accounting')(10), subject('Commerce')(10), subject('Economics')(10)], { minutes: 120 }),
];

const ecatSource = 'https://ecat.uet.edu.pk/general/ecat';
const ecat = (id: string, label: string, a: typeof math, b: typeof math, c: typeof math) =>
  paper(id, label, ecatSource, [eng(10, UET_ECAT_SCORING.correctMarks, UET_ECAT_SCORING.wrongPenalty), a(30, UET_ECAT_SCORING.correctMarks, UET_ECAT_SCORING.wrongPenalty), b(30, UET_ECAT_SCORING.correctMarks, UET_ECAT_SCORING.wrongPenalty), c(30, UET_ECAT_SCORING.correctMarks, UET_ECAT_SCORING.wrongPenalty)], { minutes: 100 });
const nedSource = 'https://www.neduet.edu.pk/sites/default/files/Admissions-2026/FAQ.pdf#page=6';
const ned = (id: string, label: string, a: typeof math, b: typeof math, c: typeof math) =>
  paper(id, label, nedSource, [eng(25, 1, 0), a(25, 1, 0), b(25, 1, 0), c(25, 1, 0)], { note: 'Published as four equal-mark sections; Boardly uses up to 25 MCQs per section.' });
const pieasSource = 'https://admissions.pieas.edu.pk/Admissions/Contents/WrittenTestPatternforBSPrograms2025.pdf';
const pieas = (id: string, label: string, sections: PaperSection[], note?: string) =>
  paper(id, label, pieasSource, sections.map((section) => ({ ...section, marks: 1, penalty: 0 })),
    { minutes: 180, note: note ?? '2025 guide linked from the 2026 admissions page. Boardly grades one practice point per correct answer, with no penalty.' });
const airSource = 'https://webdata.au.edu.pk/Pages/Admission/prepare_adm_test.aspx';
const air = (id: string, label: string, subjects: PaperSection[]) =>
  paper(id, label, airSource, subjects, { note: 'Boardly uses the published percentages as a 100-question practice target.' });
const nustSource = 'https://nust.edu.pk/admissions/undergraduates/subjects-included-in-net-with-weightings';
const bahriaSource = 'https://www.bahria.edu.pk/page/PageTemplate4?WebsiteID=1&pageContentId=4663';
const unverified = (id: string, label: string, source: string, sections: PaperSection[], note: string) =>
  paper(id, label, source, sections, { evidence: 'unverified', note });

// Every listed Boardly bank has an evidence decision, including the banks where
// the bank covers only a subset of a qualification or the admitting body has
// not confirmed a current pattern that matches Boardly's questions.
export const UNIVERSITY_PAPERS: Readonly<Record<string, readonly UniversityPaper[]>> = {
  'fast-nuces': [
    paper('engineering-computing', 'FAST Engineering & Computing', 'https://www.nu.edu.pk/Admissions/TestPattern',
      [advanced(50), basic(20), ana(20), eng(10)],
      { note: 'The published section weights are not an official question count. This is a 100-question Boardly target.' }),
  ],
  'nust-net': [
    paper('engineering-computing', 'NET Engineering & Computing', nustSource, [math(100, 1, 0), phy(60, 1, 0), eng(40, 1, 0)], { minutes: 180 }),
    paper('applied-sciences', 'NET Applied Sciences (Pre-Medical)', nustSource, [bio(100, 1, 0), chem(60, 1, 0), eng(40, 1, 0)], { minutes: 180 }),
    paper('natural-sciences', 'NET Natural Sciences', nustSource, [math(100, 1, 0), eng(100, 1, 0)], { minutes: 180 }),
    paper('business-social-sciences', 'NET Business Studies & Social Sciences', nustSource, [quant(100, 1, 0), eng(100, 1, 0)], { minutes: 180 }),
    paper('architecture', 'NET Architecture & Industrial Design', nustSource, [subject('Design Aptitude')(100, 1, 0), math(60, 1, 0), eng(40, 1, 0)], { minutes: 180 }),
  ],
  giki: [
    paper('engineering-computing', 'GIKI Engineering & Computing', 'https://giki.edu.pk/admissions/admissions-undergraduates/admission-selection/',
      [math(30, 3, 1), phy(30, 3, 1), eng(20, 1, 0)], { note: 'Subjects verified; timing and scoring shown here are Boardly practice defaults.' }),
  ],
  comsats: natTracks('https://lahore.comsats.edu.pk/new/frequently-asked-questions'),
  'lums-lcat': [
    paper('lcat', 'LCAT Math & Verbal', 'https://nop.lums.edu.pk/faqs-nop', [math(), eng()],
      { minutes: 160, note: 'LCAT has two Math and two Verbal sections. This practice groups them by subject.' }),
  ],
  'iba-karachi': [
    paper('fall-2027', 'IBA Undergraduate (Fall 2027)', 'https://admissions.iba.edu.pk/aptitude-test-syllabus/syllabus-aptitude-test-undergraduate-programs-rev1.pdf',
      [math(), eng()], { note: 'Fall 2027 undergraduate syllabus; no third test subject is included.' }),
  ],
  'uet-ecat': [
    ecat('pre-engineering', 'Pre-Engineering', math, phy, chem),
    ecat('ics-physics', 'ICS (Physics)', math, phy, comp),
    ecat('ics-statistics', 'ICS (Statistics)', math, stats, comp),
    ecat('pre-medical', 'Pre-Medical', bio, phy, chem),
    ecat('math-stats-physics', 'Mathematics, Statistics & Physics', math, stats, phy),
  ],
  pieas: [
    pieas('pre-engineering', 'Pre-Engineering', [eng(10), math(30), phy(30), chem(30)]),
    pieas('ics', 'ICS (Physics)', [eng(10), math(30), phy(30), comp(30)]),
    pieas('pre-medical', 'Pre-Medical (PIEAS paper)', [eng(10), subject('SSC Mathematics', ['SSC Math', 'Matric Mathematics'])(30), phy(30), chem(30)],
      'PIEAS specifies SSC-level Mathematics instead of Biology for this paper.'),
    pieas('general-science', 'General Science (PIEAS paper)', [eng(10), math(60), subject('SSC Physics', ['Matric Physics'])(30)],
      'PIEAS specifies SSC-level Physics for this paper, not generic HSSC Physics.'),
  ],
  'air-university': [
    air('pre-engineering', 'Pre-Engineering (AU-CBT)', [eng(20), ana(25), quant(25), phy(10), chem(10), math(10)]),
    air('ics', 'ICS (AU-CBT)', [eng(20), ana(25), quant(25), phy(10), comp(10), math(10)]),
    air('pre-medical', 'Pre-Medical (AU-CBT)', [eng(20), ana(25), quant(15), phy(10), chem(10), bio(20)]),
  ],
  'bahria-university': [
    paper('computing-engineering', 'BUET Computing & Engineering', bahriaSource, [eng(30, 1, 0), quant(15, 1, 0), ana(15, 1, 0), phy(10, 1, 0), math(30, 1, 0)],
      { minutes: 120, note: 'Computer Science, Electrical Engineering, Computer Engineering and Software Engineering. Other programs may follow a different paper.' }),
  ],
  'ned-university': [
    ned('pre-engineering', 'Pre-Engineering', math, phy, chem),
    ned('ics-physics', 'ICS (Physics)', math, phy, comp),
    ned('ics-statistics', 'ICS (Statistics)', math, stats, comp),
    ned('pre-medical', 'Pre-Medical', bio, phy, chem),
  ],
  // An existing generic ECAT alias is not allowed to inherit a different bank's rows.
  tcat: [
    ...([
      ['pre-engineering', 'TCAT Pre-Engineering practice', chem],
      ['ics', 'TCAT ICS practice', comp],
    ] as const).map(([id, label, elective]) => paper(
      id, label, 'https://admissions.uettaxila.edu.pk/Admission_Eligibility.php',
      [math(undefined, 1, 0), phy(undefined, 1, 0), elective(undefined, 1, 0), eng(undefined, 1, 0)],
      { evidence: 'partial-practice', minutes: 90,
        note: 'UET Taxila accepts TCAT, ECAT or an approved equivalent for applicable programs. This Boardly practice set uses one point per correct answer, no penalty, and a 90-minute default. These are not official TCAT marks or timing.' },
    )),
  ],
  mdcat: [
    paper('pmdc-2026', 'PM&DC MDCAT 2026', 'https://www.pmdc.pk/Publication/Syllabus',
      [bio(81, 1, 0), chem(45, 1, 0), phy(36, 1, 0), eng(9, 1, 0), logical(9, 1, 0)],
      { minutes: 180, note: 'PM&DC 2026: 180 questions across five sections. Boardly’s timer is a practice default.' }),
  ],
  nums: [
    paper('paper-one', 'NUMS Paper I', 'https://numspak.edu.pk/upload/media/2026-NUMS-Updated-MDCAT-TOS-2026_1779075557.pdf',
      [bio(), chem(), phy(), eng()], { evidence: 'partial-practice', note: 'Paper I subjects only; the separate psychological test is not represented.' }),
  ],
  etea: [
    unverified('legacy-medical', 'Legacy medical study scope', 'https://etea.edu.pk/', [bio(), chem(), phy(), eng()],
      'This bank contains older medical-style practice. It is not the current ETEA engineering test or PM&DC MDCAT.'),
  ],
  'nts-nat': natTracks(),
  'usat-hec': [
    paper('common-aptitude', 'USAT shared aptitude', 'https://www.hec.gov.pk/english/services/students/etc/Pages/Content-WeightagesSyllabus.aspx',
      [subject('Verbal Reasoning', ['English', 'Verbal'])(20), quant(25)],
      { evidence: 'partial-practice', note: 'Only the shared Verbal and Quantitative portions are stocked as this practice. Stream-specific papers and writing are not represented.' }),
  ],
  aku: [
    paper('mbbs', 'AKU MBBS entry test', 'https://www.aku.edu/admissions/mbbs/Pages/home.aspx', [bio(), chem(), phy(), sr(), mr()],
      { note: 'Exclude the legacy English rows: current MBBS admission materials list Sciences and Reasoning components.' }),
  ],
  sat: [
    paper('digital-sat', 'Digital SAT practice', 'https://satsuite.collegeboard.org/sat/whats-on-the-test/structure',
      [subject('Reading and Writing', ['Reading & Writing', 'SAT Reading', 'SAT Writing', 'Reading', 'Writing'])(54), subject('Mathematics', ['SAT Math', 'Math'])(44)], { minutes: 134 }),
  ],
  ielts: [
    paper('reading', 'IELTS Academic Reading practice', 'https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-reading/',
      [subject('Reading', ['Academic Reading', 'IELTS Academic Reading'])()], { evidence: 'partial-practice', minutes: 60, note: 'MCQ reading practice only, not a band-scored full IELTS exam.' }),
  ],
  acca: [
    paper('bt', 'Applied Knowledge: Business and Technology', 'https://www.accaglobal.com/pk/en/student/getting-started/acca-qualification-structure.html', [subject('Business and Technology (BT)', ['Business and Technology', 'BT', 'BT Business and Technology'])()], { evidence: 'partial-practice' }),
    paper('ma', 'Applied Knowledge: Management Accounting', 'https://www.accaglobal.com/pk/en/student/getting-started/acca-qualification-structure.html', [subject('Management Accounting (MA)', ['Management Accounting', 'MA', 'MA Management Accounting'])()], { evidence: 'partial-practice' }),
    paper('fa', 'Applied Knowledge: Financial Accounting', 'https://www.accaglobal.com/pk/en/student/getting-started/acca-qualification-structure.html', [subject('Financial Accounting (FA)', ['Financial Accounting', 'FA', 'FA Financial Accounting'])()], { evidence: 'partial-practice' }),
  ],
  ca: [
    paper('prc-01', 'PRC-01 Fundamentals of Accounting', 'https://icap.org.pk/students/study-resources/education-scheme-2025/study-resources/', [subject('PRC-01 - Fundamentals of Accounting', ['Fundamentals of Accounting', 'PRC-1 Fundamentals of Accounting'])()], { evidence: 'partial-practice' }),
    paper('prc-02', 'PRC-02 Quantitative Analysis for Business', 'https://icap.org.pk/students/study-resources/education-scheme-2025/study-resources/', [subject('PRC-02 - Quantitative Analysis for Business', ['Quantitative Analysis for Business', 'PRC-2 Quantitative Analysis for Business', 'CA Pakistan PRC-2: Quantitative Methods'])()], { evidence: 'partial-practice' }),
    paper('prc-03', 'PRC-03 Business and Economic Insights', 'https://icap.org.pk/students/study-resources/education-scheme-2025/study-resources/', [subject('PRC-03 – Business and Economic Insights', ['Business and Economic Insights', 'PRC-3 Business and Economic Insights'])()], { evidence: 'partial-practice' }),
  ],
};

export function paperKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const BANK_ALIASES: Readonly<Record<string, string>> = {
  fast: 'fast-nuces', nust: 'nust-net', net: 'nust-net',
  lums: 'lums-lcat', lcat: 'lums-lcat', iba: 'iba-karachi', ned: 'ned-university',
  ecat: 'uet-ecat', uet: 'uet-ecat', 'pmdc-mdcat': 'mdcat',
  'aga-khan-university': 'aku', 'aga-khan': 'aku',
  air: 'air-university', bahria: 'bahria-university', nat: 'nts-nat', usat: 'usat-hec',
};

export function canonicalUniversityBankAlias(raw: string): string {
  const key = paperKey(raw).replace(/^uni-/, '');
  return Object.hasOwn(BANK_ALIASES, key) ? BANK_ALIASES[key] : key;
}

export function universityPaperBankKey(bank: UniversityIdentity | null | undefined): string {
  if (!bank) return '';
  const candidates = typeof bank === 'string' ? [bank] : [bank.slug, bank.id, bank.name];
  for (const raw of candidates) {
    if (!raw) continue;
    const aliased = canonicalUniversityBankAlias(raw);
    if (Object.hasOwn(UNIVERSITY_PAPERS, aliased)) return aliased;
  }
  return '';
}

export function getUniversityPapers(bank: UniversityIdentity | null | undefined): readonly UniversityPaper[] {
  return UNIVERSITY_PAPERS[universityPaperBankKey(bank)] ?? [];
}

export function resolveUniversityPaper(bank: UniversityIdentity | null | undefined, id?: string | null): UniversityPaper | null {
  const papers = getUniversityPapers(bank);
  if (id) return papers.find((option) => option.id === id) ?? null;
  return papers.length === 1 ? papers[0] : null;
}

export function findPaperSection(paper: UniversityPaper | null, bankSubject: string): PaperSection | undefined {
  const key = paperKey(bankSubject);
  return paper?.sections.find((section) => section.aliases.some((alias) => paperKey(alias) === key));
}

export function restrictPaperTopics<T extends { subject: string }>(paper: UniversityPaper, topics: readonly T[]): T[] {
  return topics.filter(({ subject }) => Boolean(findPaperSection(paper, subject)));
}

export function missingPaperSections(paper: UniversityPaper, topics: readonly { subject: string; total: number }[]): PaperSection[] {
  return paper.sections.filter((section) => !topics.some(({ subject, total }) => total > 0 && findPaperSection(paper, subject) === section));
}

export interface PaperBankSubject {
  subject: string;
  total: number;
  topics: readonly { topic: string; count: number }[];
}

export interface PaperDraw {
  subject: string;
  topic?: string;
  limit: number;
  section?: PaperSection;
}

export function namedPaperFilter(value?: string): string | undefined {
  const v = value?.trim();
  return v && !['all', 'all subjects', 'all topics', 'any'].includes(v.toLowerCase()) ? v : undefined;
}

/** Never create a query without an exact subject. A missing section is not
 * permission to refill from the rest of the bank. */
export function buildPaperDraws(
  paper: UniversityPaper | null,
  inventory: readonly PaperBankSubject[],
  filters: { subject?: string; topic?: string; cap?: number } = {},
): PaperDraw[] {
  const selectedSubject = namedPaperFilter(filters.subject);
  const selectedTopic = namedPaperFilter(filters.topic);
  if ((!paper || selectedTopic) && !selectedSubject) return [];
  const eligible = inventory.flatMap((row) => {
    if (selectedSubject && paperKey(row.subject) !== paperKey(selectedSubject)) return [];
    // These values would be interpreted as an unscoped query by fetchMcqs.
    if (!namedPaperFilter(row.subject)) return [];
    const section = findPaperSection(paper, row.subject);
    if (paper && !section) return [];
    const topic = selectedTopic ? row.topics.find((entry) => paperKey(entry.topic) === paperKey(selectedTopic)) : undefined;
    if (selectedTopic && !topic) return [];
    const available = Math.max(0, Math.trunc(topic?.count ?? row.total));
    return available > 0 ? [{ subject: row.subject, topic: topic?.topic, section, available, limit: 0 }] : [];
  });
  const declaredTotal = paper?.sections.reduce((sum, s) => sum + (s.count ?? 0), 0) ?? 0;
  const cap = filters.cap ?? (!selectedSubject && declaredTotal > 0 ? declaredTotal : 100);
  const sectionCounts = new Map<PaperSection, number>();
  let count = 0;
  while (count < cap) {
    let advanced = false;
    for (const row of eligible) {
      if (count >= cap) break;
      const allocated = row.section ? sectionCounts.get(row.section) ?? 0 : 0;
      if (row.limit >= row.available || (!selectedSubject && row.section?.count !== undefined && allocated >= row.section.count)) continue;
      row.limit += 1;
      if (row.section) sectionCounts.set(row.section, allocated + 1);
      count += 1;
      advanced = true;
    }
    if (!advanced) break;
  }
  return eligible.filter((row) => row.limit > 0).map(({ subject, topic, section, limit }) => ({ subject, topic, section, limit }));
}

export async function executePaperDraws<T extends { id: string; subject: string; topic?: string | null; university_id?: string | null }>(
  universityId: string,
  draws: readonly PaperDraw[],
  fetchExact: (draw: PaperDraw) => Promise<readonly T[]>,
): Promise<T[]> {
  if (!universityId || draws.length === 0) return [];
  const results = await Promise.all(draws.map(async (draw) => {
    const rows = await fetchExact(draw);
    return rows.filter((row) =>
      row.university_id === universityId &&
      paperKey(row.subject) === paperKey(draw.subject) &&
      (!draw.topic || paperKey(row.topic ?? '') === paperKey(draw.topic))
    ).slice(0, draw.limit);
  }));
  return [...new Map(results.flat().map((row) => [row.id, row])).values()];
}

/** Mixed native-bank practice is separate from verified paper draws. The caller
 * must explicitly choose it only for banks with no configured official paper. */
export function nativeMixedPracticeCount(inventory: readonly PaperBankSubject[], cap = 100): number {
  const counts = new Map<string, number>();
  for (const row of inventory) {
    const key = paperKey(row.subject);
    if (!key || !Number.isFinite(row.total)) continue;
    counts.set(key, Math.max(counts.get(key) ?? 0, Math.max(0, Math.floor(row.total))));
  }
  return Math.min(Number.isFinite(cap) ? Math.max(0, Math.min(100, Math.floor(cap))) : 0,
    [...counts.values()].reduce((sum, total) => sum + total, 0));
}

export async function executeNativeMixedPractice<T extends { id: string; university_id?: string | null }>(
  universityId: string, limit: number, fetchBank: (limit: number) => Promise<readonly T[]>,
): Promise<T[]> {
  const id = universityId.trim();
  if (!id || ['all', 'all subjects', 'all topics', 'any', 'general', 'mixed'].includes(id.toLowerCase())
      || !Number.isInteger(limit) || limit < 1 || limit > 100) return [];
  const rows = await fetchBank(limit);
  return [...new Map(rows.filter(row => row.id && row.university_id === id)
    .map(row => [row.id, row])).values()].slice(0, limit);
}

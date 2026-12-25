import type { D1McqRow, D1UniversityRow } from '../constants/d1Universities';
import { paperKey, type PaperBankSubject } from '../constants/universityTracks';

type SubjectFamily = 'math' | 'english' | 'reasoning' | 'physics' | 'chemistry' | 'biology' | 'computing';
type SourceRule = { slug: string; families: readonly SubjectFamily[] };
export interface LinkedSourcePlan { bank: D1UniversityRow; families: readonly SubjectFamily[] }
export interface LinkedSourceInventory { bank: D1UniversityRow; subjects: PaperBankSubject[]; total: number }
export interface LinkedDraw { subject: string; topic?: string; limit: number }

const APTITUDE: readonly SubjectFamily[] = ['math', 'english', 'reasoning'];
const ENGINEERING: readonly SubjectFamily[] = ['math', 'physics', 'english'];
const SCIENCE: readonly SubjectFamily[] = ['biology', 'chemistry', 'physics'];
const APTITUDE_BANKS = new Set([
  'kiet', 'university-of-turbat', 'university-of-sindh', 'university-of-lahore',
  'iobm', 'szabist', 'sukkur-iba', 'aror-university', 'university-of-management-and-technology',
  'habib-university', 'university-of-karachi', 'university-of-the-punjab', 'ksbl',
  'bahauddin-zakariya-university', 'iqra-university', 'bnu', 'numl',
  'sabs-university', 'lums-lcat', 'iba-karachi', 'nts-nat', 'usat-hec',
]);
const ENGINEERING_BANKS = new Set([
  'muet', 'sir-syed-university', 'sir-syed-case', 'uajk', 'cust', 'itu', 'ntu',
  'gu-tech', 'fast-nuces', 'nust-net', 'giki', 'uet-ecat', 'pieas', 'comsats',
  'air-university', 'bahria-university', 'ned-university', 'tcat',
]);
// The source lists are intentional, never a global-bank fallback. The
// learner's existing subject inventory is further intersected before use.
const VERIFIED_EMPTY_SCOPE: Readonly<Record<string, readonly SubjectFamily[]>> = {
  kiet: APTITUDE,
  'university-of-turbat': APTITUDE,
  'university-of-sindh': APTITUDE,
};

export function linkedSubjectFamily(raw: string): SubjectFamily | undefined {
  const key = paperKey(raw);
  if (['mathematics','math','maths','mathmatics','basic-math','basic-mathematics','advanced-math','advanced-mathematics','advance-math','quantitative','quantitative-reasoning','quantitative-mathematics','quantitative-math','mathematical-reasoning','business-mathematics','sat-math','act-math','act-mathematics'].includes(key)) return 'math';
  if (['english','english-language','english-comprehension','english-verbal','verbal-ability','verbal-reasoning','reading-and-writing','reading-writing','sat-reading','sat-writing','reading','writing','act-english','act-reading'].includes(key)) return 'english';
  if (['analytical','analytical-reasoning','analytical-skills','analytical-skills-iq','logical','logic','logical-reasoning','intelligence','iq','general-aptitude','iq-and-general-knowledge'].includes(key)) return 'reasoning';
  if (key === 'physics') return 'physics';
  if (key === 'chemistry') return 'chemistry';
  if (key === 'biology') return 'biology';
  if (['computer-science','computer','computer-studies','computer-sci','cs'].includes(key)) return 'computing';
  return undefined;
}

function sourceRules(slug: string, observed: ReadonlySet<SubjectFamily>): SourceRule[] {
  if (APTITUDE_BANKS.has(slug)) {
    const aptitude = {slug: slug === 'nts-nat' ? 'iba-karachi' : 'nts-nat', families: APTITUDE};
    if (SCIENCE.some(family=>observed.has(family)) && !['iba-karachi','nts-nat','lums-lcat','usat-hec'].includes(slug)) {
      return [aptitude, {slug:'mdcat',families:SCIENCE}];
    }
    return [aptitude, {slug:slug === 'iba-karachi' ? 'usat-hec' : 'iba-karachi', families:APTITUDE}];
  }
  if (ENGINEERING_BANKS.has(slug)) {
    if (observed.has('chemistry') && slug !== 'uet-ecat') return [
      {slug:'uet-ecat',families:[...ENGINEERING,'chemistry']},
      {slug:slug==='fast-nuces'?'nust-net':'fast-nuces',families:['math','english','reasoning','computing']},
    ];
    return [
      {slug:slug==='nust-net'?'uet-ecat':'nust-net',families:ENGINEERING},
      {slug:slug==='fast-nuces'?'nts-nat':'fast-nuces',families:['math','english','reasoning','computing']},
    ];
  }
  if (slug === 'mdcat') return [{slug:'nums',families:[...SCIENCE,'english']}];
  if (slug === 'nums') return [{slug:'mdcat',families:[...SCIENCE,'english']}];
  if (slug === 'aku') return [{slug:'mdcat',families:SCIENCE}];
  if (slug === 'act') return [{slug:'sat',families:['math','english']}];
  if (slug === 'sat') return [{slug:'act',families:['math','english']}];
  // Different professional qualifications, unsupported exams, and
  // IELTS remain separate rather than being inflated with unrelated items.
  return [];
}

export function linkedSourcePlans(
  target: Pick<D1UniversityRow,'id'|'slug'|'mcq_count'>,
  targetSubjects: readonly Pick<PaperBankSubject,'subject'|'total'>[],
  banks: readonly D1UniversityRow[],
): LinkedSourcePlan[] {
  const observed = new Set(targetSubjects.filter(s => s.total > 0).map(s => linkedSubjectFamily(s.subject)).filter((s): s is SubjectFamily => !!s));
  // A few published undergraduate test patterns explicitly confirm shared
  // aptitude subjects even when a brand-new bank has no own questions.
  for (const family of VERIFIED_EMPTY_SCOPE[target.slug] ?? []) observed.add(family);
  const seen = new Set<string>();
  return sourceRules(target.slug, observed).flatMap(rule => {
    const bank = banks.find(b => b.slug === rule.slug && b.id !== target.id && b.mcq_count > 0);
    const families = rule.families.filter(family => observed.has(family));
    if (!bank || !families.length || seen.has(bank.id)) return [];
    seen.add(bank.id);
    return [{bank,families}];
  }).slice(0,2);
}

/** Only exact declared source subject counts; never use a source's total
 * university count or introduce fake MCQ ownership. */
export function restrictLinkedInventory(plan: LinkedSourcePlan, inventory: readonly PaperBankSubject[]): LinkedSourceInventory {
  const seen = new Set<string>();
  const subjects = inventory.filter(row => {
    const family = linkedSubjectFamily(row.subject);
    const key = paperKey(row.subject);
    if (!family || !plan.families.includes(family) || seen.has(key) ||
        !Number.isSafeInteger(row.total) || row.total <= 0) return false;
    seen.add(key);
    return true;
  }).map(row => ({...row,topics: row.topics.filter(t => t.topic.trim() && Number.isSafeInteger(t.count) && t.count > 0)}));
  return {bank:plan.bank,subjects,total:subjects.reduce((sum,row)=>sum+row.total,0)};
}

/** At most four exact eligible subjects per fresh mixed practice draw;
 * pagination of source chapters is already handled by Study Mode. */
export function buildLinkedDraws(source: LinkedSourceInventory, opts: {subject?:string;topic?:string;cap?:number} = {}): LinkedDraw[] {
  const cap = Math.min(40,Math.max(0,Math.trunc(opts.cap ?? 24)));
  if (!cap || (opts.topic && !opts.subject)) return [];
  const eligible = source.subjects.filter(s=>!opts.subject || s.subject === opts.subject).flatMap(s=>{
    const topic = opts.topic ? s.topics.find(t=>t.topic===opts.topic) : undefined;
    if (opts.topic && !topic) return [];
    return [{subject:s.subject,topic:topic?.topic,available:topic?.count ?? s.total,limit:0}];
  }).slice(0,4);
  let count=0;
  while(count<cap) {
    let changed=false;
    for(const row of eligible) {
      if(count>=cap) break;
      if(row.limit<row.available) {row.limit++;count++;changed=true;}
    }
    if(!changed) break;
  }
  return eligible.filter(row=>row.limit>0).map(({subject,topic,limit})=>({subject,topic,limit}));
}

function stemKey(row: D1McqRow): string {
  return row.question.trim().toLowerCase().replace(/\s+/g,' ');
}

/** Reject wrong-bank/wrong-subject rows even if a backend ever falls back. */
export async function executeLinkedDraws(
  source: LinkedSourceInventory,
  draws: readonly LinkedDraw[],
  fetchExact: (draw:LinkedDraw)=>Promise<readonly D1McqRow[]>,
): Promise<D1McqRow[]> {
  if (!source.subjects.length) return []; // source has already been restricted
  const safeDraws = draws.filter(d=>source.subjects.some(s=>s.subject===d.subject&&(!d.topic||s.topics.some(t=>t.topic===d.topic)))&&Number.isSafeInteger(d.limit)&&d.limit>0&&d.limit<=40).slice(0,4);
  const result: D1McqRow[] = [];
  const seenIds=new Set<string>(), seenStems=new Set<string>();
  for(const draw of safeDraws) {
    // Sequential per source, no burst of many queries to seven databases.
    const rows = await fetchExact(draw);
    for(const q of rows.slice(0,draw.limit)) {
      if(q.university_id!==source.bank.id||q.subject!==draw.subject||(draw.topic&&q.topic!==draw.topic)||
         !q.id||!q.question?.trim()||!['A','B','C','D'].includes(q.correct_answer)||seenIds.has(q.id)||seenStems.has(stemKey(q))) continue;
      seenIds.add(q.id);seenStems.add(stemKey(q));result.push(q);
      if(result.length>=40) return result;
    }
  }
  for(let index=result.length-1;index>0;index--){const other=Math.floor(Math.random()*(index+1));[result[index],result[other]]=[result[other],result[index]];}
  return result;
}

/** Shared subject-rollup projection for the outside bank cards. No question rows
 * or synthetic ownership records and no summing of accessible totals globally. */
export function calculateLinkedPracticeCounts(
  banks: readonly D1UniversityRow[],
  groups: readonly { university_id: string; subject: string; question_count: number }[],
): Record<string, number> {
  const byBank = new Map<string, Map<string, number>>();
  const known = new Set(banks.map(bank => bank.id));
  for (const group of groups) {
    if (!known.has(group.university_id)) continue;
    const count = Number(group.question_count);
    if (!Number.isSafeInteger(count) || count <= 0) continue;
    const subjects = byBank.get(group.university_id) ?? new Map<string, number>();
    const subject = String(group.subject || 'General');
    subjects.set(subject, (subjects.get(subject) ?? 0) + count);
    byBank.set(group.university_id, subjects);
  }
  const inventory = new Map(banks.map(bank => [bank.id, Array.from(byBank.get(bank.id) ?? [])
    .map(([subject, total]) => ({ subject, total, topics: [] }))
    .sort((a,b) => b.total-a.total || a.subject.localeCompare(b.subject))]));
  return Object.fromEntries(banks.map(bank => {
    const subjects = inventory.get(bank.id) ?? [];
    const linked = linkedSourcePlans(bank, subjects, banks).reduce((sum, plan) =>
      sum + restrictLinkedInventory(plan, inventory.get(plan.bank.id) ?? []).total, 0);
    return [bank.id, linked];
  }));
}

export function accessiblePracticeCount(bank: Pick<D1UniversityRow,'mcq_count'|'accessible_mcq_count'>): number {
  const native = Math.max(0, Number(bank.mcq_count) || 0);
  const combined = Number(bank.accessible_mcq_count);
  return Number.isSafeInteger(combined) && combined >= native ? combined : native;
}

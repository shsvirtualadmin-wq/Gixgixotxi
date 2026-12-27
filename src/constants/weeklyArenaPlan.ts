import banks from '../../shared/weeklyArenaBanks.json';
import { nextArenaWeek, weeklyArenaWindow, WEEK_COUNT } from '../../shared/weeklyArenaDates.js';
import { getUniversityPapers, type UniversityPaper } from './universityTracks';
export { nextArenaWeek, weeklyArenaWindow, WEEK_COUNT };
export const weeklyBanks = banks;
export type WeeklyBank = (typeof banks)[number];
export function weeklyPaper(bank: WeeklyBank, week:number):UniversityPaper|null {
  const variants=getUniversityPapers(bank);
  // One full paper each week per bank; rotate actual published programme tracks.
  return variants.length ? variants[(week-1)%variants.length] : null;
}
export function fullPaperSpec(bank:WeeklyBank,week:number) {
  const win=weeklyArenaWindow(week)!;
  const paper=weeklyPaper(bank,week);
  const total=paper?.sections.reduce((n,s)=>n+(s.count??0),0)??0;
  const completeCounts=!!paper&&paper.sections.every(s=>typeof s.count==='number'&&s.count>0);
  const verifiedFull=paper?.evidence==='official-subjects'&&completeCounts&&(bank.slug==='mdcat'||!/(practice target|practice default|not an official question count|uses up to|uses the published percentages)/i.test(paper.note??''));
  const expected=completeCounts?total:100;
  const scope=bank.slug==='nust-net'&&paper?`NUST ${paper.label}`:paper&&paper.label.toLowerCase().includes(bank.name.toLowerCase())?paper.label:paper?`${bank.name} · ${paper.label}`:bank.name;
  const title=`${scope} · ${!paper||paper.evidence==='partial-practice'||paper.evidence==='unverified'?'Practice Mock':'Full Mock'} ${String(week).padStart(2,'0')} · ${win.date}`;
  return {paper,expected,title,minutes:paper?.minutes??(['iba-karachi','fast-nuces'].includes(bank.slug)?120:90),verifiedFull,win};
}
export function topicTheme(bank:WeeklyBank,week:number) {
  const paper=weeklyPaper(bank,week);
  const subjects=paper?.sections.map(x=>x.label.toLowerCase())??[];
  const math=subjects.some(x=>/mathematics|quantitative/.test(x));
  // For banks where math is not in the published paper, rotate genuine bank topics.
  if(math||!paper) return ['Algebra','Trigonometry','Functions','Geometry','Arithmetic','Probability'][ (week-1)%6 ];
  if(subjects.some(x=>x==='biology')) return ['Cell Biology','Genetics','Mechanics','Organic Chemistry','Human Physiology','Electricity'][(week-1)%6];
  return ['Reasoning','Comprehension','Vocabulary','Data Analysis'][(week-1)%4];
}

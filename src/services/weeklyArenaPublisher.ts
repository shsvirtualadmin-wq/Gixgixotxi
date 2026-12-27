import { mcqOptionIdentity } from '../../shared/mcqOptionIdentity.js';
import { api } from '@/lib/api';
import { fetchUniversityTopics, fetchMcqs } from '@/services/universityMcqService';
import { buildPaperDraws, paperKey, findPaperSection, type PaperBankSubject } from '@/constants/universityTracks';
import { fullPaperSpec, topicTheme, type WeeklyBank } from '@/constants/weeklyArenaPlan';
import type { D1McqRow } from '@/constants/d1Universities';

type Kind='full'|'topic';
const opts={requireAuth:true};
export type SavedWeeklyTest={id:string;title:string;status:string;visibility:string;questionCount:number;durationMinutes:number;startAt:number;endAt:number};
export const loadWeeklyTests=(week:number)=>api.get<{week:number;tests:SavedWeeklyTest[]}>(`/api/tests/weekly?week=${week}`,opts);
const canonical=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
function convert(items:D1McqRow[],bank:WeeklyBank) {
  const unique=new Set<string>(),ids=new Set<string>();
  return items.flatMap(q=>{
    const choices=[q.option_a,q.option_b,q.option_c,q.option_d].map(x=>String(x??'').trim());
    const key='ABCD'.indexOf(String(q.correct_answer??'').trim().toUpperCase());
    const stem=canonical(String(q.question??''));
    if(q.university_id!==bank.id||!q.id||!stem||q.question.length>2000||unique.has(stem)||ids.has(q.id)||choices.some(x=>!x||x.length>500)||new Set(choices.map(mcqOptionIdentity)).size!==4||key<0)return [];
    unique.add(stem);ids.add(q.id);
    return [{id:q.id,universityId:bank.id,question:q.question,options:choices,correctIndex:key,explanation:(q.explanation??'').slice(0,2000),topic:`${q.subject} · ${q.topic}`.slice(0,120),difficulty:q.difficulty}];
  });
}
function selectDistinct(pool:D1McqRow[],bank:WeeklyBank,limit:number,prior:D1McqRow[]=[]){
  const used=new Set(prior.map(q=>canonical(q.question))), ids=new Set(prior.map(q=>q.id));
  const out:D1McqRow[]=[];
  for(const q of pool){if(out.length===limit)break;if(used.has(canonical(q.question))||ids.has(q.id)||convert([q],bank).length!==1)continue;out.push(q);used.add(canonical(q.question));ids.add(q.id);}
  return out;
}
async function fetchExact(bank:WeeklyBank,subject:string,limit:number,topic?:string,prior:D1McqRow[]=[],difficulty?:string) {
  const res=await fetchMcqs({university_id:bank.id,subject,topic,difficulty,limit:Math.min(200,limit+Math.max(10,Math.ceil(limit/4))),sampling:'fresh',include_answers:true});
  if(res.storageComplete===false) throw Error('A question store is unavailable.');
  return selectDistinct(res.mcqs.filter(q=>q.university_id===bank.id&&paperKey(q.subject)===paperKey(subject)&&(!topic||paperKey(q.topic)===paperKey(topic))&&(!difficulty||q.difficulty===difficulty)),bank,limit,prior);
}
// Topic families cover only matching chapters in the selected bank; never use an unrelated university's difficulty.
const family:Record<string,RegExp>={Algebra:/algebra|linear equation|quadratic|simultaneous equation|rational equation|exponential equation|inequalit|polynomial|indices|logarithm|rational expression/i,Trigonometry:/trigonometr|right triangle/i,Functions:/function|graph/i,Geometry:/geometry|circle|triangle|coordinate/i,Arithmetic:/arithmetic|number|ratio|percent|fraction|profit/i,Probability:/probabil|statistics|permut|combin/i,'Cell Biology':/cell|organelle|membrane/i,Genetics:/genet|inherit|chromosome|dna/i,Mechanics:/mechanic|motion|force|momentum|kinematics/i,'Organic Chemistry':/organic|hydrocarbon|functional group/i,'Human Physiology':/human|physiology|digest|respir|circulat/i,Electricity:/electric|circuit|magnet/i,Reasoning:/reason|analogy|logic/i,Comprehension:/comprehension|reading/i,Vocabulary:/vocab|synonym|antonym/i,'Data Analysis':/data|statistic|graph/i};
function topicInventory(bank:WeeklyBank,week:number,subjects:PaperBankSubject[]) {
  const spec=fullPaperSpec(bank,week), theme=topicTheme(bank,week);
  const relevant=subjects.filter(row=>!spec.paper||findPaperSection(spec.paper,row.subject));
  const regex=family[theme]; const matches=relevant.flatMap(row=>row.topics.filter(t=>regex?.test(t.topic)&&t.count>0).map(t=>({subject:row.subject,topic:t.topic,total:t.count})));
  if(matches.reduce((n,r)=>n+r.total,0)>=15) return {theme,matches};
  // A different topic is safer than pretending the requested topic is stocked.
  const exact=relevant.flatMap(row=>row.topics.filter(t=>t.count>=15).map(t=>({subject:row.subject,topic:t.topic,total:t.count}))).sort((a,b)=>a.topic.localeCompare(b.topic));
  const selected=exact[(week-1)%Math.max(1,exact.length)];
  if(!selected) throw Error(`No sufficiently stocked bank-specific ${theme} topic.`);
  return {theme:selected.topic,matches:[selected]};
}
export async function prepareWeeklyPaper(bank:WeeklyBank,week:number,kind:Kind) {
  const spec=fullPaperSpec(bank,week), inv=await fetchUniversityTopics(bank.id);
  if(inv.storageComplete===false)throw Error('Question inventory is incomplete.');
  let title=spec.title,subject='Full Mock',minutes=spec.minutes,expected=spec.expected,description='',results:D1McqRow[]=[];
  if(kind==='full'){
    if(spec.paper){
      const draws=buildPaperDraws(spec.paper,inv.subjects,{cap:expected});
      if(draws.reduce((n,r)=>n+r.limit,0)!==expected)throw Error(`Native bank cannot fill the ${expected}-question format. Curate missing sections first.`);
      if(spec.paper.sections.some(section=>section.count!==undefined&&draws.filter(r=>r.section===section).reduce((n,r)=>n+r.limit,0)!==section.count))throw Error('Required paper section is missing.');
      if(bank.slug==='mdcat'){
        // PM&DC's latest confirmed syllabus: 27 easy, 126 medium, 27 hard, exact subject counts.
        const difficultyQuotas:Record<string,number[]>={'Biology':[12,57,12],'Chemistry':[7,31,7],'Physics':[5,26,5],'English':[2,6,1],'Logical Reasoning':[1,6,2]};
        for(const d of draws){const quotas=difficultyQuotas[d.subject];if(!quotas||quotas.reduce((n,v)=>n+v,0)!==d.limit)throw Error('MDCAT subject inventory does not match its verified format.');for(const [i,difficulty] of ['easy','medium','hard'].entries()){const rows=await fetchExact(bank,d.subject,quotas[i],d.topic,results,difficulty);if(rows.length!==quotas[i])throw Error(`Insufficient ${d.subject} ${difficulty} questions.`);results.push(...rows);}}
      }else for(const d of draws) {const rows=await fetchExact(bank,d.subject,d.limit,d.topic,results); if(rows.length!==d.limit)throw Error(`Insufficient distinct ${d.subject} questions.`);results.push(...rows);}
      description=`Original Boardly mock based on ${spec.paper.label}. ${spec.paper.note??''} Source: ${spec.paper.source}. ${spec.verifiedFull?'Published subject distribution used.':'Practice target; official question count or complete paper format not confirmed.'} This is not an official examination.`;
    }else{
      // No verified official pattern: a full-length mixed *practice* set, never claim official weights.
      const pool=await fetchMcqs({university_id:bank.id,limit:Math.min(200,expected+30),sampling:'fresh',include_answers:true});
      if(pool.storageComplete===false)throw Error('Question store unavailable.');results=selectDistinct(pool.mcqs,bank,expected);
      description='Full-length 100-question Boardly practice from this university’s own bank. The official paper format and duration have not been verified; this is not an official examination.';
    }
  }else{
    const {theme,matches}=topicInventory(bank,week,inv.subjects);
    expected=Math.min(50,matches.reduce((n,r)=>n+r.total,0));
    title=`${bank.name} · ${theme} Topic Mock ${String(week).padStart(2,'0')} · ${spec.win.date}`; subject=matches[0].subject; minutes=Math.ceil(expected*1.5);
    description=`Comprehensive ${theme} practice using only matching chapters from the ${bank.name} bank. Original Boardly questions; not an official paper.`;
    let remaining=expected;
    for(const row of matches){if(!remaining)break;const count=Math.min(remaining,row.total);const qs=await fetchExact(bank,row.subject,count,row.topic,results);results.push(...qs);remaining-=qs.length;}
  }
  const questions=convert(results,bank);
  if(questions.length!==expected)throw Error(`Only ${questions.length}/${expected} valid distinct questions. No paper published.`);
  return {week,bankId:bank.id,kind,title,description,subject,durationMinutes:minutes,expectedCount:expected,questions};
}
export const publishWeeklyPaper=(paper:Awaited<ReturnType<typeof prepareWeeklyPaper>>)=>api.post<{id:string;questionCount:number;existing:boolean}>('/api/tests/weekly',paper,opts);

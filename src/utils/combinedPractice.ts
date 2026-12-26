import type { D1UniversityRow } from '../constants/d1Universities';
import { namedPaperFilter, paperKey, type PaperBankSubject } from '../constants/universityTracks';
import { linkedSourcePlans, restrictLinkedInventory, type LinkedSourceInventory } from './linkedPracticeBanks';

export type PracticeSource = LinkedSourceInventory;
export interface PracticeDraw { bankId: string; subject?: string; topic?: string; limit: number }
type InventoryResult = { subjects: PaperBankSubject[]; storageComplete?: boolean };

export async function loadPracticePool(bank: D1UniversityRow, inventory: PaperBankSubject[], banks: readonly D1UniversityRow[], load: (id: string) => Promise<InventoryResult>): Promise<PracticeSource[]> {
  const native = { bank, subjects: inventory, total: inventory.reduce((n,s)=>n+s.total,0) };
  const plans = linkedSourcePlans(bank, inventory, banks);
  const donors = await Promise.all(plans.map(async plan => {
    const result = await load(plan.bank.id);
    if (result.storageComplete === false || (plan.bank.mcq_count > 0 && !result.subjects.some(s=>s.total>0)))
      throw new Error('Linked question inventory unavailable.');
    return restrictLinkedInventory(plan, result.subjects);
  }));
  return [native, ...donors.filter(s=>s.total>0)];
}

/** A merged view, not copied questions or changed university ownership. */
type MutablePracticeSubject = {subject:string;total:number;topics:{topic:string;count:number}[]};
export function combinedPracticeSubjects(sources: readonly PracticeSource[]): MutablePracticeSubject[] {
  const subjects = new Map<string, MutablePracticeSubject>();
  for (const source of sources) for (const item of source.subjects) {
    const key = paperKey(item.subject);
    if (!key || !Number.isSafeInteger(item.total) || item.total<=0) continue;
    let row = subjects.get(key);
    if (!row) { row={subject:item.subject,total:0,topics:[]}; subjects.set(key,row); }
    row.total += item.total;
    for (const topic of item.topics) {
      if (!topic.topic || !Number.isSafeInteger(topic.count) || topic.count<=0) continue;
      const existing = row.topics.find(t=>paperKey(t.topic)===paperKey(topic.topic));
      if(existing) existing.count+=topic.count; else row.topics.push({...topic});
    }
  }
  return [...subjects.values()].sort((a,b)=>b.total-a.total||a.subject.localeCompare(b.subject));
}

/** Bounded fresh sampling: one native-bank mixed request plus up to four exact
 * subject requests per compatible donor. Never read full banks or widen a filter. */
export function planCombinedPractice(sources: readonly PracticeSource[], filters: {subject?:string;topic?:string;cap?:number}={}): PracticeDraw[] {
  const selectedSubject=namedPaperFilter(filters.subject), selectedTopic=namedPaperFilter(filters.topic);
  if(selectedTopic&&!selectedSubject)return [];
  const cap=Math.min(100,Math.max(0,Math.floor(filters.cap??100)));
  const groups=sources.slice(0,3).map((source,index)=>{
    const candidates=source.subjects.flatMap(s=>{
      if(selectedSubject&&paperKey(s.subject)!==paperKey(selectedSubject))return [];
      if(!namedPaperFilter(s.subject))return [];
      const topic=selectedTopic?s.topics.find(t=>paperKey(t.topic)===paperKey(selectedTopic)):undefined;
      if(selectedTopic&&!topic)return [];
      const available=topic?.count??s.total;
      if(!Number.isSafeInteger(available)||available<=0)return [];
      return [{bankId:source.bank.id,subject:s.subject,topic:topic?.topic,available,limit:0}];
    }).sort((a,b)=>b.available-a.available||a.subject.localeCompare(b.subject));
    if(index===0&&!selectedSubject&&!selectedTopic&&source.total>0) return {rows:[{bankId:source.bank.id,subject:undefined,topic:undefined,available:source.total,limit:0}],cursor:0};
    return {rows:candidates.slice(0,4),cursor:0};
  });
  let count=0;
  while(count<cap) {
    let changed=false;
    for(const group of groups) {
      if(count>=cap)break;
      const rows=group.rows;
      for(let i=0;i<rows.length;i++) {
        const idx=(group.cursor+i)%rows.length,row=rows[idx];
        if(row.limit>=row.available)continue;
        row.limit++;group.cursor=(idx+1)%rows.length;count++;changed=true;break;
      }
    }
    if(!changed)break;
  }
  return groups.flatMap(({rows})=>rows.filter(r=>r.limit>0).map(({bankId,subject,topic,limit})=>({bankId,subject,topic,limit})));
}

export async function executeCombinedPractice<T extends {id:string;university_id:string;subject:string;topic:string;question:string}>(draws: readonly PracticeDraw[], fetchExact:(draw:PracticeDraw)=>Promise<readonly T[]>): Promise<T[]> {
  const result:T[]=[]; const ids=new Set<string>(), stems=new Set<string>();
  // Sequential: avoid bursts across the seven storage providers.
  for(const draw of draws) {
    if(!draw.bankId||!Number.isInteger(draw.limit)||draw.limit<1||draw.limit>100)continue;
    let accepted=0;
    for(const row of await fetchExact(draw)) {
      const stem=row.question?.trim().toLowerCase().replace(/\s+/g,' ');
      if(row.university_id!==draw.bankId||!row.id||!stem||ids.has(row.id)||stems.has(stem)||
         (draw.subject&&paperKey(row.subject)!==paperKey(draw.subject))||
         (draw.topic&&paperKey(row.topic)!==paperKey(draw.topic)))continue;
      result.push(row);ids.add(row.id);stems.add(stem);
      if(result.length>=100||++accepted>=draw.limit)break;
    }
    if(result.length>=100)break;
  }
  for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}
  return result;
}

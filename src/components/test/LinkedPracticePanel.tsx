import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Layers } from 'lucide-react';
import type { D1McqRow, D1UniversityRow } from '@/constants/d1Universities';
import type { PaperBankSubject } from '@/constants/universityTracks';
import { fetchMcqs, fetchUniversityTopics } from '@/services/universityMcqService';
import { chapterStudyHref } from '@/utils/chapterStudy';
import { requireCompleteLinkedResult, requireLinkedInventory } from '@/utils/linkedPracticeIntegrity';
import { buildLinkedDraws, executeLinkedDraws, linkedSourcePlans, restrictLinkedInventory, type LinkedSourceInventory } from '@/utils/linkedPracticeBanks';


// Keep rollup queries bounded when students move among related banks. No
// question rows are cached here; the source inventory expires quickly.
const linkedInventoryCache = new Map<string,{until:number,promise:ReturnType<typeof fetchUniversityTopics>}>();
function loadSourceInventory(bank: D1UniversityRow, force=false) {
  const id = bank.id;
  const old=linkedInventoryCache.get(id);
  if(!force&&old&&old.until>Date.now())return old.promise;
  const promise=fetchUniversityTopics(id).then(result => requireLinkedInventory(result, bank.mcq_count));
  linkedInventoryCache.set(id,{until:Date.now()+60_000,promise});
  promise.catch(()=>{if(linkedInventoryCache.get(id)?.promise===promise)linkedInventoryCache.delete(id);});
  return promise;
}

export function LinkedPracticePanel({target,banks,inventory,inventoryReady,disabled,onPractice}:{
  target:D1UniversityRow;
  banks:readonly D1UniversityRow[];
  inventory:readonly PaperBankSubject[];
  inventoryReady:boolean;
  disabled:boolean;
  onPractice:(rows:D1McqRow[],title:string)=>void;
}) {
  const plans=useMemo(()=>inventoryReady?linkedSourcePlans(target,inventory,banks):[],[target,inventory,banks,inventoryReady]);
  const key=JSON.stringify(plans.map(p=>[p.bank.id,p.families]));
  const [open,setOpen]=useState<boolean|null>(null);
  const expanded=open??(inventoryReady&&target.mcq_count<1000);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [catalog,setCatalog]=useState<{key:string;sources:LinkedSourceInventory[]}|null>(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const [busy,setBusy]=useState('');
  useEffect(()=>{
    if(!expanded||!plans.length)return;
    let cancelled=false;
    setError('');
    // Lazy rollup inventory: opening one bank does not fetch every donor.
    Promise.all(plans.map(async plan=>restrictLinkedInventory(plan,(await loadSourceInventory(plan.bank,retry>0)).subjects)))
      .then(sources=>{if(!cancelled)setCatalog({key,sources});})
      .catch(()=>{if(!cancelled)setError('Could not check linked questions. Try again.');});
    return()=>{cancelled=true;};
    // The semantic key changes only when bank or eligible subject families change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[expanded,key,retry]);
  if(!plans.length)return null;
  const sources=catalog?.key===key?catalog.sources.filter(s=>s.total>0):null;
  const shared=sources?.reduce((total,s)=>total+s.total,0);
  const practice=async(source:LinkedSourceInventory,subject?:string,topic?:string)=>{
    if(busy||disabled)return;
    setBusy(source.bank.id);setError('');
    try{
      const draws=buildLinkedDraws(source,{subject,topic,cap:24});
      const rows=await executeLinkedDraws(source,draws,async draw=>{
        // The normal fresh endpoint interprets these labels as no filter.
        // For an actual chapter named General/Mixed, use exact paginated study.
        if(draw.topic&&['all','all subjects','all topics','any','general','mixed'].includes(draw.topic.trim().toLowerCase())) {
          return requireCompleteLinkedResult(await fetchMcqs({university_id:source.bank.id,subject:draw.subject,topic:draw.topic,limit:draw.limit,sampling:'fresh',exact_chapter:true,include_answers:true})).mcqs;
        }
        return requireCompleteLinkedResult(await fetchMcqs({university_id:source.bank.id,subject:draw.subject,topic:draw.topic,limit:draw.limit,sampling:'fresh',include_answers:true})).mcqs;
      });
      if(!mounted.current)return;
      if(!rows.length){setError('No matching linked questions are currently available.');return;}
      onPractice(rows,target.name+' · Linked practice from '+source.bank.name);
    }catch{if(mounted.current)setError('Unable to load linked practice. Please try again.');}
    finally{if(mounted.current)setBusy('');}
  };
  return <section className="practice-linked-section" aria-label="Linked university practice">
    <div className="practice-linked-head">
      <div><h4 className="practice-card-title">Linked practice banks</h4>
        <p className="practice-muted">Practice matching subjects from related banks, without copying their questions.</p></div>
      <button type="button" className="practice-outline" aria-expanded={expanded} onClick={()=>setOpen(!expanded)}>
        {expanded?'Hide linked banks':'View linked banks'}
      </button>
    </div>
    {expanded&&<div className="practice-linked-list">
      <p className="practice-muted">These are supplemental practice questions, not official {target.name} past papers. Your timed tests and native bank stay separate.</p>
      {shared!==undefined&&<p role="status" className="practice-linked-count"><strong>{(shared+target.mcq_count).toLocaleString()}</strong> accessible practice records · {target.mcq_count.toLocaleString()} own + {shared.toLocaleString()} linked</p>}
      {error&&<div role="alert" className="practice-muted">{error} <button type="button" className="practice-outline" onClick={()=>{setCatalog(null);setRetry(v=>v+1);}}>Retry</button></div>}
      {!sources&&!error&&<p role="status" className="practice-muted">Checking compatible question counts…</p>}
      {sources?.length===0&&!error&&<p className="practice-muted">No matching linked questions are currently available.</p>}
      {sources?.map(source=><div className="practice-linked-source" key={source.bank.id}>
        <div className="practice-linked-head"><div><strong>{source.bank.name}</strong><p className="practice-muted">{source.total.toLocaleString()} matching question records</p></div>
          <button type="button" className="practice-outline" disabled={disabled||!!busy} onClick={()=>void practice(source)}>{busy===source.bank.id?'Preparing…':'Practice linked'}</button></div>
        {source.subjects.map(subject=><details key={subject.subject} className="practice-linked-subject">
          <summary>{subject.subject} · {subject.total.toLocaleString()} MCQs</summary>
          <button type="button" className="practice-topic" disabled={disabled||!!busy} onClick={()=>void practice(source,subject.subject)}><Layers size={14} aria-hidden="true"/> Practice subject</button>
          <div className="practice-topic-list">
            {subject.topics.map(topic=><div className="practice-topic-row" key={topic.topic}>
              <div className="practice-topic-info"><strong>{topic.topic}</strong><span className="practice-muted">{topic.count} MCQs</span></div>
              <div className="practice-topic-actions">
                <button type="button" className="practice-topic" disabled={disabled||!!busy} onClick={()=>void practice(source,subject.subject,topic.topic)} aria-label={'Practice linked '+topic.topic}>Practice</button>
                <Link className="practice-topic practice-topic-study" to={chapterStudyHref({universityId:source.bank.id,subject:subject.subject,topic:topic.topic},source.bank.name,undefined,undefined,target.id)} aria-label={'Study linked '+topic.topic}><BookOpen size={14} aria-hidden="true"/> Study</Link>
              </div>
            </div>)}
          </div>
        </details>)}
      </div>)}
    </div>}
  </section>;
}

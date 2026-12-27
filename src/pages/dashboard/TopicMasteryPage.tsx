import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, GraduationCap, Search } from 'lucide-react';
import { fetchUniversities, fetchUniversityTopics } from '@/services/universityMcqService';
import type { D1UniversityRow } from '@/constants/d1Universities';
import { chapterStudyHref } from '@/utils/chapterStudy';
import { accessiblePracticeCount } from '@/utils/linkedPracticeBanks';
import { MASTERY_PAGE_SIZE } from '@/utils/topicMastery';
import { TopicMasteryGate } from './TopicMasteryGate';
import './topicMastery.css';

function TopicCatalog() {
  const [params, setParams] = useSearchParams();
  const [banks, setBanks] = useState<D1UniversityRow[]>([]);
  const [bankError, setBankError] = useState('');
  const [bankLoading, setBankLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [topicRetry, setTopicRetry] = useState(0);
  const [catalog, setCatalog] = useState<{bankId:string; subjects:Awaited<ReturnType<typeof fetchUniversityTopics>>['subjects']}>();
  const [topicError, setTopicError] = useState('');
  const [query,setQuery] = useState('');
  const bank= banks.find(b=>b.id===params.get('bank')||b.slug===params.get('bank')) || banks[0];
  useEffect(()=>{
    let active=true;setBankLoading(true);setBankError('');
    fetchUniversities().then(rows=>{
      if(!active)return;
      setBanks(rows.filter(b=>accessiblePracticeCount(b)>0).sort((a,b)=>a.name.localeCompare(b.name)));
    }).catch(()=>{if(active)setBankError('Could not load exam banks.')}).finally(()=>{if(active)setBankLoading(false)});
    return()=>{active=false};
  },[retry]);
  const bankId=bank?.id;
  useEffect(()=>{
    if(!bankId)return;
    let active=true;setTopicError('');
    fetchUniversityTopics(bankId,true).then(data=>{
      if(active)setCatalog({bankId,subjects:data.subjects});
    }).catch(err=>{if(active)setTopicError(err instanceof Error?err.message:'Unable to load chapters.')});
    return()=>{active=false};
  },[bankId,topicRetry]);
  const subjects= catalog && bankId && catalog.bankId===bankId ? catalog.subjects : undefined;
  const subject=subjects?.some(s=>s.subject===params.get('subject'))?params.get('subject'):'all';
  const visible=useMemo(()=> {
    const q=query.trim().toLowerCase();
    return (subjects||[]).filter(s=>subject==='all'||s.subject===subject).map(s=>({...s,topics:s.topics.filter(t=>t.count>0&&(!q||(s.subject+' '+t.topic).toLowerCase().includes(q))).sort((a,b)=>a.topic.localeCompare(b.topic))})).filter(s=>s.topics.length);
  },[subjects,subject,query]);
  const count=subjects?.reduce((n,s)=>n+s.total,0);
  const chapters=subjects?.reduce((n,s)=>n+s.topics.filter(t=>t.count>0).length,0);
  function changeBank(id:string){setQuery('');setCatalog(undefined);setTopicError('');setParams({bank:id},{replace:true});}
  function changeSubject(value:string){setParams({bank:bankId||'',subject:value},{replace:true})}
  return <main className="mastery-page">
    <header className="mastery-heading">
      <span className="mastery-badge">PRO &amp; MAX</span>
      <h1>Topic Mastery</h1><p>Learn every chapter at your own pace. Practise a targeted set or browse questions with worked solutions.</p><p className="mastery-meta">Practice counts toward your daily test limit. Browse {MASTERY_PAGE_SIZE} questions per page.</p>
    </header>
    {bankLoading?<p role="status">Loading exam banks…</p>:bankError?<div role="alert">{bankError} <button className="mastery-secondary" onClick={()=>setRetry(v=>v+1)}>Try again</button></div>:!bank?<p>No live exam banks are available.</p>:<>
      <div className="mastery-controls">
        <label className="mastery-field">Exam or university<select value={bank.id} onChange={e=>changeBank(e.target.value)}>{banks.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="mastery-field">Find a chapter<span className="mastery-search"><Search size={19} aria-hidden="true"/><input placeholder="Search by chapter or subject" value={query} onChange={e=>setQuery(e.target.value)}/></span></label>
      </div>
      <div className="mastery-meta" role="status">{count===undefined?'Checking chapter counts…':`${subjects!.length} subjects · ${chapters!.toLocaleString()} chapters · ${count.toLocaleString()} MCQs`}</div>
      {topicError?<div role="alert" className="mastery-locked"><p>{topicError}</p><button className="mastery-secondary" onClick={()=>{setCatalog(undefined);setTopicRetry(v=>v+1)}}>Try again</button></div>:!subjects?<p role="status">Loading chapters…</p>:<>
        <nav className="mastery-tabs" aria-label="Filter by subject"><button aria-pressed={subject==='all'} onClick={()=>changeSubject('all')}>All subjects</button>{subjects.map(s=><button key={s.subject} aria-pressed={subject===s.subject} onClick={()=>changeSubject(s.subject)}>{s.subject}</button>)}</nav>
        {visible.length===0?<p role="status">No chapters match your search.</p>:visible.map(s=><section className="mastery-group" key={s.subject}>
          <h2>{s.subject} <small>{s.topics.length} chapters · {s.topics.reduce((n,t)=>n+t.count,0).toLocaleString()} MCQs</small></h2>
          <div className="mastery-grid">{s.topics.map(t=>{
            const scope={universityId:bank.id,subject:s.subject,topic:t.topic,linkedMastery:true};
            const reader=chapterStudyHref(scope,bank.name)+'&from=mastery';
            return <article className="mastery-card" key={t.topic}><h3>{t.topic}</h3><p>{t.count.toLocaleString()} questions</p>
              <div className="mastery-actions"><Link className="mastery-primary" to={reader+'&mode=practice'}><GraduationCap size={17}/> Practice</Link><Link className="mastery-secondary" to={reader}><BookOpen size={17}/> Browse questions</Link></div>
            </article>;
          })}</div>
        </section>)}
      </>}
    </>}
  </main>;
}
export function TopicMasteryPage(){return <TopicMasteryGate><TopicCatalog/></TopicMasteryGate>}

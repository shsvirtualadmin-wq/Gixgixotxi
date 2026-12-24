import {useEffect,useMemo,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {MathText} from '@/components/ui/MathText';
import {PageMeta} from '@/components/ui/PageMeta';
import {externalMcqs,type Directory,type BankPage,type Topic} from '@/services/externalMcqService';
import './externalMcq.css';

type Grade={id:string;selected:number;correctIndex:number;isCorrect:boolean;explanation:string};
const opts=['option_a','option_b','option_c','option_d'] as const;
export function ExternalMcqPracticePage(){
 const back=useLocation().pathname.startsWith('/mcqs/')?'/mcqs':'/dashboard/practice';
 const [directory,setDirectory]=useState<Directory|null>(null),[bank,setBank]=useState(''),[topics,setTopics]=useState<Topic[]>([]);
 const [subject,setSubject]=useState(''),[topic,setTopic]=useState(''),[offset,setOffset]=useState(0),[random,setRandom]=useState(false),[refresh,setRefresh]=useState(0);
 const [page,setPage]=useState<BankPage|null>(null),[grades,setGrades]=useState<Record<string,Grade>>({}),[pending,setPending]=useState<Record<string,boolean>>({});
 const [error,setError]=useState(''),[questionErrors,setQuestionErrors]=useState<Record<string,string>>({}),[reportFor,setReportFor]=useState(''),[comment,setComment]=useState('');
 const [loading,setLoading]=useState(true);
 const pageGeneration=useRef(0);
 useEffect(()=>{
  const c=new AbortController();setLoading(true);setError('');
  externalMcqs.directory(c.signal).then(d=>{if(!c.signal.aborted)setDirectory(d)}).catch(e=>{if(!c.signal.aborted)setError(e.message)}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
  return ()=>c.abort();
 },[refresh]);
 useEffect(()=>{
  if(!bank){setTopics([]);return}
  const c=new AbortController();setTopics([]);
  externalMcqs.topics(bank,c.signal).then(d=>{if(!c.signal.aborted)setTopics(d.topics)}).catch(e=>{if(!c.signal.aborted)setError(e.message)});
  return ()=>c.abort();
 },[bank,refresh]);
 useEffect(()=>{
  pageGeneration.current++;
  if(!bank){setPage(null);return}
  const c=new AbortController();setPage(null);setGrades({});setPending({});setQuestionErrors({});setError('');
  externalMcqs.page(bank,{subject:subject||undefined,topic:topic||undefined,offset,limit:24,random},c.signal).then(d=>{if(!c.signal.aborted)setPage(d)}).catch(e=>{if(!c.signal.aborted)setError(e.message)});
  return ()=>c.abort();
 },[bank,subject,topic,offset,random,refresh]);
 const banks=directory?.providers.flatMap(p=>p.banks||[])||[];
 const subjects=useMemo(()=>[...new Set(topics.map(t=>t.subject))], [topics]);
 const choices=useMemo(()=>[...new Set(topics.filter(t=>!subject||t.subject===subject).map(t=>t.topic))],[topics,subject]);
 const move=(o:number)=>{setRandom(false);setOffset(o)};
 const answer=async(id:string,index:number)=>{
  if(pending[id]||grades[id])return;
  const selectedBank=bank,generation=pageGeneration.current;
  setPending(v=>({...v,[id]:true}));setQuestionErrors(v=>({...v,[id]:''}));
  try{const data=await externalMcqs.grade(selectedBank,id,index);if(pageGeneration.current===generation)setGrades(v=>({...v,[id]:data.results[0]}))}
  catch(e){if(pageGeneration.current===generation)setQuestionErrors(v=>({...v,[id]:String((e as Error).message)}))}
  finally{if(pageGeneration.current===generation)setPending(v=>({...v,[id]:false}))}
 };
 const sendReport=async(id:string)=>{
  try{await externalMcqs.report(bank,id,comment);setReportFor('');setComment('');setQuestionErrors(v=>({...v,[id]:'Report sent.'}))}
  catch(e){setQuestionErrors(v=>({...v,[id]:String((e as Error).message)}))}
 };
 return <main className={'external-mcq'+(back==='/mcqs'?' external-public':'')}>
   <PageMeta title="Additional university MCQs" description="Practice additional independent university entrance question banks." canonicalPath="/mcqs/additional-banks" noindex/>
   <Link to={back}>Back to Practice</Link>
   <header><h1>Additional university MCQs</h1><p>Study independently stored question banks. Select a chapter or draw fresh questions and check your answers. No timer or test attempt; your existing university banks remain unchanged.</p></header>
   {loading&&<p role="status">Checking additional banks…</p>}
   {directory&&!directory.enabled&&<p>Additional banks aren't connected yet. Your existing Practice banks are still available.</p>}
   {directory?.enabled&&<section className="external-card">
      <p>{directory.complete?directory.total?.toLocaleString()+' additional questions':'Some providers are unavailable. The total is not confirmed.'}</p>
      {directory.providers.some(p=>p.status==='unavailable')&&<p role="status">Unavailable: {directory.providers.filter(p=>p.status==='unavailable').map(p=>p.provider).join(', ')}</p>}
      <label>Question bank<select value={bank} onChange={e=>{setBank(e.target.value);setSubject('');setTopic('');move(0)}}>
        <option value="">Choose a bank</option>{banks.map(b=><option key={b.id} value={b.id}>{b.name} · {b.question_count.toLocaleString()} MCQs</option>)}</select></label>
      {bank&&<div className="external-grid">
        <label>Subject<select value={subject} onChange={e=>{setSubject(e.target.value);setTopic('');move(0)}}><option value="">All subjects</option>{subjects.map(s=><option key={s}>{s}</option>)}</select></label>
        <label>Chapter<select value={topic} disabled={!subject} onChange={e=>{setTopic(e.target.value);move(0)}}><option value="">All chapters</option>{choices.map(s=><option key={s}>{s}</option>)}</select></label>
        <button type="button" onClick={()=>{setRandom(true);setOffset(0);setRefresh(v=>v+1)}}>Draw fresh questions</button>
        {random&&<button type="button" onClick={()=>move(0)}>Browse in order</button>}
      </div>}
   </section>}
   {error&&<div className="external-card" role="alert">{error} <button onClick={()=>setRefresh(v=>v+1)}>Try again</button></div>}
   {bank&&!page&&!error&&<p role="status">Loading questions…</p>}
   {page&&<><div className="external-card"><h2>{page.bank.name}</h2><p>{page.total.toLocaleString()} matching questions · {Object.values(grades).filter(g=>g.isCorrect).length}/{Object.keys(grades).length} answered correctly</p></div>
      {page.questions.length===0&&<p>No matching questions yet.</p>}
      {page.questions.map((q,i)=><article key={q.id} className="external-card">
        <h3>{random?i+1:page.offset+i+1}. <MathText text={q.question}/></h3>
        <p className="external-muted">{q.subject} · {q.topic}</p>
        {opts.map((k,j)=><button type="button" key={k} disabled={Boolean(grades[q.id]||pending[q.id])} className={'external-option '+(grades[q.id]?.correctIndex===j?'correct':grades[q.id]?.selected===j?'incorrect':'')}
          onClick={()=>void answer(q.id,j)}>{'ABCD'[j]}. <MathText text={q[k]}/></button>)}
        {grades[q.id]&&<p role="status"><strong>{grades[q.id].isCorrect?'Correct!':'Correct answer: '+'ABCD'[grades[q.id].correctIndex]}</strong>{grades[q.id].explanation&&<> · <MathText text={grades[q.id].explanation}/></>}</p>}
        <button type="button" className="external-secondary" onClick={()=>{setReportFor(q.id);setComment('')}}>Report a problem</button>
        {reportFor===q.id&&<div><label>What needs fixing?<textarea value={comment} maxLength={2000} onChange={e=>setComment(e.target.value)}/></label><button onClick={()=>void sendReport(q.id)}>Submit report</button><button onClick={()=>setReportFor('')}>Cancel</button></div>}
        {questionErrors[q.id]&&<p role="status">{questionErrors[q.id]}</p>}
      </article>)}
      {!random&&<div className="external-grid"><button disabled={offset===0} onClick={()=>move(Math.max(0,offset-24))}>Previous</button><button disabled={!page.hasMore} onClick={()=>move(offset+24)}>Next</button></div>}
   </>}
 </main>
}

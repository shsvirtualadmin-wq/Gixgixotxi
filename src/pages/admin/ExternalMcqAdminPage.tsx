import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {externalMcqs,externalBatchId,type Directory,type Provider,type BankPage,type QuestionInput} from '@/services/externalMcqService';
import {parseImportInput} from '@/services/universityMcqService';
import '../dashboard/externalMcq.css';

const sample=JSON.stringify([{subject:'Mathematics',topic:'Algebra',question:'What is 2 + 3?',option_a:'4',option_b:'5',option_c:'6',option_d:'7',correct_answer:'B',explanation:'Adding 2 and 3 gives 5.',difficulty:'easy'}],null,2);
export function ExternalMcqAdminPage(){
 const [directory,setDirectory]=useState<Directory|null>(null),[provider,setProvider]=useState<Provider>('neon'),[bank,setBank]=useState(''),[slug,setSlug]=useState(''),[name,setName]=useState(''),[university,setUniversity]=useState('');
 const [source,setSource]=useState(''),[subject,setSubject]=useState(''),[topic,setTopic]=useState(''),[progress,setProgress]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const [page,setPage]=useState<BankPage|null>(null),[offset,setOffset]=useState(0),[editId,setEditId]=useState(''),[edit,setEdit]=useState('');
 const [probeResults,setProbeResults]=useState<string[]>([]);
 const [reports,setReports]=useState<Awaited<ReturnType<typeof externalMcqs.reports>>['reports']|null>(null);
 const banks=directory?.providers.flatMap(p=>p.banks||[])||[];
 const parsed=useMemo(()=>source.trim()?parseImportInput(source,subject,topic):{rows:[],parseErrors:[]},[source,subject,topic]);
 useEffect(()=>{const c=new AbortController();externalMcqs.directory(c.signal).then(d=>setDirectory(d)).catch(e=>setError(e.message));return()=>c.abort()},[refresh]);
 useEffect(()=>{if(!bank){setPage(null);return}const c=new AbortController();setPage(null);setReports(null);setEditId('');externalMcqs.page(bank,{offset,limit:20},c.signal).then(d=>{if(!c.signal.aborted)setPage(d)}).catch(e=>{if(!c.signal.aborted)setError(e.message)});return()=>c.abort()},[bank,offset,refresh]);
 const run=async(action:()=>Promise<void>)=>{setBusy(true);setError('');setProgress('');try{await action()}catch(e){setError(String((e as Error).message))}finally{setBusy(false)}};
 const create=()=>void run(async()=>{
  const res=await externalMcqs.create(provider,slug.trim(),name.trim(),university.trim());
  setBank(res.bank.id);setOffset(0);setProgress('New independent bank created.');setRefresh(v=>v+1);
 });
 const importRows=()=>void run(async()=>{
  if(!bank||parsed.parseErrors.length||!parsed.rows.length)throw Error('Choose a bank and fix every invalid row before importing.');
  const rows:QuestionInput[]=parsed.rows.map(({rowIndex,...q})=>q);
  const batch=await externalBatchId(bank,rows);
  let inserted=0,reused=0;
  for(let start=0;start<rows.length;start+=20){
    const r=await externalMcqs.importChunk(bank,batch,start,rows.slice(start,start+20));
    inserted+=r.inserted;reused+=r.alreadyPresent;
    setProgress(`Processed ${Math.min(start+20,rows.length)}/${rows.length}: ${inserted} newly added, ${reused} already stored.`);
  }
  setProgress(`Import confirmed: ${inserted} newly added, ${reused} already stored. Only selected external bank was written.`);
  setRefresh(v=>v+1);
 });
 return <main className="external-mcq">
   <Link to="/admin/questions">Back to existing question bank</Link>
   <header><h1>Additional MCQ storage</h1><p>Choose Neon or Supabase for new independent banks. Existing D1 questions, IDs and user data are not moved or overwritten. Access is disabled until the storage provider is activated.</p></header>
   {error&&<div className="external-card" role="alert">{error}</div>}
   {progress&&<div className="external-card external-progress" role="status">{progress}</div>}
   <section className="external-card"><h2>Storage connection checks</h2>
    <p>Verify both private database connections before enabling imports. This check cannot alter existing questions or student accounts.</p>
    <button disabled={busy} onClick={()=>void run(async()=>{
      setProbeResults([]);
      const results=await Promise.allSettled((['neon','supabase'] as Provider[]).map(p=>externalMcqs.probe(p)));
      setProbeResults(results.map((r,i)=>{
        const label=i===0?'Neon':'Supabase';
        if(r.status==='rejected')return label+': Not verified. '+String(r.reason?.message||'Connection unavailable.');
        const v=r.value;
        return v.connected&&v.restricted&&v.gateWriteDenied&&v.rls&&(v.state!=='staging'||v.stagingWriteDenied)
          ?label+': Passed ('+v.state+' gate, restricted runtime).':label+': Not verified.';
      }));
    })}>Check both storage connections</button>
    {probeResults.map((r,i)=><p role="status" key={i}>{r}</p>)}
   </section>
   {!directory&&<p>Checking configured providers…</p>}
   {directory&&!directory.enabled&&<p>External storage isn't enabled. Existing import tools still use D1.</p>}
   {directory?.enabled&&<>
      <div className="external-card"><h2>Provider capacity</h2>{directory.providers.map(p=><p key={p.provider}>{p.provider==='neon'?'Neon':'Supabase'}: {p.status==='available'?p.total?.toLocaleString()+' MCQs':'Unavailable (count unknown)'}</p>)}</div>
      <section className="external-card"><h2>Create independent bank</h2>
        <label>Storage provider<select value={provider} disabled={busy} onChange={e=>setProvider(e.target.value as Provider)}>{directory.providers.map(p=><option key={p.provider} value={p.provider} disabled={p.status==='unavailable'}>{p.provider}</option>)}</select></label>
        <div className="external-grid"><label>Bank identifier<input placeholder="nust-extra-2027" value={slug} disabled={busy} onChange={e=>setSlug(e.target.value)} maxLength={63}/></label><label>Display name<input placeholder="NUST Extra Practice" value={name} disabled={busy} onChange={e=>setName(e.target.value)} maxLength={120}/></label><label>University slug<input placeholder="nust" value={university} disabled={busy} onChange={e=>setUniversity(e.target.value)} maxLength={80}/></label></div>
        <button disabled={busy||!slug||!name||!university} onClick={create}>Create bank</button>
      </section>
      <section className="external-card"><h2>Import new MCQs</h2>
       <label>Destination bank<select value={bank} disabled={busy} onChange={e=>{setBank(e.target.value);setOffset(0)}}><option value="">Choose external bank</option>{banks.map(b=><option key={b.id} value={b.id}>{b.name} · {b.id.startsWith('ext-neon-')?'Neon':'Supabase'} · {b.question_count.toLocaleString()}</option>)}</select></label>
       <p>Paste JSON or CSV, or select a local file. Import retries with the identical content are idempotent; if a chunk fails, retry the same source.</p>
       <div className="external-grid"><label>Default subject<input value={subject} disabled={busy} onChange={e=>setSubject(e.target.value)}/></label><label>Default topic<input value={topic} disabled={busy} onChange={e=>setTopic(e.target.value)}/></label></div>
       <label>Choose CSV or JSON file<input type="file" accept=".csv,.json,text/csv,application/json" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];if(file){if(file.size>10_000_000){setError('Choose a file below 10 MB.');return}setSource(await file.text())}}}/></label>
       <label>Question data<textarea placeholder={sample} rows={10} disabled={busy} value={source} onChange={e=>setSource(e.target.value)}/></label>
       {source&&<p>{parsed.rows.length} valid rows · {parsed.parseErrors.length} errors.</p>}
       {parsed.parseErrors.slice(0,8).map((e,i)=><p key={i} role="alert">Row {e.row}: {e.message}</p>)}
       <button disabled={busy||!bank||!parsed.rows.length||!!parsed.parseErrors.length} onClick={importRows}>Import into selected external bank</button>
      </section>
      {bank&&<section className="external-card"><h2>Browse and edit selected bank</h2>
       {page?.questions.map(q=><div key={q.id} className="external-grid"><p>{q.subject} · {q.topic}: {q.question}</p><button className="external-secondary" disabled={busy} onClick={()=>void run(async()=>{const r=await externalMcqs.readQuestion(bank,q.id);setEditId(q.id);setEdit(JSON.stringify(r.question,null,2))})}>Edit question</button></div>)}
       {page&&<div><button disabled={busy||offset===0} onClick={()=>setOffset(v=>Math.max(0,v-20))}>Previous</button><button disabled={busy||!page.hasMore} onClick={()=>setOffset(v=>v+20)}>Next</button></div>}
       {editId&&<><label>Edit question fields<textarea rows={12} value={edit} disabled={busy} onChange={e=>setEdit(e.target.value)}/></label><button disabled={busy} onClick={()=>void run(async()=>{await externalMcqs.editQuestion(bank,editId,JSON.parse(edit));setEditId('');setProgress('Question updated.');setRefresh(v=>v+1)})}>Save edit</button><button disabled={busy} onClick={()=>setEditId('')}>Cancel</button></>}
       <h2>Reports</h2><button disabled={busy} onClick={()=>void run(async()=>setReports((await externalMcqs.reports(bank)).reports))}>Load reports</button>
       {reports?.length===0&&<p>No reports.</p>}
       {reports?.map(r=><div key={r.id}><p>{r.reason} · {r.comment} · {r.status}</p>{r.status==='open'&&<button disabled={busy} onClick={()=>void run(async()=>{await externalMcqs.resolveReport(bank,r.id,'resolved');setReports((await externalMcqs.reports(bank)).reports)})}>Resolve</button>}</div>)}
      </section>}
   </>}
 </main>
}

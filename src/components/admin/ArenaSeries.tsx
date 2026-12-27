import { useState } from 'react';
import { api } from '@/lib/api';
import { createAmbassadorTest } from '@/services/ambassadorTestService';

type EventRow = Parameters<typeof createAmbassadorTest>[0] & {
  scheduleWindow: { startAt: number; endAt: number };
};
type Plan = { events: EventRow[]; referrals: null | {total:number; hosts:number; qualified:number} };
const auth = { requireAuth:true };
async function existing() {
  const {tests} = await api.get<{tests:{title:string}[]}>('/api/tests/mine?all=1', auth);
  if (!Array.isArray(tests)) throw Error('Cannot verify existing tests');
  return new Set(tests.map(t=>t.title.trim()));
}

export function ArenaSeries() {
  const [partner,setPartner]=useState('college-1');
  const [plan,setPlan]=useState<Plan>();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [saved,setSaved]=useState(new Set<string>());
  async function run(publish:boolean) {
    if (busy) return;
    setBusy(true);
    setMessage('Checking existing Arena tests…');
    try {
      const known=await existing();
      setSaved(new Set(known));
      if (!publish || !plan) {
        const next=await api.get<Plan>('/api/admin/arena-series',auth);
        setPlan(next);
        setMessage('Review each paper before publishing. Matching titles will be skipped.');
        return;
      }
      for (const row of plan.events) {
        if (known.has(row.title) || row.scheduleWindow.startAt<=Date.now()) continue;
        setMessage('Publishing '+row.title);
        const id=await createAmbassadorTest({...row,status:'published',visibility:'public'});
        if(!id) throw Error('Missing event confirmation');
        known.add(row.title);
        setSaved(new Set(known));
      }
      setMessage('Finished. Check public availability in Arena. Existing tests were left unchanged.');
    } catch {
      setMessage('Stopped. Check your connection, admin permissions and existing tests before retrying.');
    } finally { setBusy(false); }
  }
  const r=plan?.referrals;
  return <section className="my-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text)]">
    <h2 className="text-xl font-bold">Arena &amp; Wingmates</h2>
    <SeasonPublisher />
    <details className="my-4">
      <summary className="cursor-pointer font-semibold">Institution invitation links</summary>
      <p className="my-2 text-sm">Assign one code per partner. Share the link with the class host. No message is sent automatically.</p>
      <select aria-label="Partner code" className="rounded border p-2 bg-[var(--surface)]" value={partner} onChange={e=>setPartner(e.target.value)}>
        {['school','college','academy','group'].flatMap(kind=>[1,2,3,4,5].map(i=><option key={kind+i}>{kind}-{i}</option>))}
      </select>
      <input aria-label="Invitation URL" readOnly onFocus={e=>e.target.select()} className="mt-2 block w-full bg-transparent border rounded p-2" value={window.location.origin+'/grand-line?utm_source='+partner+'&utm_medium=referral&utm_campaign=arena'}/>
    </details>
    <p className="my-2 text-sm">Two weeks of daily practice at 8 PM PKT. Each paper closes at 9 PM. Publishing makes these tests public.</p>
    <button type="button" className="btn-primary px-4 py-2 rounded-xl" disabled={busy} onClick={()=>run(false)}>Preview schedule and referrals</button>
    <p role="status" className="my-2 text-sm">{message}</p>
    {plan && <>
      <p className="my-4 text-sm">{r ? 'Wingmates · Last 30 days, latest 1,000 records · '+r.hosts+' inviters · '+r.total+' referrals · '+r.qualified+' qualified' : 'Referral totals unavailable'}</p>
      {plan.events.map(e=><details className="border-t py-2" key={e.title}>
        <summary className="cursor-pointer font-semibold">{e.title} · {e.questions.length} MCQs {saved.has(e.title)?' · Already exists':''}</summary>
        <ol className="list-decimal pl-6">{e.questions.map(q=><li key={q.id} className="my-2">{q.question}<br/>{q.options.map((o,i)=><span className="mr-3" key={i}>{o}{i===q.correctIndex?' ✓':''}</span>)}</li>)}</ol>
      </details>)}
      <button type="button" className="btn-primary rounded-xl px-4 py-2" disabled={busy || plan.events.every(e=>saved.has(e.title))} onClick={()=>run(true)}>Publish remaining future tests</button>
    </>}
  </section>;
}

type SeasonPlan={ready:number[];total:number;conflicts:string[];available?:Record<string,number>;rows:{i:number;ids:string[];qty:number;date:string}[]};
function SeasonPublisher(){
  const [preview,setPreview]=useState<SeasonPlan>();
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  async function check(){
    const p=await api.get<SeasonPlan>('/api/tests/season?fresh='+Date.now(),auth);
    setPreview(p);
    setStatus(p.ready.length+' of '+p.total+' papers verified with registration. '+(p.conflicts.length?'Conflicts: '+p.conflicts.join(', '):''));
  }
  async function run(publish:boolean){
    if(busy)return;
    setBusy(true);
    try{
      if(publish && preview){
        setPreview(undefined);
        let count=preview.ready.length;
        for(let i=0;i<preview.rows.length;i+=4){
          const rows=preview.rows.slice(i,i+4).map(({i,ids})=>({i,ids}));
          const res=await api.post<{saved:number}>('/api/tests/season',{rows},auth);
          if(res.saved!==rows.length) throw Error('Unconfirmed');
          count+=res.saved;
          setStatus(count+' of '+preview.total+' saved. Keep this tab open.');
        }
      }
      await check();
    }catch(e){setStatus('Stopped. Recheck before resuming. '+(e instanceof Error?e.message:'Request failed'));}
    finally{setBusy(false);}
  }
  return <div className="my-4 border rounded-xl p-4">
    <h3 className="font-bold">January 11 – November 10, 2027</h3>
    <p>Daily at 8 PM PKT · 10 subject questions or 20 on Sundays. Opens advance registration when published.</p>
    <button type="button" className="underline py-3" disabled={busy} onClick={()=>run(false)}>Check 2027 season</button>
    <p role="status">{status}</p>
    {preview?.available && <p>Eligible questions · {Object.entries(preview.available).map(([k,v])=>k+' '+v).join(' · ')}</p>}
    {!!preview?.rows.length && (preview.rows.some(r=>r.qty!==r.ids.length)?<p>Insufficient unique questions. Publishing disabled.</p>:
      <button type="button" className="btn-primary px-4 py-2 rounded-xl" disabled={busy} onClick={()=>run(true)}>Publish remaining 2027 papers with registration</button>)}
  </div>;
}

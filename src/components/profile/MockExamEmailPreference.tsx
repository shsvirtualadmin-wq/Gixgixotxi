import { useEffect, useState } from 'react';
import { auth } from '@/lib/firebase';
type Audience = 'announcements' | 'registered';
type State = Record<Audience,boolean>;
async function load(uid:string, update?:{key:Audience; value:boolean}, signal?:AbortSignal):Promise<State> {
  const current=auth.currentUser;
  if (!current || current.uid!==uid || current.isAnonymous || !current.emailVerified) throw new Error();
  const token=await current.getIdToken();
  if (auth.currentUser?.uid!==uid) throw new Error();
  const res=await fetch('/api/mock-exam-email-preferences'+(update ? `?audience=${update.key}&subscribe=${update.value?1:0}` : ''), {
    method:update?'PUT':'GET',headers:{Authorization:`Bearer ${token}`},signal,
  });
  const p=await res.json();
  if (!res.ok || !p?.ok) throw new Error();
  return {announcements:!!p.announcements,registered:!!p.registered};
}
export function MockExamEmailPreference({uid}:{uid:string}) {
  const [pref,setPref]=useState<(State & {uid:string})|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const c=new AbortController();
    load(uid,undefined,c.signal).then(p=>{if(!c.signal.aborted)setPref({...p,uid});}).catch(()=>{});
    return ()=>c.abort();
  },[uid]);
  if(pref?.uid!==uid)return null;
  async function change(key:Audience,value:boolean) {
    setBusy(true);setError('');
    try {setPref({...await load(uid,{key,value}),uid});}
    catch {setError('Could not update your mock exam email preference.');}
    finally {setBusy(false);}
  }
  return <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
    <h3 className="font-semibold text-[var(--text)]">Mock exam emails</h3>
    <p className="mt-1 text-xs text-[var(--text-muted)]">Optional emails from Boardly. You can stop them anytime.</p>
    <label className="mt-2 flex min-h-11 items-center gap-2">
      <input type="checkbox" disabled={busy} checked={pref.announcements} onChange={e=>void change('announcements',e.target.checked)} />
      Announcements and registration deadlines
    </label>
    <label className="mt-1 flex min-h-11 items-center gap-2">
      <input type="checkbox" disabled={busy} checked={pref.registered} onChange={e=>void change('registered',e.target.checked)} />
      Reminders for mock exams I register for
    </label>
    {error && <p role="alert">{error}</p>}
  </section>;
}

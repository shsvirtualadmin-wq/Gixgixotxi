import { useEffect, useState } from 'react';
import { auth } from '@/lib/firebase';

type Preference = { available:boolean; subscribed:boolean };
export async function requestPracticeEmailPreference(uid:string, subscribe?:boolean | 'skip', signal?:AbortSignal, prompt=false):Promise<Preference & {showPrompt?:boolean}> {
  const current=auth.currentUser;
  if (!current || current.uid!==uid || current.isAnonymous) throw new Error('Sign in to manage practice emails.');
  const token=await current.getIdToken();
  if (auth.currentUser?.uid!==uid) throw new Error('Session changed');
  const query=new URLSearchParams();
  if (prompt) query.set('prompt','1');
  if (subscribe!==undefined) query.set('subscribe',subscribe==='skip'?'skip':subscribe?'1':'0');
  const res=await fetch(`/api/practice-emails${query.size?`?${query}`:''}`,{
    method:subscribe===undefined?'GET':'PUT',signal,headers:{Authorization:`Bearer ${token}`},
  });
  const d=await res.json().catch(()=>null);
  if (!res.ok || !d?.ok || typeof d.available!=='boolean' || typeof d.subscribed!=='boolean') {
    throw new Error('Could not update your email preference.');
  }
  return {available:d.available,subscribed:d.subscribed,showPrompt:d.showPrompt===true};
}
export function PracticeEmailPreference({uid}:{uid:string}) {
  const [pref,setPref]=useState<(Preference & {uid:string})|null>(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    requestPracticeEmailPreference(uid,undefined,controller.signal)
      .then(next=>{ if (!controller.signal.aborted) setPref({...next,uid}); })
      .catch(()=>{});
    return ()=>controller.abort();
  },[uid]);
  if (pref?.uid!==uid || (!pref.available && !pref.subscribed)) return null;
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
      <h3 className="font-semibold text-[var(--text)]">Daily practice email</h3>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Get up to one practice email a day when delivery is available. You can unsubscribe anytime.
      </p>
      <button type="button" aria-pressed={pref.subscribed} disabled={saving || (!pref.available && !pref.subscribed)}
        className="mt-3 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--text)] disabled:opacity-60"
        onClick={async()=>{
          setSaving(true);setError('');
          try { setPref({...await requestPracticeEmailPreference(uid,!pref.subscribed),uid}); }
          catch { setError('Could not change your subscription. Try again.'); }
          finally {setSaving(false);}
        }}>
        {saving?'Saving…':pref.subscribed?'Turn off daily emails':'Opt in to daily emails'}
      </button>
      {error && <p className="mt-2 text-xs text-[var(--text-muted)]" role="alert">{error}</p>}
    </section>
  );
}

import { useState } from 'react';
import { api } from '@/lib/api';
import { WeeklyArenaPublisher } from './WeeklyArenaPublisher';
export function ArenaSeries() {
  const [partner,setPartner]=useState('college-1');
  const [referrals,setReferrals]=useState('');
  async function checkReferrals(){setReferrals('Checking…');try{const res=await api.get<{referrals:null|{hosts:number;total:number;qualified:number}}>('/api/admin/arena-series',{requireAuth:true});const r=res.referrals;setReferrals(r?`${r.hosts} inviters · ${r.total} referrals · ${r.qualified} qualified (last 30 days, latest 1,000 records)`:'Referral totals unavailable');}catch{setReferrals('Referral totals unavailable');}}

  return <section className="my-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--text)]">
    <h2 className="text-xl font-bold">Arena &amp; Wingmates</h2>
    <WeeklyArenaPublisher />
    <details className="my-4">
      <summary className="cursor-pointer font-semibold">Institution invitation links</summary>
      <p className="my-2 text-sm">Assign one code per partner. Share the link with the class host. No message is sent automatically.</p>
      <select aria-label="Partner code" className="rounded border p-2 bg-[var(--surface)]" value={partner} onChange={e=>setPartner(e.target.value)}>
        {['school','college','academy','group'].flatMap(kind=>[1,2,3,4,5].map(i=><option key={kind+i}>{kind}-{i}</option>))}
      </select>
      <input aria-label="Invitation URL" readOnly onFocus={e=>e.target.select()} className="mt-2 block w-full bg-transparent border rounded p-2" value={window.location.origin+'/grand-line?utm_source='+partner+'&utm_medium=referral&utm_campaign=arena'}/>
      <button type="button" className="underline py-2" onClick={()=>void checkReferrals()}>Check referral totals</button><p role="status" className="text-sm">{referrals}</p>
    </details>
  </section>;
}

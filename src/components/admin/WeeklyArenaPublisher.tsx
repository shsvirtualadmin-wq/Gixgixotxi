import {useRef,useState} from 'react';
import { weeklyBanks, fullPaperSpec, nextArenaWeek, weeklyArenaWindow, WEEK_COUNT } from '@/constants/weeklyArenaPlan';
import { loadWeeklyTests, prepareWeeklyPaper, publishWeeklyPaper } from '@/services/weeklyArenaPublisher';

export function WeeklyArenaPublisher(){
  const [week,setWeek]=useState(nextArenaWeek()); const [selected,setSelected]=useState('all'); const [mode,setMode]=useState<'full'|'topic'|'both'>('both');
  const [busy,setBusy]=useState(false); const busyRef=useRef(false);const [message,setMessage]=useState(''); const [log,setLog]=useState<string[]>([]);
  const banks=selected==='all'?weeklyBanks:weeklyBanks.filter(b=>b.id===selected); const win=weeklyArenaWindow(week)!;
  function append(s:string){setLog(old=>[...old,s]);}
  async function run(){if(busyRef.current)return;busyRef.current=true;setBusy(true);setLog([]);
    try{
      const snapshot=await loadWeeklyTests(week);const known=new Set(snapshot.tests.filter(t=>t.status==='published'&&t.visibility==='public').map(t=>t.title));
      for(const bank of banks){for(const kind of (mode==='both'?['full','topic']:[mode]) as ('full'|'topic')[]){
        setMessage(`Checking ${bank.name}: ${kind} · week ${week}`);
        const expectedTitle=fullPaperSpec(bank,week).title;
        if(kind==='full'&&known.has(expectedTitle)){const prior=snapshot.tests.find(t=>t.title===expectedTitle&&t.status==='published'&&t.visibility==='public');const spec=fullPaperSpec(bank,week);append(prior?.questionCount===spec.expected&&prior.durationMinutes===spec.minutes?`${bank.name}: full mock already published.`:`${bank.name}: existing title has conflicting count or duration; manual review needed.`);continue;}
        try{
          const paper=await prepareWeeklyPaper(bank,week,kind);
          if(known.has(paper.title)){append(`${paper.title}: already published.`);continue;}
          const saved=await publishWeeklyPaper(paper);
          if(!saved.id||saved.questionCount!==paper.expectedCount)throw Error('Save not confirmed.');
          known.add(paper.title);append(`${paper.title}: ${saved.questionCount} questions, registration enabled.`);
        }catch(e){append(`${bank.name} ${kind}: ${e instanceof Error?e.message:'Unavailable'}`);}
      }}
      const verified=await loadWeeklyTests(week);setMessage(`${verified.tests.filter(t=>t.status==='published'&&t.visibility==='public').length} published tests confirmed for week ${week}. Review any blocked banks below.`);
    }catch(e){setMessage(e instanceof Error?e.message:'Publisher stopped. Recheck connection before retry.');}
    finally{busyRef.current=false;setBusy(false);}
  }
  const eligible=win.startAt>Date.now()&&win.startAt<=Date.now()+8*86400000;
  return <section className="my-4 rounded-2xl border border-[var(--border)] p-4 space-y-3"><h3 className="font-bold text-lg">Weekly entry-test mocks · 2026–27</h3><p>{WEEK_COUNT} weeks · {weeklyBanks.length} banks · {WEEK_COUNT*weeklyBanks.length} full-mock dates, plus bank-specific topic mocks. Upcoming windows are planned; publish one week at a time to protect free database limits.</p><div className="flex flex-wrap gap-2"><select className="rounded border bg-[var(--surface)] p-2" aria-label="Mock week" disabled={busy} value={week} onChange={e=>setWeek(Number(e.target.value))}>{Array.from({length:WEEK_COUNT},(_,i)=><option key={i+1} value={i+1}>Week {i+1} · {weeklyArenaWindow(i+1)?.date}</option>)}</select><select className="rounded border bg-[var(--surface)] p-2" aria-label="Entry-test bank" disabled={busy} value={selected} onChange={e=>setSelected(e.target.value)}><option value="all">All entry-test banks</option>{weeklyBanks.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select><select aria-label="Mock type" className="rounded border bg-[var(--surface)] p-2" disabled={busy} value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="both">Full + topic</option><option value="full">Full only</option><option value="topic">Topic only</option></select></div><button type="button" className="btn-primary px-4 py-2 rounded-xl" disabled={busy||!eligible} onClick={()=>void run()}>{busy?'Publishing…':'Prepare and publish selected upcoming papers'}</button>{!eligible&&<p>Only the next upcoming week can be published. All later dates remain on the calendar.</p>}<p role="status">{message}</p><ul className="max-h-80 overflow-auto text-sm space-y-2">{log.map((entry,i)=><li key={i}>{entry}</li>)}</ul></section>;
}

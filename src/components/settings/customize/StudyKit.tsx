import React,{useState,useEffect} from 'react';
import {readLocalCustomizePrefs,STUDY_TOOLS_CATALOG,type StudentCustomizePrefs} from '@/services/customizePreferencesService';

export function Notebook({uid}:{uid?:string}) {
  const questions=readLocalCustomizePrefs(uid).savedQuestions;
  return <details className="p-4 border rounded-2xl"><summary className="cursor-pointer font-semibold">Saved questions and mistakes ({questions.length})</summary>
    {questions.map(q=><details className="py-3" key={q.id}><summary>{q.subject} · {q.question}</summary>{q.correctOption}<p>{q.note}</p></details>)}
    <a className="underline block mt-3" href="/settings/customize-saved-questions">Manage notebook</a></details>
}

export function PracticeKit({uid,topic}:{uid?:string;topic?:string|null}){
 const p=readLocalCustomizePrefs(uid);
 const {targetTest:t,regionBoard:r}=p;
 const info=[t.primaryTest && `${t.primaryTest} goal ${t.targetScore}/${t.maxScore}`,r.board,r.city,topic && 'Review focus · '+topic].filter(Boolean);
 return <>{info.length>0 && <p className="text-sm break-words">{info.join(' · ')}</p>}
 {p.studyTools.length>0 && <details className="p-4 border rounded-2xl"><summary className="cursor-pointer font-semibold">Study tools</summary><StudyKit prefs={p}/></details>}</>
}

export function StudyKit({prefs}:{prefs:StudentCustomizePrefs}){
 const [tool,select]=useState('');
 const [word,lookup]=useState('');
 const [a,A]=useState(''),[b,B]=useState(''),[op,choose]=useState('+');
 const [end,setEnd]=useState(0),[now,tick]=useState(Date.now);
 const [index,next]=useState(0);
 const cards=prefs.savedQuestions;
 const card=cards[index%Math.max(1,cards.length)];
 const left=Math.max(0,Math.ceil((end-now)/1000));
 const timerRunning=left>0;
 useEffect(()=>{
   if(!end || !timerRunning)return;
   const id=setInterval(()=>tick(Date.now()),500);
   return ()=>clearInterval(id);
 },[end,timerRunning]);
 const x=Number(a),y=Number(b);
 const operations:Record<string,number>={'+':x+y,'−':x-y,'×':x*y,'÷':x/y,'xʸ':x**y,'√':Math.sqrt(x),'sin°':Math.sin(x*Math.PI/180),'cos°':Math.cos(x*Math.PI/180),'tan°':Math.tan(x*Math.PI/180),log:Math.log10(x)};
 const pair=['+','−','×','÷','xʸ'].includes(op);
 const button='border rounded-xl px-3 py-2 text-sm';
 const start=(m:number)=>{const t=Date.now();tick(t);setEnd(t+60000*m)};
 return <div className="py-3 space-y-3">
  <div className="flex flex-wrap gap-2">{STUDY_TOOLS_CATALOG.filter(t=>prefs.studyTools.includes(t.id)).map(t=>t.route?
   <a key={t.id} className={button} href={t.route}>{t.name}</a>:
   <button key={t.id} type="button" className={button} aria-pressed={tool===t.id} onClick={()=>select(tool===t.id?'':t.id)}>{t.name}</button>)}</div>
  {prefs.studyTools.includes('focus_timer') && !!end && <p role="timer">{left?Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'Time is up'}</p>}
  {prefs.studyTools.some(id=>id===tool) && <>
   {tool==='dictionary' && <div><input aria-label="Dictionary word" placeholder="Enter a word" className="border p-2 rounded-xl bg-transparent" value={word} onChange={e=>lookup(e.target.value)}/>
   {word.trim() && <a className="block underline mt-2" href={'https://dictionary.cambridge.org/dictionary/english/'+encodeURIComponent(word.trim().replace(/\s+/g,'-'))} target="_blank" rel="noreferrer">Look up in Cambridge Dictionary</a>}</div>}
   {tool==='scientific_calculator' && <div className="flex flex-wrap gap-2 items-center">
     <input type="number" className="w-20 bg-transparent border p-2" aria-label="First number" value={a} onChange={e=>A(e.target.value)}/>
     <select className="bg-transparent p-2" aria-label="Operation" value={op} onChange={e=>choose(e.target.value)}>{Object.keys(operations).map(o=><option key={o}>{o}</option>)}</select>
     {pair && <input type="number" className="w-20 bg-transparent border p-2" aria-label="Second number" value={b} onChange={e=>B(e.target.value)}/>}
     <output>{a && (!pair||b) ? Number.isFinite(operations[op])?'= '+Number(operations[op].toPrecision(10)):'Undefined':''}</output></div>}
   {tool==='focus_timer' && <div className="flex flex-wrap gap-2">{[25,5,10].map(m=><button className={button} key={m} onClick={()=>start(m)}>{m} min</button>)}<button className={button} onClick={()=>setEnd(0)}>Stop</button><small>Keep this page open.</small></div>}
   {tool==='flashcards' && (card?<div><details key={index}><summary>{card.question}</summary>{card.correctOption}<p>{card.note}</p></details><button className={button} onClick={()=>next(index+1)}>Next card</button></div>:<a href="/settings/customize-saved-questions" className="underline">Add questions to make flashcards</a>)}
  </>}
 </div>
}

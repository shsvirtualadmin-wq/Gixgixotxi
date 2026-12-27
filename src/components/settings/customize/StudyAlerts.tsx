import React,{useEffect,useState} from 'react';
import {readLocalCustomizePrefs,loadCustomizePrefsFromFirestore,studyDay,type StudentCustomizePrefs} from '@/services/customizePreferencesService';
import {subscribeUserStreak} from '@/services/boardlyStreakService';

type Alert={id:string;time:string;title:string;href:string};
export function dueAlerts(p:StudentCustomizePrefs,now:Date,streak?:{current:number;lastActiveDay:string|null}):Alert[]{
 const r=p.reminders;
 const local=new Date(now.getTime()+18000000);
 const clock=local.toISOString().slice(11,16);
 if(r.quietHoursEnabled && (clock<'07:00'||clock>='23:00'))return [];
 const weekDay=local.getUTCDay();
 const result:Alert[]=[];
 if(r.dailyPracticeEnabled && streak?.lastActiveDay!==studyDay(now))result.push({id:'practice',time:r.dailyPracticeTime,title:'Ready for your daily practice?',href:'/dashboard/practice'});
 if(r.streakAlertsEnabled && streak && streak.current>0 && streak.lastActiveDay!==studyDay(now))result.push({id:'streak',time:r.streakAlertTime,title:'Keep your study streak going',href:'/dashboard/practice'});
 const revision=r.revisionFrequency==='daily'||(r.revisionFrequency==='weekly'?weekDay===0:Math.floor(local.getTime()/86400000)%2===0);
 if(r.revisionRemindersEnabled && revision)result.push({id:'revision',time:'18:00',title:'Review your weak topics',href:'/settings/customize-weak-topics'});
 if(p.studyBuddy.sharingEnabled && p.studyBuddy.weeklyDigest && weekDay===0)result.push({id:'buddy',time:'19:00',title:'Review your weekly study summary',href:'/settings/customize-study-buddy'});
 for(const block of p.calendar.planBlocks){
   if(p.calendar.studyDays.includes(['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][weekDay])&&!block.completedToday)
     result.push({id:block.id,time:block.time,title:'Study '+block.subject,href:'/settings/customize-study-calendar'});
 }
 return result.filter(a=>a.time===clock);
}
export function StudyAlerts({uid,guest}:{uid:string;guest:boolean}){
 const [alerts,show]=useState<Alert[]>([]);
 useEffect(()=>{
   let live=true;
   let streak:{current:number;lastActiveDay:string|null}|undefined;
   const seen=new Set<string>();
   const check=()=>{
    if(!live)return;
    const now=new Date();
    for(const a of dueAlerts(readLocalCustomizePrefs(uid),now,streak)){
      const k=['boardly-alert',uid,studyDay(now),a.id,a.time].join(':');
      if(seen.has(k))continue;
      try{if(localStorage.getItem(k))continue;localStorage.setItem(k,'1')}catch{ /* The in-memory seen set still prevents repeats when local storage is unavailable. */ }
      seen.add(k);
      show(prev=>[...prev,a]);
      if(document.hidden && typeof Notification!=='undefined' && Notification.permission==='granted'){
        try{new Notification('Boardly',{body:a.title,tag:k})}catch{/* Mobile browsers may only support service worker alerts. */}
      }
    }
   };
   const stop=guest?undefined:subscribeUserStreak(uid,s=>{streak=s.state||undefined;check()});
   if(!guest)void loadCustomizePrefsFromFirestore(uid).then(check);
   check();
   const timer=setInterval(check,15000);
   window.addEventListener('boardly-prefs',check);
   document.addEventListener('visibilitychange',check);
   return ()=>{live=false;stop?.();clearInterval(timer);window.removeEventListener('boardly-prefs',check);document.removeEventListener('visibilitychange',check)};
 },[uid,guest]);
 if(!alerts.length)return null;
 return <aside role="status" className="fixed z-[9999] left-4 right-4 bottom-24 mx-auto max-w-md rounded-2xl bg-white text-slate-900 p-4 shadow-xl border flex items-center justify-between gap-3">
   <a className="font-semibold underline" href={alerts[0].href}>{alerts[0].title}</a>
   <button onClick={()=>show(prev=>prev.slice(1))}>Dismiss</button></aside>
}

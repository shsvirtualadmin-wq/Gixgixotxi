import { mcqOptionIdentity } from '../shared/mcqOptionIdentity.js';
import banks from "../shared/weeklyArenaBanks.json";
import { weeklyArenaWindow } from '../shared/weeklyArenaDates.js';
import { ensureRegistrationTables } from './grandLineRegistration.js';
const min = 60_000;
const clean = (v,cap) => typeof v==='string'&&v.trim().length<=cap?v.trim():'';
const key = s => s.trim().toLowerCase().replace(/\s+/g,' ');
const unexpected = message => Object.assign(new Error(message), {status:400});
async function deterministicId(week,bankId,kind) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`boardly-weekly-v1:${week}:${bankId}:${kind}`)));
  bytes[6]=(bytes[6]&15)|0x40; bytes[8]=(bytes[8]&63)|0x80;
  const h=[...bytes.slice(0,16)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
export async function weeklyArenaRead(db,week) {
  const win=weeklyArenaWindow(week); if(!win) throw unexpected('Invalid week.');
  const {results}=await db.prepare(`SELECT id,title,subject,status,visibility,question_count AS questionCount,duration_minutes AS durationMinutes,start_at AS startAt,end_at AS endAt FROM captain_tests WHERE start_at>=?1 AND start_at<=?2 ORDER BY start_at,title LIMIT 250`).bind(win.startAt,win.endAt).all();
  if(results.length===250) throw unexpected('Too many conflicting tests for this week.');
  return {week,tests:results};
}
export async function weeklyArenaPublish(db,user,body,now=Date.now()) {
  const week=body?.week, b=banks.find(x=>x.id===body?.bankId), kind=body?.kind;
  const win=weeklyArenaWindow(week);
  if(!user?.isSuperAdmin||!b||!win||!['full','topic'].includes(kind)) throw unexpected('Invalid weekly paper.');
  // Only the next upcoming week may be materialized; the calendar itself is already fixed to 2027.
  if(win.startAt<=now||win.startAt>now+8*86400000) throw unexpected('Only the next opening week can be published.');
  const title=clean(body.title,200), description=clean(body.description,1000), subject=clean(body.subject,80), duration=body.durationMinutes;
  const startAt=kind==='full'?win.startAt:Math.min(win.startAt+3*86400000,win.endAt-2*60*min);
  const endAt=win.endAt;
  if(!title||!description||!subject||!Number.isInteger(duration)||duration<5||duration>240||startAt+duration*min>endAt) throw unexpected('Invalid paper details.');
  const qs=body.questions;
  if(!Array.isArray(qs)||qs.length< (kind==='full'?45:15)||qs.length>200||qs.length!==body.expectedCount) throw unexpected('Incomplete paper.');
  const stems=new Set(),ids=new Set();
  const id=await deterministicId(week,b.id,kind);
  await ensureRegistrationTables(db);
  // Existing exact-title paper (e.g. a manually prepared one) is retained, never overwritten.
  const {results:existing}=await db.prepare(`SELECT id,title,question_count AS questionCount,status,visibility,start_at AS startAt,end_at AS endAt,duration_minutes AS durationMinutes FROM captain_tests WHERE id=?1 OR (title=?2 AND start_at=?3) LIMIT 3`).bind(id,title,startAt).all();
  if(existing.length){const r=existing[0];if(existing.length!==1||r.title!==title||r.questionCount!==qs.length||r.durationMinutes!==duration||r.startAt!==startAt||r.endAt!==endAt||r.status!=='published'||r.visibility!=='public') throw unexpected('Existing paper conflicts; no edits made.');return {id:r.id,existing:true,questionCount:r.questionCount};}
  const statements=[db.prepare(`INSERT INTO captain_tests (id,title,description,subject,question_count,duration_minutes,visibility,status,captain_uid,captain_name,crew_id,crew_name,attempts_count,avg_score,created_at,updated_at,start_at,end_at) VALUES (?,?,?,?,?,?,'public','published',?,'Boardly',NULL,'Boardly Arena',0,0,?,?,?,?)`).bind(id,title,description,subject,qs.length,duration,user.uid,now,now,startAt,endAt)];
  for(let i=0;i<qs.length;i++){
    const q=qs[i],text=clean(q?.question,2000),opts=Array.isArray(q?.options)?q.options.map(x=>clean(x,500)):[];
    if(!text||!q.id||q.universityId!==b.id||ids.has(q.id)||stems.has(key(text))||opts.length!==4||opts.some(x=>!x)||new Set(opts.map(mcqOptionIdentity)).size!==4||!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>3) throw unexpected('Invalid, duplicate, or foreign-bank question.');
    ids.add(q.id);stems.add(key(text));
    statements.push(db.prepare(`INSERT INTO test_questions (id,test_id,position,question_text,options_json,correct_index,explanation,topic,difficulty,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),id,i,text,JSON.stringify(opts),q.correctIndex,clean(q.explanation,2000),clean(q.topic,120)||subject,['easy','hard'].includes(q.difficulty)?q.difficulty:'medium',now));
  }
  statements.push(db.prepare('INSERT INTO grand_line_registration_windows(test_id,opens_at,closes_at) VALUES (?,?,?)').bind(id,now,startAt));
  await db.batch(statements);
  return {id,questionCount:qs.length,existing:false};
}

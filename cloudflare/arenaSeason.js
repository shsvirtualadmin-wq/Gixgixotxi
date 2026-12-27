import { ensureRegistrationTables } from './grandLineRegistration.js';
const day=86400000;
const first=Date.UTC(2027,0,11,15), last=Date.UTC(2027,10,10,15);
const tracks=['NUST NET Mathematics','MDCAT Biology','FAST Mathematics','IBA Quantitative','ECAT Physics','FBISE Mathematics','National Grand Mock'];
const kinds=['math','bio','math','math','physics','math','mixed'];
const labels={math:'Mathematics',bio:'Biology',physics:'Physics',mixed:'General'};
const filter={math:"lower(subject) like '%math%' OR lower(subject) like '%quantitative%'",bio:"lower(subject) like '%biolog%'",physics:"lower(subject) like '%physics%'"};
export function slots(){
 return Array.from({length:1+(last-first)/day},(_,i)=>{
   const start=first+i*day, date=new Date(start).toISOString().slice(0,10);
   const track=i%7, kind=kinds[track];
   return {i,start,date,id:'bf207a11-d6aa-478b-9baf-2027'+date.replaceAll('-',''),title:tracks[track]+' · '+date,subject:labels[kind],kind,qty:kind==='mixed'?20:10};
 });
}
const valid=`length(trim(question)) BETWEEN 12 AND 2000
 AND upper(trim(correct_answer)) IN ('A','B','C','D')
 AND length(trim(option_a)) BETWEEN 1 AND 500 AND length(trim(option_b)) BETWEEN 1 AND 500
 AND length(trim(option_c)) BETWEEN 1 AND 500 AND length(trim(option_d)) BETWEEN 1 AND 500
 AND lower(trim(option_a)) NOT IN (lower(trim(option_b)),lower(trim(option_c)),lower(trim(option_d)))
 AND lower(trim(option_b)) NOT IN (lower(trim(option_c)),lower(trim(option_d)))
 AND lower(trim(option_c)) != lower(trim(option_d))`;
export async function season(db,user,body,now){
 const all=slots();
 if(!body){
   const {results:present}=await db.prepare(`SELECT t.id,t.start_at AS start,t.title,t.status,t.visibility,t.question_count AS qty,w.closes_at AS closes,
    counts.actual AS actual
    FROM captain_tests t LEFT JOIN (SELECT test_id,count(*) actual FROM test_questions GROUP BY test_id) counts ON counts.test_id=t.id LEFT JOIN grand_line_registration_windows w ON w.test_id=t.id WHERE t.start_at BETWEEN ? AND ?`).bind(first,last).all();
   const ready=[], conflicts=[];
   for(const e of all){
     const match=present.find(t=>t.id===e.id || t.title===e.title);
     if(!match)continue;
     if(match.start===e.start && match.status==='published' && match.visibility==='public' && match.qty===e.qty && match.actual===e.qty && match.closes===e.start)ready.push(e.i);
     else conflicts.push(e.date);
   }
   if(ready.length===all.length || conflicts.length)return {ready,conflicts,rows:[],total:all.length};
   const pool={};
   for(const kind of Object.keys(filter)){
     const {results}=await db.prepare(`SELECT id FROM mcqs WHERE (${filter[kind]}) AND ${valid}
       GROUP BY lower(trim(question)) ORDER BY id LIMIT 3100`).all();
     pool[kind]=results.map(r=>r.id);
     // A fixed permutation keeps a retry on an unchanged bank aligned with the earlier batches.
     let seed=20270111;
     for(let k=pool[kind].length-1;k>0;k--){
       seed=seed*16807%2147483647;
       const j=seed%(k+1);
       [pool[kind][j],pool[kind][k]]=[pool[kind][k],pool[kind][j]];
     }
   }
   const available=Object.fromEntries(Object.entries(pool).map(([k,v])=>[k,v.length]));
   const rows=all.map(e=>({...e,ids:e.kind==='mixed'?[...pool.math.splice(0,10),...pool.physics.splice(0,10)]:pool[e.kind].splice(0,10)}));
   return {ready,conflicts,available,total:all.length,rows:rows.filter(r=>!ready.includes(r.i))};
 }
 const batch=body.rows;
 if(!Array.isArray(batch)||!batch.length||batch.length>4)throw Error('Invalid batch');
 const ids=batch.flatMap(r=>r.ids);
 if(ids.length>50 || new Set(ids).size!==ids.length)throw Error('Invalid selection');
 const {results}=await db.prepare(`SELECT id,subject,question,option_a,option_b,option_c,option_d,correct_answer,explanation,topic,difficulty FROM mcqs WHERE id IN (${ids.map(()=>'?').join(',')}) AND ${valid}`).bind(...ids).all();
 const bank=new Map(results.map(q=>[q.id,q]));
 const stmts=[];
 for(const row of batch){
   const e=all[row.i];
   if(!e||e.start<=now||row.ids.length!==e.qty)throw Error('Invalid date or length');
   stmts.push(db.prepare(`INSERT INTO captain_tests
    (id,title,description,subject,question_count,duration_minutes,visibility,status,captain_uid,captain_name,crew_id,crew_name,attempts_count,avg_score,created_at,updated_at,start_at,end_at)
    VALUES (?,?,?,?,?,?,'public','published',?,?,NULL,'Boardly Arena Crew',0,0,?,?,?,?)`)
    .bind(e.id,e.title,(e.kind==='mixed'?'Mathematics and physics':e.subject)+' practice from the Boardly bank. This is an unofficial practice set.',e.subject,e.qty,e.qty*1.5,user.uid,'Boardly',now,now,e.start,e.start+3600000));
   row.ids.forEach((id,i)=>{
     const q=bank.get(id);
     const kind=e.kind==='mixed'?(i<10?'math':'physics'):e.kind;
     if(!q||!({math:/math|quantitative/i,bio:/biolog/i,physics:/physics/i})[kind].test(q.subject))throw Error('Bank changed');
     const opts=[q.option_a,q.option_b,q.option_c,q.option_d];
     const diff=String(q.difficulty).toLowerCase();
     stmts.push(db.prepare(`INSERT INTO test_questions (id,test_id,position,question_text,options_json,correct_index,explanation,topic,difficulty,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),e.id,i,q.question,JSON.stringify(opts),'ABCD'.indexOf(q.correct_answer.trim().toUpperCase()),String(q.explanation||'').slice(0,2000),String(q.topic||q.subject).slice(0,120),['easy','hard'].includes(diff)?diff:'medium',now));
   });
   stmts.push(db.prepare('INSERT INTO grand_line_registration_windows(test_id,opens_at,closes_at) VALUES (?,?,?)').bind(e.id,now,e.start));
 }
 await ensureRegistrationTables(db);
 await db.batch(stmts);
 return {saved:batch.length};
}

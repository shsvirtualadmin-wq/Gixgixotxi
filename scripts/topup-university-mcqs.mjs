// Node 20+. Dry run by default. Uses Boardly's existing authenticated import API.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const TARGET = 3000;
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const files = args.filter(x => x !== '--apply');
if (files.some(x => x.startsWith('--'))) throw new Error('Usage: node scripts/topup-university-mcqs.mjs [approved-pool.json ...] [--apply]');
const paths = files.length ? files : [fileURLToPath(new URL('../data/university-mcq-topup-starter.json', import.meta.url))];
const token = process.env.BOARDLY_ADMIN_ID_TOKEN?.trim();
if (!token) throw new Error('Set BOARDLY_ADMIN_ID_TOKEN locally to a valid authorized admin ID token. Never commit it.');
if (apply && !files.length) throw new Error('Review the starter content first, then explicitly pass the approved JSON file with --apply.');
const norm = x => String(x ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const hash = x => createHash('sha256').update(x).digest('hex');
const candidate = new Map();
for (const path of paths) {
  const doc = JSON.parse(readFileSync(path,'utf8'));
  if (doc.version !== 1 || !doc.banks || !doc.pools) throw new Error('Invalid pool manifest: '+path);
  for (const [slug, mapping] of Object.entries(doc.banks)) {
    const rows = candidate.get(slug) || new Map();
    for (const [pool,subject] of Object.entries(mapping)) {
      if (!Array.isArray(doc.pools[pool]) || !norm(subject)) throw new Error('Missing pool or subject: '+slug+'/'+pool);
      for (const row of doc.pools[pool]) {
        const fields = ['topic','question','option_a','option_b','option_c','option_d','explanation'];
        if (fields.some(k => typeof row[k] !== 'string' || !row[k].trim()) ||
            !/^[ABCD]$/.test(row.correct_answer) ||
            !['easy','medium','hard'].includes(row.difficulty) ||
            new Set(['option_a','option_b','option_c','option_d'].map(k=>norm(row[k]))).size !== 4)
          throw new Error('Invalid question in '+pool+': '+row.question);
        const key = norm(row.question);
        const prev = rows.get(key);
        const clean = Object.fromEntries([...fields,'correct_answer','difficulty'].map(k=>[k,row[k]]));
        const item = {...clean,subject};
        if (prev && JSON.stringify(prev) !== JSON.stringify(item)) throw new Error('Conflicting duplicate: '+row.question);
        rows.set(key,item);
      }
    }
    candidate.set(slug,rows);
  }
}
async function api(path, body) {
  const url = new URL(path,'https://boardly.cfd');
  if (url.origin !== 'https://boardly.cfd') throw new Error('Unexpected host');
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {Authorization:'Bearer '+token,'Content-Type':'application/json','Cache-Control':'no-cache'},
    redirect:'error',cache:'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal:AbortSignal.timeout(60000)
  });
  if (!response.ok) throw new Error('HTTP '+response.status+' '+url.pathname);
  const data = await response.json();
  if (data.ok === false || data.success === false) throw new Error('API rejected '+url.pathname);
  return data;
}
async function snapshot(id) {
  let total, offset=0; const stems=new Set(), ids=new Set();
  do {
    const qs=new URLSearchParams({university_id:id,limit:'100',offset:String(offset),include_answers:'1',_t:String(Date.now())});
    const res=await api('/api/mcqs?'+qs);
    if (!Array.isArray(res.mcqs) || !Number.isSafeInteger(res.total) || res.total < 0) throw new Error('Invalid count for '+id);
    if (total!==undefined && total!==res.total) throw new Error('Bank changed while reading '+id+'; rerun.');
    total=res.total;
    for(const row of res.mcqs) {
      if(!row.id || row.university_id!==id || !norm(row.question) || ids.has(row.id)) throw new Error('Invalid bank page for '+id);
      ids.add(row.id); stems.add(norm(row.question));
    }
    if (!res.mcqs.length && offset<total) throw new Error('Incomplete bank page '+id);
    offset+=res.mcqs.length;
  } while(offset<total);
  if(offset!==total) throw new Error('Inconsistent bank count '+id);
  return {total,stems};
}
const list=await api('/api/universities?v='+Date.now());
if (!Array.isArray(list.universities) || !list.universities.length) throw new Error('No live university catalogue returned');
const ids=new Set(), slugs=new Set();
for (const bank of list.universities) {
  if (!bank.id || !bank.slug || ids.has(bank.id) || slugs.has(bank.slug)) throw new Error('Ambiguous live catalogue');
  ids.add(bank.id); slugs.add(bank.slug);
}
const summary=[];
for (const bank of list.universities) {
  const before=await snapshot(bank.id);
  const missing=Math.max(0,TARGET-before.total);
  const available=[...(candidate.get(bank.slug)?.entries() || [])].filter(([key])=>!before.stems.has(key));
  // Round-robin by subject/topic to prevent an early pool dominating the import.
  const groups=new Map();
  for(const pair of available){const k=pair[1].subject+'|'+pair[1].topic; const a=groups.get(k)||[]; a.push(pair); groups.set(k,a);}
  const ordered=[]; while(groups.size && ordered.length<missing){for(const [key,group] of groups){if(ordered.length>=missing)break;ordered.push(group.shift());if(!group.length)groups.delete(key);}}
  let imported=0,failed=0;
  if(apply) {
    for(let offset=0;offset<ordered.length;offset+=100){
      const chunk=ordered.slice(offset,offset+100);
      const rows=chunk.map(([key,r],i)=>({...r,rowIndex:offset+i+1,id:'mcq_topup_'+hash(bank.id+'\0'+key).slice(0,48)}));
      const res=await api('/api/mcqs/import-chunk',{university_id:bank.id,default_subject:rows[0].subject,default_topic:rows[0].topic,subject:rows[0].subject,topic:rows[0].topic,chunk_offset:offset,chunkOffset:offset,rows});
      const ok=res.imported??res.importedCount, bad=res.failed??res.skippedCount;
      if((res.ok!==true && res.success!==true)||res.universityId!==bank.id||!Number.isSafeInteger(ok)||!Number.isSafeInteger(bad)||ok<0||bad<0||ok+bad!==rows.length)throw new Error('Unconfirmed import for '+bank.slug+'; rerun to reconcile.');
      imported+=ok; failed+=bad;
      if(bad)console.error(bank.slug,'rejected rows:',JSON.stringify(res.errors??res.rowErrors??[]));
    }
  }
  const after=apply?await snapshot(bank.id):before;
  const projected=apply?after.total:before.total+ordered.length;
  const result={bank:bank.slug,before:before.total,distinctExistingStems:before.stems.size,candidates:available.length,planned:ordered.length,imported,failed,verified:after.total,remaining:Math.max(0,TARGET-projected)};
  summary.push(result); console.log(JSON.stringify(result));
}
console.table(summary);
if(summary.some(x=>x.remaining>0)) {console.error('Target not met for every bank. Supply more independently reviewed questions; do not fabricate counts.');process.exitCode=2;}

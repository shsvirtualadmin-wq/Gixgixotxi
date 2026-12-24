// Owner-run ONLY in a new dedicated Free MCQ-only project. No credentials in args/logs.
import fs from 'node:fs';
const raw=process.env.APPWRITE_MCQ_OWNER_KEY, project=process.env.MCQ_APPWRITE_PROJECT_ID, u=new URL(process.env.MCQ_APPWRITE_ENDPOINT||'https://invalid.invalid');
if(process.env.APPWRITE_MCQ_RUN!=='NEW_EMPTY_FREE_PROJECT'||!raw||!project||!/^([a-z0-9-]+\.)?cloud\.appwrite\.io$/.test(u.hostname)||u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||!['/v1','/v1/'].includes(u.pathname))throw Error('Configure the dedicated Free project explicitly before running provisioning.');
const base=u.origin+'/v1';
const schema=JSON.parse(fs.readFileSync(new URL('../cloudflare/mcq-appwrite/schema.json',import.meta.url),'utf8'));
async function req(method,p,data){
 const r=await fetch(base+p,{method,redirect:'error',headers:{'X-Appwrite-Project':project,'X-Appwrite-Key':raw,'Content-Type':'application/json','X-Appwrite-Response-Format':'2.8.0'},...(data?{body:JSON.stringify(data)}:{})});
 const x=await r.json().catch(()=>null);
 if(!r.ok){const e=new Error('Appwrite schema operation failed ('+r.status+')');e.status=r.status;throw e;}return x;
}
const root='/tablesdb';
const src=await req('GET',root+'?queries[]='+encodeURIComponent(JSON.stringify({method:'limit',values:[2]})));
if(!Array.isArray(src.databases)||src.databases.length!==0)throw Error('Project is not empty; stop and inspect manually. No existing database has been changed.');
const db=await req('POST',root,schema.database);
if(db.$id!==schema.database.databaseId||!['serverless',null].includes(db.specification)||db.enabled!==false)throw Error('Unexpected database type or enabled state; stop and inspect.');
const tablePath=root+'/'+db.$id+'/tables';
const t=await req('POST',tablePath,schema.table);
if(t.$id!==schema.table.tableId||t.enabled!==false||t.rowSecurity!==false||!Array.isArray(t.$permissions)||t.$permissions.length!==0)throw Error('Unexpected table state; stop and inspect.');
for(let n=0;n<40;n++){
 const current=await req('GET',tablePath+'/'+t.$id);
 const cols=current.columns, idx=current.indexes;
 if(!Array.isArray(cols)||!Array.isArray(idx))throw Error('Missing table metadata; inspect Console.');
 if(cols.some(c=>c.status==='failed')||idx.some(c=>c.status==='failed'))throw Error('Schema processing failed; inspect Console.');
 if(cols.length===schema.table.columns.length&&idx.length===schema.table.indexes.length&&cols.every(c=>c.status==='available')&&idx.every(c=>c.status==='available')){
  if(schema.table.columns.some(expected=>!cols.some(c=>c.key===expected.key&&c.required===expected.required)))throw Error('Column schema mismatch.');
  console.log('Dedicated empty private Appwrite MCQ schema created; owner must verify permission/column/index details in Console before issuing scoped runtime keys.');process.exit(0);
 }
 await new Promise(r=>setTimeout(r,1500));
}
throw Error('Schema still processing. Do not rerun creation; inspect the existing empty database.');

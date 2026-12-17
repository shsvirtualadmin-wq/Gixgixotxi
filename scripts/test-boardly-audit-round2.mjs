import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {arenaStatus,arenaDeadline,arenaStart,arenaGetSession,arenaSubmission} from '../cloudflare/arenaSession.js';
import {POST_QUOTA_PREDICATE,POST_QUOTA_COUNTER_SQL,postQuotaBinds} from '../cloudflare/postSafety.js';

function makeD1(){
 const sql=new DatabaseSync(':memory:');
 const db={prepare(q){return {bind(...args){this.args=args;return this;},async run(){const r=sql.prepare(q).run(...(this.args||[]));return {success:true,meta:{changes:Number(r.changes)}}},async first(){return sql.prepare(q).get(...(this.args||[]))||null;}}}};
 return {sql,db};
}
const now=1800000000000;
const base={id:'mock',visibility:'public',status:'published',durationMinutes:10,statusMode:'auto'};
test('Arena blocks unpublished, private, scheduled and ended tests',()=>{
 for(const t of [{...base,visibility:'private'},{...base,status:'draft'},{...base,status:'unpublished'},{...base,startAt:now+1},{...base,endAt:now},{...base,statusMode:'forceEnded'},{...base,resultsFinalised:true}]) assert.notEqual(arenaStatus(t,now),'live');
 assert.equal(arenaStatus({...base,startAt:now,endAt:now+1000},now),'live');
});
test('Arena force-live respects visibility and auto deadline respects end time',()=>{
 assert.equal(arenaStatus({...base,startAt:now+999,statusMode:'forceLive'},now),'live');
 assert.equal(arenaStatus({...base,visibility:'private',statusMode:'forceLive'},now),'draft');
 assert.equal(arenaDeadline({...base,endAt:now+100},now),now+100);
 assert.equal(arenaDeadline({...base,endAt:now+100,statusMode:'forceLive'},now),now+600000);
});
test('Arena start is durable, per-user, and retries do not reset time',async()=>{
 const {db}=makeD1();
 const first=await arenaStart(db,base,'a',now);
 const refreshed=await arenaStart(db,base,'a',now+50000);
 assert.deepEqual(first,refreshed);
 assert.equal((await arenaGetSession(db,'mock','b')),null);
 assert.equal((await arenaStart(db,base,'b',now+100)).startedAt,now+100);
});
test('Arena rejects submissions without start and calculates elapsed server-side',()=>{
 assert.equal(arenaSubmission(base,null,now).code,'ATTEMPT_NOT_STARTED');
 const session={startedAt:now,deadlineAt:now+600000};
 assert.equal(arenaSubmission(base,session,now+42000).timeTakenSeconds,42);
 assert.equal(arenaSubmission({...base,visibility:'private'},session,now+1).ok,false);
 assert.equal(arenaSubmission({...base,statusMode:'forceEnded'},session,now+1).ok,false);
 assert.equal(arenaSubmission(base,session,now+610001).code,'ATTEMPT_EXPIRED');
 assert.equal(arenaSubmission(base,session,now+605000).timeTakenSeconds,600);
});
test('atomic post insert enforces cap and deletion does not replenish quota',()=>{
 const {sql}=makeD1();
 sql.exec('CREATE TABLE posts(id TEXT PRIMARY KEY,real_author_uid TEXT,author_uid TEXT,created_at INTEGER); CREATE TABLE rate_limits(rate_key TEXT PRIMARY KEY,count INTEGER,window_start INTEGER)');
 const window={dateKey:'day',windowStartMs:100,resetAtMs:200};
 const post=(id,uid='a')=>{
  const binds=postQuotaBinds(uid,window,2);
  sql.exec('BEGIN IMMEDIATE');
  try {
   const result=sql.prepare('INSERT INTO posts SELECT ?,?,?,? WHERE '+POST_QUOTA_PREDICATE).run(id,uid,uid,150,...binds.predicate);
   sql.prepare(POST_QUOTA_COUNTER_SQL).run(...binds.counter);
   sql.exec('COMMIT');return Number(result.changes);
  }catch(e){sql.exec('ROLLBACK');throw e}
 };
 assert.equal(post('1'),1);assert.equal(post('2'),1);assert.equal(post('3'),0);
 assert.equal(sql.prepare('SELECT count FROM rate_limits WHERE rate_key=?').get('post_daily:a:day').count,2);
 sql.exec("DELETE FROM posts WHERE id='1'");
 assert.equal(post('4'),0);assert.equal(post('5','b'),1);
});
test('post quota accounts for posts made before counter existed',()=>{
 const {sql}=makeD1();
 sql.exec("CREATE TABLE posts(id TEXT PRIMARY KEY,real_author_uid TEXT,author_uid TEXT,created_at INTEGER); CREATE TABLE rate_limits(rate_key TEXT PRIMARY KEY,count INTEGER,window_start INTEGER); INSERT INTO posts VALUES('old','a',NULL,150)");
 const b=postQuotaBinds('a',{dateKey:'day',windowStartMs:100,resetAtMs:200},2);
 assert.equal(Number(sql.prepare('INSERT INTO posts SELECT ?,?,?,? WHERE '+POST_QUOTA_PREDICATE).run('new','a','a',150,...b.predicate).changes),1);
 sql.prepare(POST_QUOTA_COUNTER_SQL).run(...b.counter);
 assert.equal(sql.prepare('SELECT count FROM rate_limits').get().count,2);
});
test('answer normalization rejects missing, empty and invalid keys',()=>{
 const src=readFileSync(new URL('../src/services/testEngine.ts',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('export function normalizeCorrectAnswer('),src.indexOf('function buildGuestAttemptHeaders()')).replace('export function','function');
 const normalize=new Function(stripTypeScriptTypes(fn)+'\nreturn normalizeCorrectAnswer;')();
 const opts=['A text','B text','C text','D text'];
 for(const key of [undefined,null,'',' ',99,'garbage'])assert.equal(normalize(key,opts),null);
 assert.equal(normalize(1,opts).correctIndex,1);
 assert.equal((src.match(/if \(!resolved\) throw new Error\('Some answer keys are unavailable/g)||[]).length,2);
});
test('regression guards present on authentication and Firestore paths (static; not emulator)',()=>{
 const auth=readFileSync(new URL('../functions/api/auth/[[path]].ts',import.meta.url),'utf8');
 const rename=auth.slice(auth.indexOf("if (subPath === 'username-register'"),auth.indexOf('// ─── G1b.'));
 assert.match(rename,/if \(!verifiedToken\?\.uid\)/);assert.doesNotMatch(rename,/verifiedToken\?\.uid \|\| body\.uid/);
 assert.doesNotMatch(rename,/INSERT OR REPLACE INTO user_usernames/);
 const release=auth.slice(auth.indexOf("if (subPath === 'username-release'"),auth.indexOf('// ─── G3.'));
 assert.match(release,/410/);assert.doesNotMatch(release,/DELETE FROM user_usernames/);
 const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
 assert.match(rules,/ownsAttempt\(resource.data\) && ownsAttempt\(request.resource.data\)/);
 assert.match(rules,/followEdgeDelta\(actor,target\) != 0/);
 assert.match(rules,/isoExpiryIsFuture\(val\)/);
 const refs=rules.slice(rules.indexOf('match /referrals/{userId}'),rules.indexOf('match /attempts/{attemptId}',rules.indexOf('match /referrals/{userId}')));
 assert.match(refs,/allow update, delete: if isAdmin\(\)/);
 assert.doesNotMatch(refs,/allow read: if signedIn\(\);/);
});

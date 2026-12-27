import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { D1AuthRateLimitStore, AuthRateLimitUnavailable } from '../../functions/_utils/d1AuthRateLimitStore';
import type { RewardsD1Database } from '../../functions/_utils/firestoreRestAdmin';
function fixture(cols:string[]) {
  const sqlite=new DatabaseSync(':memory:');
  const [key, count, start, blocked, updated]=cols;
  sqlite.exec(`CREATE TABLE login_rate_limits (${key} TEXT PRIMARY KEY,${count} INTEGER NOT NULL,${start} INTEGER NOT NULL,${blocked} INTEGER,${updated} INTEGER NOT NULL)`);
  const adapt = (sql:string) => {
    // node:sqlite binds named SQL parameters by object; D1 uses numbered params.
    sql=sql.replace(/\?(\d+)/g, ':p$1');
    const prepared=sqlite.prepare(sql);
    let args:any[]=[];
    const bindings=()=>Object.fromEntries(args.map((v,i)=>['p'+(i+1),v]));
    const s:any={bind(...values:any[]){args=values;return s;},async first(){return (args.length ? prepared.get(bindings()) : prepared.get())??null;},async all(){return {results:(args.length ? prepared.all(bindings()) : prepared.all())};},async run(){if(args.length) prepared.run(bindings()); else prepared.run();return {success:true};}};
    return s;
  };
  const db={prepare:adapt,batch:async()=>[]} as RewardsD1Database;
  return {sqlite,db};
}
for (const cols of [
  ['key','attempts','window_start','blocked_until','updated_at'],
  ['rate_key','attempt_count','window_start','locked_until','updated_at'],
  ['rate_key','attempts','window_start_ms','blocked_until_ms','updated_at_ms'],
]) {
  test('real SQLite schema '+cols.join(' '), async()=>{
    const {sqlite,db}=fixture(cols),store=new D1AuthRateLimitStore(db,1000);
    try {
      sqlite.exec("INSERT INTO login_rate_limits VALUES ('existing',4,100,1100,100)");
      assert.equal(await store.limited('existing',1099,5),true,'existing lock preserved');
      assert.equal(await store.record('existing',101,5),5);
      assert.equal(await store.limited('existing',1100,5),true);
      assert.equal(await store.record('new',100,5),1);
      const counts=await Promise.all(Array.from({length:9},()=>store.record('new',101,5)));
      assert.deepEqual(counts.sort((a,b)=>a-b),[2,3,4,5,6,7,8,9,10]);
      assert.equal(await store.limited('new',500,5),true);
      assert.equal(await store.record('new',1200,5),1);
      assert.equal(await store.limited('new',1200,5),false);
      await store.clear('new');
      assert.equal(await store.read('new'),null);
      assert.ok(await store.read('existing'));
    } finally {sqlite.close();}
  });
}
test('unknown schema fails closed rather than zero',async()=>{
  const {sqlite,db}=fixture(['bad_key','attempts','window_start','blocked_until','updated_at']);
  try {await assert.rejects(new D1AuthRateLimitStore(db,1000).limited('x',1,5),AuthRateLimitUnavailable);}
  finally{sqlite.close();}
});
test('quota and storage failures propagate rather than silently succeeding',async()=>{
  const quota=new Error('daily row read limit');
  const db:any={prepare(){throw quota;}};
  await assert.rejects(new D1AuthRateLimitStore(db,1000).limited('x',1,5),e=>e===quota);
  const {sqlite,db:valid}=fixture(['key','attempts','window_start','blocked_until','updated_at']);
  const store=new D1AuthRateLimitStore(valid,1000);
  await store.read('x');sqlite.close();
  await assert.rejects(store.record('x',1,5),AuthRateLimitUnavailable);
  await assert.rejects(store.clear('x'),AuthRateLimitUnavailable);
});

test('actual username login route rejects the eleventh invalid attempt and does not call identity provider',async()=>{
  const {handleAuthApiRequest}=await import('../../functions/api/auth/[[path]]');
  const {sqlite,db}=fixture(['key','attempts','window_start','blocked_until','updated_at']);
  try {
    // Auth schema startup is outside this test fixture. Other request queries use
    // synthetic empty values, with the rate-limit SQL executed on real SQLite.
    const proxy:RewardsD1Database={batch:async()=>[],prepare(q){
      if(/login_rate_limits/i.test(q))return db.prepare(q);
      const stmt:any={bind(){return stmt;},first:async()=>null,all:async()=>({results:[]}),run:async()=>({success:true})};return stmt;
    }};
    for(let i=0;i<11;i++){
      const result=await handleAuthApiRequest({request:new Request('https://boardly.cfd/api/auth/login-username',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({identifier:'fixture_only',password:''})}),env:{DB:proxy},dbOverride:proxy,nowMsOverride:10000+i});
      assert.equal(result.status,i===10?429:401);
    }
    assert.deepEqual(sqlite.prepare('SELECT attempts FROM login_rate_limits ORDER BY key').all().map(r=>r.attempts),[10,10]);
  }finally{sqlite.close();}
});

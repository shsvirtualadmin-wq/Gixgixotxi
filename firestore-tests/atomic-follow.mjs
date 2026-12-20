import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {writeBatch,increment,doc,getDocFromServer} from 'firebase/firestore';
import assert from 'node:assert/strict';
const env=await initializeTestEnvironment({projectId:'demo-boardly',firestore:{host:'127.0.0.1',port:8282,rules:readFileSync(new URL('../firestore.rules', import.meta.url),'utf8')}});
try{

await env.withSecurityRulesDisabled(async ctx=>{
const db=ctx.firestore();
for(const uid of ['alice','bob']) for(const c of ['users','publicProfiles'])await db.doc(c+'/'+uid).set({uid,role:'student',followersCount:uid==='bob'?4:0,followingCount:0})
});
const db=env.authenticatedContext('alice',{email:'a@example.com',email_verified:true}).firestore();
const edge=doc(db,'follows/alice_bob'),a=doc(db,'publicProfiles/alice'),b=doc(db,'publicProfiles/bob');
async function toggle(yes){
 const tx=writeBatch(db),delta=increment(yes?1:-1);
 if(yes)tx.set(edge,{followerId:'alice',followingId:'bob'});else tx.delete(edge);
 for(const c of ['users','publicProfiles'])for(const key of ['alice/following/bob','bob/followers/alice']){let ref=doc(db,c+'/'+key);if(yes)tx.set(ref,{uid:'bob'});else tx.delete(ref)}
 for(const ref of [a,doc(db,'users/alice')])tx.update(ref,{followingCount:delta,lastFollowTargetUid:'bob',updatedAt:1});
 tx.update(b,{followersCount:delta,updatedAt:1});return tx.commit()
}
await assertSucceeds(toggle(true));assert.equal((await getDocFromServer(b)).data().followersCount,5);
await assertSucceeds(toggle(false));assert.equal((await getDocFromServer(b)).data().followersCount,4);
await assertFails(writeBatch(db).update(b,{followersCount:2}).commit());
await assertFails(writeBatch(db).update(a,{followingCount:5}).commit());
await assertFails(writeBatch(db).set(edge,{followerId:'alice',followingId:'bob'}).commit());
console.log('Atomic follow tests passed');
}finally{await env.cleanup()}

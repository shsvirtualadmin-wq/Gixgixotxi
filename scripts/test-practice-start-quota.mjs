import {build} from 'esbuild';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const stubs={
 'firebase/firestore': "export const doc=(_db,...path)=>({id:path.at(-1)||'generated'});export const collection=()=>({});export const serverTimestamp=()=>123; export const setDoc=(ref,data)=>globalThis.fixtureSave(ref,data);",
 '@/lib/firebase':"export const db={};export const auth={currentUser:{uid:'test-user'}};",
 '@/lib/api':"export const getBearerToken=async()=> 'fixture'; export const getStoredGuestSessionToken=()=>null;",
};
const {outputFiles}=await build({entryPoints:['src/services/testLimits.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'test-only-storage',setup(plugin){
 plugin.onResolve({filter:/^(firebase\/firestore|@\/lib\/(firebase|api))$/},({path})=>({path,namespace:'fixture'}));
 plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}));
}}]});
const service=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
test('preparing a practice test saves its configuration without consuming a test; a failed save never calls quota',async t=>{
 const request=t.mock.method(globalThis,'fetch',async()=>{throw Error('quota should not be called');});
 let saved;
 globalThis.fixtureSave=async(ref,data)=>{saved={ref,data}};
 const payload={mode:'drill',subject:'Physics',chapters:['Power','Energy'],difficulty:'hard',status:'preparing'};
 const start=await service.startTestSessionWithLimit({uid:'test-user',customAttemptId:'attempt-1',attemptPayload:payload,deferUntilReady:true});
 assert.equal(start.attemptId,'attempt-1');assert.equal(saved.data.quotaPending,true);assert.deepEqual(saved.data.chapters,payload.chapters);assert.equal(request.mock.callCount(),0);
 globalThis.fixtureSave=async()=>{throw Error('storage unavailable');};
 await assert.rejects(service.startTestSessionWithLimit({uid:'test-user',customAttemptId:'attempt-2',attemptPayload:payload,deferUntilReady:true}),/storage unavailable/);
 assert.equal(request.mock.callCount(),0);
 delete globalThis.fixtureSave;
});
test('ready runner uses the identical attempt ID for its atomic server quota claim',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{calls.push([url,JSON.parse(opts.body)]);return Response.json({attemptId:'attempt-1',testsStarted:1,dateKey:'2026-12-27'});});
 await service.startTestSessionWithLimit({uid:'test-user',customAttemptId:'attempt-1',attemptPayload:{mode:'drill'},skipAttemptDocWrite:true});
 assert.equal(calls[0][0],'/api/usage/daily/start-test');
 assert.equal(calls[0][1].customAttemptId,'attempt-1');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

test('Topic Mastery first render handles undefined bank and catalog before network responses', async()=>{
  const {outputFiles}=await build({
    stdin:{contents:`
    import React from 'react';
    import {renderToStaticMarkup} from 'react-dom/server';
    import {MemoryRouter} from 'react-router-dom';
    import {TopicMasteryPage} from './src/pages/dashboard/TopicMasteryPage';
    export const render=()=>renderToStaticMarkup(<MemoryRouter initialEntries={['/dashboard/topic-mastery?bank=uni_nust_net']}><TopicMasteryPage/></MemoryRouter>);
    `,resolveDir:process.cwd(),loader:'tsx'},
    bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',
    loader:{'.css':'empty'},plugins:[{name:'no-network',setup(plugin){
      plugin.onResolve({filter:/TopicMasteryGate$/},()=>({path:'gate',namespace:'render-fixture'}));
      plugin.onResolve({filter:/universityMcqService$/},()=>({path:'service',namespace:'render-fixture'}));
      plugin.onLoad({filter:/.*/,namespace:'render-fixture'},({path})=>({contents:path==='gate'?'export const TopicMasteryGate=({children})=>children;':'export const fetchUniversities=async()=>[]; export const fetchUniversityTopics=async()=>({subjects:[]});'}));
    }}]});
  // The isolated render bundle is local test code only.
  const {createRequire}=await import('module');
  const m={exports:{}};
  new Function('require','module','exports',outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const html=m.exports.render();
  assert.match(html,/Topic Mastery/);
  assert.match(html,/Loading exam banks/);
});

import assert from 'node:assert/strict';
import ts from 'typescript';
import fs from 'node:fs';
import { readArenaScheduleWindow } from '../cloudflare/arenaScheduleWindow.js';
const js=ts.transpileModule(fs.readFileSync('functions/_utils/arenaSeries.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const { series }=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
for(const date of ['2026-12-27T02:00Z','2026-12-28T15:00Z','2027-01-01T22:00Z','2027-03-15T14:59Z']){
  const now=Date.parse(date);
  const events=series(now);
  assert.equal(events.length,14);
  assert.equal(new Date(events[0].scheduleWindow.startAt).getUTCDay(),1);
  assert.equal(new Set(events.map(e=>e.title)).size,14);
  const prompts=new Set();
  for(const [i,e] of events.entries()){
    const w=e.scheduleWindow;
    assert.ok(readArenaScheduleWindow(w,now).ok);
    assert.equal(w.startAt,events[0].scheduleWindow.startAt+i*86400000);
    assert.ok(w.startAt>now && w.startAt-now<=(7+i)*86400000);
    assert.equal(new Date(w.startAt).getUTCHours(),15);
    assert.equal(e.questions.length,i%7===6?20:10);
    for(const q of e.questions){
      assert.equal(new Set(q.options).size,4);
      assert.ok(q.options[q.correctIndex]);
      assert.ok(!prompts.has(q.question),q.question);
      prompts.add(q.question);
    }
  }
}
console.log('Arena schedule, PKT boundaries and question integrity passed');
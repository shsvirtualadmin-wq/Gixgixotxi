import assert from 'node:assert/strict';
import { requestedQuizSize as size,validateStructuredAiReply as validate,parseStructuredAiMessage as parse } from '../shared/aiStructuredSchema.js';
import {compactQuickMentorReply as compact} from '../shared/aiQuickReply.js';
const question={q:'Which of the following physical quantities is a scalar? A) Force, B) Velocity, C) Work, D) Momentum',options:['Force','Velocity','Work','Momentum'],answer:2,why:'Work is a scalar.'};
const quiz=n=>JSON.stringify({type:'mcq',topic:'physics',questions:Array.from({length:n},(_,i)=>({...question,q:i?('Q'+i+'?'):question.q}))});
for (const [text,n] of [['Ask me five MCQs, one at a time. Wait for my answer and explain each mistake. Topic:',5],['10 more',10],['More',5],['Give me 5 MCQs on mixed exam topics.',5],['one question',1],['[Student preferences — 3 MCQs]\n\n10 more',10]]){
 assert.equal(size(text),n);
 const input={mentorId:1,latestUserText:text,depthId:0};
 if(n>1)assert.equal(validate(quiz(1),input).valid,false);
 const check=validate(quiz(n),input);
 assert.equal(check.valid,true,check.error);
 assert.equal(compact(check.payload,0,size(text)).questions.length,n);
 assert.equal(check.payload.questions[0].q,'Which of the following physical quantities is a scalar?');
 assert.equal(check.payload.questions[0].answer,2);
}
assert.equal(parse(quiz(1)).questions[0].q,'Which of the following physical quantities is a scalar?');
assert.equal(size('Explain chapter 10'),null);
assert.equal(size('10 MCQs one at a time'),10);
assert.equal(size('15 MCQs'),null);
assert.equal(validate(quiz(1),{mentorId:1,latestUserText:'Physics'}).valid,true);
console.log('Quiz regression checks passed');

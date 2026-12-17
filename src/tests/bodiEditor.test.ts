import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Bodi,choices,start,pick,type Category} from '../components/profile/BodiArt';

test('Every Bodi choice produces a distinct preview within its category',()=>{
 for(const key of Object.keys(choices) as Category[]){
   const variants=choices[key].map((_,i)=>renderToStaticMarkup(createElement(Bodi,{look:pick(start,key,i)})));
   assert.equal(new Set(variants).size,variants.length,key);
   for(const svg of variants)assert.doesNotMatch(svg,/NaN|undefined|<image/);
 }
});
test('Both hands remain independent and cover retains the chosen outfit',()=>{
 const look=pick(pick(start,'Left hand',3),'Right hand',4);
 assert.equal(look['Left hand'],3);
 assert.equal(look['Right hand'],4);
 assert.equal(start['Left hand'],0);
 const cover=renderToStaticMarkup(createElement(Bodi,{look,wide:true}));
 assert.match(cover,/viewBox="0 0 960 320"/);
 assert.match(cover,/#006641/);
 assert.match(cover,/#0db5aa/);
});

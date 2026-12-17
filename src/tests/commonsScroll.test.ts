import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createScrollHeader} from '../hooks/scrollHeader.ts';

test('Commons follows fast swipes, reversals and resets without a stale settle', () => {
  let transform = '';
  const attributes = new Set<string>();
  const node = {
    isConnected:true, offsetHeight:62,
    style: { setProperty: (_:string, value:string)=>{transform=value;}, removeProperty:()=>{transform='';} },
    toggleAttribute: (name:string, on:boolean)=>on?attributes.add(name):attributes.delete(name),
    setAttribute: (name:string)=>attributes.add(name),
    removeAttribute: (name:string)=>attributes.delete(name),
  };
  let pending = false;
  const env = globalThis as any;
  const oldWindow = env.window, oldDocument = env.document;
  env.document = {querySelector:()=>node};
  env.window = { setTimeout:()=>{pending=true;return 1;},clearTimeout:()=>{pending=false;} };
  try {
    const header = createScrollHeader(true);
    header.move(90,false);
    assert.equal(transform,'translate3d(0,-64px,0)');
    assert.equal(pending,false);
    header.move(-42,false);
    assert.equal(transform,'translate3d(0,-22px,0)');
    assert.equal(pending,true);
    header.move(60,false);
    assert.equal(pending,false);
    header.move(-1,true);
    assert.equal(transform,'translate3d(0,0px,0)');
    header.reset();
    assert.equal(attributes.size,0);
    assert.equal(transform,'');
  } finally {
    env.window=oldWindow;
    env.document=oldDocument;
  }
});

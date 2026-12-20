import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commonsFeedKey as key, commonsFeedView as view } from '../src/pages/commons/commonsFeedStatus.ts';

const latest = key('all', 'all', 'student');
const physics = key('all', 'physics', 'student');

test('a cached unfiltered page cannot report that Physics has no posts', () => {
  assert.equal(view(physics, { key: latest, phase: 'ready' }, 0, false, false), 'pending');
  assert.equal(view(physics, { key: physics, phase: 'pending' }, 0, false, false), 'pending');
  assert.equal(view(physics, { key: physics, phase: 'ready' }, 1, false, false), 'posts');
});

test('a matching cached post stays visible during a refresh', () => {
  assert.equal(view(physics, undefined, 1, false, false), 'posts');
  assert.equal(view(physics, { key: physics, phase: 'pending' }, 1, false, false), 'posts');
});

test('only a settled result for the same tab, subject and account may be empty', () => {
  const empty = { key: physics, phase: 'ready' } as const;
  assert.equal(view(physics, empty, 0, false, false), 'empty');
  assert.equal(view(key('trending', 'physics', 'student'), empty, 0, false, false), 'pending');
  assert.equal(view(key('all', 'physics', 'other'), empty, 0, false, false), 'pending');
  assert.equal(view(key('all', 'physics', 'student', 'post-id'), empty, 0, false, false), 'pending');
});

test('failed and incomplete reads are not empty results', () => {
  assert.equal(view(physics, { key: physics, phase: 'error' }, 0, false, false), 'error');
  const ready = { key: physics, phase: 'ready' } as const;
  assert.equal(view(physics, ready, 0, true, false), 'more');
  assert.equal(view(physics, ready, 0, true, true), 'pending');
});

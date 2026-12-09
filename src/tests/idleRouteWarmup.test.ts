import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runIdleRouteWarmups, type RouteWarmupHost } from '../lib/idleRouteWarmup';

function fixture() {
  let id = 0;
  let enabled = true;
  const timers = new Map<number, () => void>();
  const callbacks = new Map<number, (deadline: Pick<IdleDeadline, 'timeRemaining'>) => void>();
  const host: RouteWarmupHost = {
    canWarm: () => enabled,
    setDelay: (job) => { timers.set(++id, job); return id; },
    clearDelay: (key) => { timers.delete(key); },
    requestIdle: (job) => { callbacks.set(++id, job); return id; },
    cancelIdle: (key) => { callbacks.delete(key); },
  };
  const delay = () => {
    const [key, job] = timers.entries().next().value!;
    timers.delete(key);
    job();
  };
  const idle = (budget: number) => {
    const [key, job] = callbacks.entries().next().value!;
    callbacks.delete(key);
    job({ timeRemaining: () => budget });
  };
  return { host, timers, callbacks, delay, idle, disable: () => { enabled = false; } };
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

test('does not start background work when warming is disabled', () => {
  const f = fixture();
  f.disable();
  runIdleRouteWarmups(f.host, [async () => assert.fail('unexpected import')]);
  assert.equal(f.timers.size, 0);
});

test('waits for idle capacity and never starts two imports in parallel', async () => {
  const f = fixture();
  const calls: number[] = [];
  let finish: (() => void) | undefined;
  runIdleRouteWarmups(f.host, [
    () => new Promise<void>((resolve) => { calls.push(1); finish = resolve; }),
    async () => { calls.push(2); },
  ]);
  f.delay();
  f.idle(2);
  await flush();
  assert.deepEqual(calls, []);
  f.delay();
  f.idle(7);
  await flush();
  assert.deepEqual(calls, [1]);
  assert.equal(f.timers.size, 0);
  finish?.();
  await flush();
  f.delay();
  f.idle(7);
  await flush();
  assert.deepEqual(calls, [1, 2]);
  assert.equal(f.timers.size, 0);
});

test('cancels outstanding timers and idle callbacks on navigation', async () => {
  const f = fixture();
  const job = async () => assert.fail('unexpected import');
  runIdleRouteWarmups(f.host, [job])();
  assert.equal(f.timers.size, 0);
  const cancel = runIdleRouteWarmups(f.host, [job]);
  f.delay();
  assert.equal(f.callbacks.size, 1);
  cancel();
  assert.equal(f.callbacks.size, 0);
});

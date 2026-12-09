import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from './engine';
import type { EngineRequest, EngineResponse } from './engineProtocol';

class FixtureWorker {
  static active: FixtureWorker[] = [];
  onmessage?: (event: { data: EngineResponse }) => void;
  onerror?: () => void;
  messages: EngineRequest[] = [];
  terminated = false;
  constructor() { FixtureWorker.active.push(this); }
  postMessage(message: EngineRequest): void { this.messages.push(message); }
  terminate(): void { this.terminated = true; }
  send(message: EngineResponse): void { this.onmessage?.({ data: message }); }
  latest() { return this.messages[this.messages.length - 1]; }
}

test('construction does not load or start a worker, and only active request streams are shown', async () => {
  const saved = globalThis.Worker;
  globalThis.Worker = FixtureWorker as unknown as typeof Worker;
  FixtureWorker.active = [];
  try {
    const runtime = createEngine();
    assert.equal(FixtureWorker.active.length, 0);
    const load = runtime.load('qwen-0.5b');
    const worker = FixtureWorker.active[0];
    worker.send({ id: worker.latest().id, type: 'result' });
    await load;
    assert.ok(runtime.isLoaded());
    let output = '';
    const stream = runtime.stream([{ role: 'user', content: 'What is 2 + 2?' }], value => { output += value; });
    const streamId = worker.latest().id;
    worker.send({ id: streamId - 1, type: 'delta', text: 'stale' });
    worker.send({ id: streamId, type: 'delta', text: '4' });
    worker.send({ id: streamId, type: 'result' });
    await stream;
    assert.equal(output, '4');
    await runtime.unload();
    assert.equal(runtime.isLoaded(), false);
    assert.ok(worker.terminated);
  } finally { globalThis.Worker = saved; }
});

test('cancelling a load tears down that worker without interrupting an immediate retry', async () => {
  const saved = globalThis.Worker;
  globalThis.Worker = FixtureWorker as unknown as typeof Worker;
  FixtureWorker.active = [];
  try {
    const runtime = createEngine();
    const initial = runtime.load('qwen-0.5b');
    const first = FixtureWorker.active[0];
    runtime.cancel();
    const retry = runtime.load('qwen-0.5b');
    const second = FixtureWorker.active[1];
    await assert.rejects(initial, { name: 'AbortError' });
    assert.ok(first.terminated);
    assert.equal(second.terminated, false);
    second.send({ id: second.latest().id, type: 'result' });
    await retry;
    assert.ok(runtime.isLoaded());
    await runtime.unload();
  } finally { globalThis.Worker = saved; }
});

test('cancelling generation ignores later chunks until the worker acknowledges the stop', async () => {
  const saved = globalThis.Worker;
  globalThis.Worker = FixtureWorker as unknown as typeof Worker;
  FixtureWorker.active = [];
  try {
    const runtime = createEngine();
    const load = runtime.load('qwen-0.5b');
    const worker = FixtureWorker.active[0];
    worker.send({ id: worker.latest().id, type: 'result' });
    await load;
    const stream = runtime.stream([{ role: 'user', content: 'Question' }], () => assert.fail('Unexpected chunk'));
    const id = worker.latest().id;
    runtime.cancel();
    assert.deepEqual(worker.latest(), { id, type: 'cancel' });
    worker.send({ id, type: 'delta', text: 'late text' });
    worker.send({ id, type: 'failure', message: 'Stopped.', aborted: true });
    await assert.rejects(stream, { name: 'AbortError' });
    assert.ok(runtime.isLoaded());
    await runtime.unload();
  } finally { globalThis.Worker = saved; }
});

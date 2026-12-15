import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADMIN_OVERVIEW_HEAD_START_MS, runAdminOverviewBatches } from '../utils/adminOverviewStartup';

function pending() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

test('starts only the priority queue requests before optional panels', async () => {
  const first = pending();
  let secondary = false;
  const run = runAdminOverviewBatches(
    () => [first.promise, Promise.reject(new Error('queue failure'))],
    () => { secondary = true; return []; },
    new AbortController().signal,
  );
  assert.equal(secondary, false);
  first.resolve();
  await run;
  assert.equal(secondary, true);
});

test('a slow queue cannot indefinitely block the other panels', async () => {
  const first = pending();
  const started = pending();
  const run = runAdminOverviewBatches(
    () => [first.promise],
    () => { started.resolve(); return []; },
    new AbortController().signal,
  );
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      started.promise,
      new Promise<never>((_, reject) => {
        watchdog = setTimeout(() => reject(new Error('secondary never started')), ADMIN_OVERVIEW_HEAD_START_MS + 1000);
      }),
    ]);
  } finally {
    clearTimeout(watchdog);
    first.resolve();
  }
  await run;
});

test('navigating away or replacing a load cancels the delayed batch', async () => {
  const first = pending();
  const controller = new AbortController();
  let secondary = false;
  const run = runAdminOverviewBatches(
    () => [first.promise],
    () => { secondary = true; return []; },
    controller.signal,
  );
  controller.abort();
  await run;
  assert.equal(secondary, false);
  first.resolve();
});

test('explicit refresh starts all cards immediately', async () => {
  const first = pending();
  let secondary = false;
  const run = runAdminOverviewBatches(
    () => [first.promise],
    () => { secondary = true; return []; },
    new AbortController().signal,
    true,
  );
  assert.equal(secondary, true);
  first.resolve();
  await run;
});

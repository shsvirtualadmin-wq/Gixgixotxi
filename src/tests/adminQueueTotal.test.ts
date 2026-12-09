import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeAdminQueueTotal } from '../utils/adminQueueTotal';

const ready = (count: number) => ({ count, loading: false, error: null });
const loading = { loading: true, error: null };
const failed = { loading: false, error: new Error('Count unavailable') };

test('an incomplete admin queue summary does not report a misleading total', () => {
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), loading, failed], false), {
    status: 'loading', value: null,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), ready(0), failed], false), {
    status: 'partial', value: null,
  });
  assert.deepEqual(summarizeAdminQueueTotal([failed, failed, failed], false), {
    status: 'unavailable', value: null,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), ready(0), ready(NaN)], false), {
    status: 'partial', value: null,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(0), ready(0), ready(0)], false), {
    status: 'complete', value: 0,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), ready(0), ready(3)], false), {
    status: 'complete', value: 5,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), ready(0), ready(3)], true), {
    status: 'loading', value: null,
  });
  assert.deepEqual(summarizeAdminQueueTotal([ready(2), ready(0), { ...ready(3), loading: true }], false), {
    status: 'loading', value: null,
  });
});

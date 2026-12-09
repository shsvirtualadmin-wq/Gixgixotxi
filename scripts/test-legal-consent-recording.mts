import assert from 'node:assert/strict';
import test from 'node:test';
import { handleAuthApiRequest } from '../functions/api/auth/[[path]].ts';
import type {
  RewardsD1Database,
  RewardsD1PreparedStatement,
} from '../functions/_utils/firestoreRestAdmin';

test('recording consent generates a unique ID and persists the matching record', async () => {
  const writes: unknown[][] = [];
  const db: RewardsD1Database = {
    prepare(sql) {
      let parameters: unknown[] = [];
      const statement: RewardsD1PreparedStatement = {
        bind(...args: unknown[]) {
          parameters = args;
          return statement;
        },
        async first() { return null; },
        async all() { return { results: [] }; },
        async run() {
          assert.match(sql, /INSERT INTO legal_consent_records/);
          writes.push(parameters);
          return { success: true };
        },
      };
      return statement;
    },
    async batch() { return []; },
  };
  const nowMsOverride = 1_800_000_000_000;
  const options = {
    dbOverride: db,
    env: { OTP_HMAC_SECRET: 'fixture-only' },
    nowMsOverride,
    tokenVerifierOverride: async (header: string | null | undefined) =>
      header === 'Bearer fixture-session' ? { uid: 'fixture-student' } : null,
  };
  const record = () => handleAuthApiRequest({
    ...options,
    request: new Request('https://boardly.test/api/auth/legal-consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fixture-session' },
      body: JSON.stringify({ userId: 'fixture-student', documentVersion: 'fixture-v1' }),
    }),
  });
  const [first, second] = await Promise.all([record(), record()]);
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal(second.status, 200, await second.clone().text());
  const responseIds = [(await first.json()).id, (await second.json()).id];
  assert.notEqual(responseIds[0], responseIds[1]);
  assert.equal(writes.length, 2);
  for (const id of responseIds) assert.match(id, /^lcr_1800000000000_[0-9a-f]{16}$/);
  assert.deepEqual(writes.map(([id]) => id).sort(), responseIds.sort());
});

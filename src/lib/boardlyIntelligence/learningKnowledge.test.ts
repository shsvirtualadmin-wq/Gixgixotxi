import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyKnowledgeMutation, normalizeKnowledgeSource, parseKnowledgeMutation, parseStoredKnowledge,
  publicKnowledgeView, selectApprovedKnowledgeEvidence, type KnowledgeAction, type KnowledgeWorkspace,
} from './learningKnowledge';

const first = { uid: 'test-author', canManage: false };
const other = { uid: 'test-other', canManage: false };
const moderator = { uid: 'test-super', canManage: true };
const id = '41e005f0-fad4-4c3d-a805-c1eba52ad591';
const empty: KnowledgeWorkspace = { revision: 0, entries: [] };
const draft = { kind: 'submit' as const, sourceConfirmed: true as const, title: 'Acceleration',
  text: 'Acceleration is change in velocity over time.', source: 'https://physics.example.org/acceleration' };
const run = (workspace: KnowledgeWorkspace, action: KnowledgeAction, actor = first, revision = workspace.revision, nextId = id) =>
  applyKnowledgeMutation(workspace, { revision, action }, actor, () => nextId);
const next = (result: ReturnType<typeof run>) => {
  if (!result.ok) throw Error(result.reason);
  return result.workspace;
};

test('source references are safe external URLs or Boardly paths, with no network behavior', () => {
  assert.equal(normalizeKnowledgeSource('/dashboard/formulas#newton'), '/dashboard/formulas#newton');
  assert.equal(normalizeKnowledgeSource('https://Physics.Example.org/guide'), 'https://physics.example.org/guide');
  for (const source of [
    'https://user:pass@site.org', 'http://127.1', 'http://intranet.local', '//third-party.org',
    'https://site.org?access_token=secret', 'data:text/plain,no', '/%2fother.org',
  ]) assert.equal(normalizeKnowledgeSource(source), null);
});

test('admission requires explicit manual sharing and reference limits', () => {
  assert.deepEqual(parseKnowledgeMutation({ revision: 0, action: draft }), { revision: 0, action: draft });
  assert.equal(parseKnowledgeMutation({ revision: 0, action: { ...draft, sourceConfirmed: false } }), null);
  assert.equal(parseKnowledgeMutation({ revision: 0, action: { ...draft, text: 'x'.repeat(901) } }), null);
  assert.equal(parseKnowledgeMutation({ revision: 0, action: { ...draft, collectStudentData: true } }), null);
});

test('only superadmins approve/revoke, drafts are author-private, and approval is revisioned', () => {
  const submitted = next(run(empty, draft));
  assert.equal(submitted.revision, 1);
  assert.equal(publicKnowledgeView(submitted, first, true).length, 0);
  assert.equal(publicKnowledgeView(submitted, other, false).length, 0);
  assert.equal(publicKnowledgeView(submitted, first, false)[0]?.state, 'draft');
  assert.deepEqual(run(submitted, { kind: 'approve', id }, first), { ok: false, reason: 'permission' });
  assert.deepEqual(run(submitted, { kind: 'approve', id }, moderator, 0), { ok: false, reason: 'stale' });
  const approved = next(run(submitted, { kind: 'approve', id }, moderator));
  assert.equal(publicKnowledgeView(approved, other, true)[0]?.version, 2);
  assert.equal(publicKnowledgeView(approved, other, false)[0]?.canRevise, false);
  assert.equal(Object.hasOwn(publicKnowledgeView(approved, other, true)[0]!, 'author'), false);
  const revoked = next(run(approved, { kind: 'revoke', id }, moderator));
  assert.equal(publicKnowledgeView(revoked, first, true).length, 0);
  const restored = next(run(revoked, { kind: 'rollback', id, version: 2 }, moderator));
  assert.equal(publicKnowledgeView(restored, first, true)[0]?.version, 4);
  assert.equal(publicKnowledgeView(restored, first, true)[0]?.text, draft.text);
  assert.deepEqual(parseStoredKnowledge(JSON.parse(JSON.stringify(restored.entries)), 4), restored);
});

test('deduplicates case and whitespace, and retains at most six prior-state snapshots including current', () => {
  let workspace = next(run(empty, draft));
  assert.deepEqual(run(workspace, { ...draft, text: ' ACCELERATION is change in   velocity over time. ' }, other, 1,
    '2be005f0-fad4-4c3d-a805-c1eba52ad599'), { ok: false, reason: 'duplicate' });
  for (let i = 0; i < 8; i += 1) {
    workspace = next(run(workspace, { ...draft, kind: 'revise', id, text: 'Acceleration note ' + i }, first));
  }
  assert.equal(workspace.entries[0]?.versions.length, 6);
  assert.equal(workspace.entries[0]?.versions[0]?.version, 4);
  assert.equal(parseStoredKnowledge([{ ...workspace.entries[0], versions: [] }], workspace.revision), null);
});

test('admin corpus retrieval stays local, selects approved only, and ignores unrelated sources', () => {
  const vector = { id, title: 'Vector acceleration', text: draft.text, source: draft.source, state: 'approved' as const, version: 2 };
  assert.deepEqual(selectApprovedKnowledgeEvidence([vector], 'Can you teach me about proteins?'), []);
  assert.deepEqual(selectApprovedKnowledgeEvidence([{ ...vector, state: 'draft' }], 'vector'), []);
  assert.deepEqual(selectApprovedKnowledgeEvidence([vector], 'vector'), [{ title: vector.title, text: vector.text, source: vector.source, version: 2 }]);
});

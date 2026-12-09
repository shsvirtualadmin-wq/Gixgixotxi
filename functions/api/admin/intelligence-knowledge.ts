import type { RewardsD1Database } from '../../_utils/firestoreRestAdmin';
import {
  applyKnowledgeMutation,
  parseKnowledgeMutation,
  parseStoredKnowledge,
  publicKnowledgeView,
  type KnowledgeWorkspace,
} from '../../../src/lib/boardlyIntelligence/learningKnowledge';
import { authorizeIntelligenceAccess, intelligenceResponse, type IntelligenceEnv } from './intelligence';

type Row = { entries_json: string; revision: number };
const MAX_REQUEST = 8192;
const rejected = (error: string, status: number) => intelligenceResponse({ ok: false, error }, status);

async function requestBody(request: Request): Promise<{ kind: 'ok'; value: unknown } | { kind: 'invalid' | 'too-large' }> {
  const body = request.body?.getReader();
  if (!body) return { kind: 'invalid' };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await body.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_REQUEST) {
        void body.cancel().catch(() => {});
        return { kind: 'too-large' };
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return { kind: 'ok', value: JSON.parse(text + decoder.decode()) };
  } catch {
    void body.cancel().catch(() => {});
    return { kind: 'invalid' };
  } finally {
    body.releaseLock();
  }
}

async function readWorkspace(db: RewardsD1Database, scope: string): Promise<KnowledgeWorkspace> {
  const table = await db.prepare(
    'CREATE TABLE IF NOT EXISTS intelligence_workspace_knowledge (scope TEXT PRIMARY KEY, entries_json TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0))'
  ).run();
  if (!table.success) throw new Error('Private reference storage unavailable');
  const row = await db.prepare('SELECT entries_json, revision FROM intelligence_workspace_knowledge WHERE scope = ?1')
    .bind(scope).first<Row>();
  if (!row) return { revision: 0, entries: [] };
  const validated = parseStoredKnowledge(JSON.parse(row.entries_json), row.revision);
  if (!validated) throw new Error('Invalid stored knowledge');
  return validated;
}

async function compareAndSave(db: RewardsD1Database, scope: string, current: number, next: KnowledgeWorkspace) {
  const body = JSON.stringify(next.entries);
  const result = current === 0
    ? await db.prepare('INSERT OR IGNORE INTO intelligence_workspace_knowledge (scope, entries_json, revision) VALUES (?1, ?2, ?3)')
        .bind(scope, body, next.revision).run()
    : await db.prepare('UPDATE intelligence_workspace_knowledge SET entries_json = ?2, revision = ?3 WHERE scope = ?1 AND revision = ?4')
        .bind(scope, body, next.revision, current).run();
  if (!result.success || typeof result.meta?.changes !== 'number') throw new Error('Could not confirm save');
  return result.meta.changes === 1;
}

export async function handleKnowledgeRequest(
  context: { request: Request; env?: IntelligenceEnv },
  testVerifier?: Parameters<typeof authorizeIntelligenceAccess>[1],
): Promise<Response> {
  const { request } = context;
  const access = await authorizeIntelligenceAccess({ ...context, methods: ['GET', 'POST'] }, testVerifier);
  if (!access.ok) return access.response;
  const { db, scope, canManage, uid } = access;
  const actor = { canManage, uid };
  const approvedOnly = new URL(request.url).searchParams.get('view') === 'approved';
  if (request.method === 'POST' && request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return rejected('Use an application/json request.', 415);
  }
  try {
    if (request.method === 'GET') {
      const workspace = await readWorkspace(db, scope);
      return intelligenceResponse({
        ok: true, revision: workspace.revision, canManage,
        entries: publicKnowledgeView(workspace, actor, approvedOnly),
      });
    }
    const raw = await requestBody(request);
    if (raw.kind === 'too-large') return rejected('Reference request is too large.', 413);
    const mutation = raw.kind === 'ok' ? parseKnowledgeMutation(raw.value) : null;
    if (!mutation) return rejected('Use short plain text, a valid public or Boardly source link, and confirm its review.', 400);
    if (!canManage && ['approve','revoke','rollback'].includes(mutation.action.kind)) {
      return rejected('Only a superadmin can approve, revoke, or roll back references.', 403);
    }
    const workspace = await readWorkspace(db, scope);
    const result = applyKnowledgeMutation(workspace, mutation, actor, () => crypto.randomUUID());
    if (!result.ok) {
      const errors = {
        stale: ['References changed. Reload before saving again.', 409],
        limit: ['The private reference library has reached its development limit.', 409],
        duplicate: ['A matching reference or revision already exists.', 409],
        missing: ['Reference not found.', 404],
        permission: ['You do not have permission to change this reference.', 403],
        invalid: ['This reference cannot change to that state.', 400],
      } as const;
      const [message, status] = errors[result.reason];
      return rejected(message, status);
    }
    if (!await compareAndSave(db, scope, workspace.revision, result.workspace)) {
      return rejected('References changed. Reload before saving again.', 409);
    }
    return intelligenceResponse({
      ok: true, revision: result.workspace.revision, canManage,
      entries: publicKnowledgeView(result.workspace, actor, false),
    });
  } catch {
    return rejected('The private reference library is unavailable.', 503);
  }
}

export function onRequest(context: { request: Request; env?: IntelligenceEnv }): Promise<Response> {
  return handleKnowledgeRequest(context);
}

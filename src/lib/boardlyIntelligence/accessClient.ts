import { normalizeKnowledgeSource } from './learningKnowledge';
import type { ApprovedReference } from './knowledge';
import { getStoredTrustedDeviceToken } from '@/lib/api';
import { assistants, isAssistantId, type AssistantId } from './assistants';

export type IntelligenceSettings = {
  enabled: boolean;
  assistants: Record<AssistantId, boolean>;
  revision: number;
};
export type IntelligenceAccess = {
  config: IntelligenceSettings;
  enabledAssistants: AssistantId[];
  canManage: boolean;
  assetAccess: boolean;
};
type Patch = { revision: number; enabled?: boolean; assistants?: Partial<Record<AssistantId, boolean>> };
type TokenUser = { getIdToken: () => Promise<string> };
const assistantIds = Object.keys(assistants).filter(isAssistantId);

export class IntelligenceAccessError extends Error {
  constructor(public readonly status: number) {
    super(status === 409
      ? 'Settings changed elsewhere. Reload the saved configuration before making another change.'
      : status === 401 || status === 403
        ? 'Your verified administrator session could not be confirmed.'
        : 'Boardly could not confirm the private test configuration. Try again.');
  }
}

export function parseIntelligenceAccess(value: unknown): IntelligenceAccess {
  if (!value || typeof value !== 'object') throw new IntelligenceAccessError(502);
  const data = value as Partial<IntelligenceAccess> & {
    ok?: unknown;
    policy?: { access?: unknown; publicAccess?: unknown; studentTraining?: unknown };
  };
  if (data.ok !== true || data.policy?.access !== 'admin-only' ||
      data.policy.publicAccess !== false || data.policy.studentTraining !== false ||
      typeof data.canManage !== 'boolean' || typeof data.config?.enabled !== 'boolean' ||
      !Number.isSafeInteger(data.config.revision) || data.config.revision < 0 ||
      !data.config.assistants || !assistantIds.every(id => typeof data.config?.assistants[id] === 'boolean') ||
      !Array.isArray(data.enabledAssistants) || !data.enabledAssistants.every(isAssistantId)) {
    throw new IntelligenceAccessError(502);
  }
  return {
    config: data.config,
    canManage: data.canManage,
    assetAccess: data.assetAccess === true,
    enabledAssistants: data.config.enabled
      ? assistantIds.filter(id => data.config?.assistants[id] && data.enabledAssistants?.includes(id))
      : [],
  };
}

export async function requestIntelligenceAccess(
  user: TokenUser,
  signal?: AbortSignal,
  patch?: Patch,
): Promise<IntelligenceAccess> {
  const token = await user.getIdToken();
  if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
  const trustedDevice = getStoredTrustedDeviceToken();
  const response = await fetch('/api/admin/intelligence', {
    method: patch ? 'PATCH' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`,
      ...(trustedDevice ? { 'X-Trusted-Device': trustedDevice } : {}),
      ...(patch ? { 'Content-Type': 'application/json' } : {}) },
    ...(patch ? { body: JSON.stringify(patch) } : {}),
    signal,
  });
  if (!response.ok) throw new IntelligenceAccessError(response.status);
  return parseIntelligenceAccess(await response.json());
}

export async function loadApprovedIntelligenceReferences(
  user: TokenUser, signal: AbortSignal,
): Promise<ApprovedReference[]> {
  const token = await user.getIdToken();
  if (signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
  const trustedDevice = getStoredTrustedDeviceToken();
  const response = await fetch('/api/admin/intelligence-knowledge?view=approved', {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`,
      ...(trustedDevice ? { 'X-Trusted-Device': trustedDevice } : {}) },
  });
  if (!response.ok) throw new IntelligenceAccessError(response.status);
  const data = await response.json() as { ok?: boolean; entries?: unknown[] };
  if (data?.ok !== true || !Array.isArray(data.entries) || data.entries.length > 30) throw new IntelligenceAccessError(502);
  return data.entries.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    const value = entry as Partial<ApprovedReference> & { state?: string };
    const source = normalizeKnowledgeSource(value.source);
    return value.state === 'approved' && typeof value.id === 'string' && value.id.length <= 64 &&
      typeof value.title === 'string' && value.title.length <= 100 && typeof value.text === 'string' &&
      value.text.length <= 900 && source && typeof value.version === 'number' && Number.isSafeInteger(value.version)
      ? [{ id: value.id, title: value.title, text: value.text, source, version: value.version, state: 'approved' as const }] : [];
  });
}

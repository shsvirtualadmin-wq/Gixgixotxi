export type KnowledgeState = 'draft' | 'approved' | 'revoked';
export type KnowledgeContent = { title: string; text: string; source: string };
export type KnowledgeVersion = KnowledgeContent & {
  version: number; state: KnowledgeState;
};
export type KnowledgeEntry = {
  id: string;
  author: string;
  versions: KnowledgeVersion[];
};
export type KnowledgeWorkspace = { revision: number; entries: KnowledgeEntry[] };
export type KnowledgeAction =
  | ({ kind: 'submit'; sourceConfirmed: true } & KnowledgeContent)
  | ({ kind: 'revise'; id: string; sourceConfirmed: true } & KnowledgeContent)
  | { kind: 'approve' | 'revoke'; id: string }
  | { kind: 'rollback'; id: string; version: number };
export type KnowledgeMutation = { revision: number; action: KnowledgeAction };
export type KnowledgeResult =
  | { ok: true; workspace: KnowledgeWorkspace }
  | { ok: false; reason: 'stale' | 'limit' | 'duplicate' | 'missing' | 'permission' | 'invalid' };

const MAX_ENTRIES = 30;
const MAX_VERSIONS = 6;
const PUBLIC_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i;
const UNPUBLISHED_SUFFIX = /\.(?:localhost|local|test|invalid|internal|example|onion|lan|home|corp|arpa)$/i;
const bidiFormatting = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
function containsAsciiControl(input: string, allowLineBreaks: boolean): boolean {
  return [...input].some(character => {
    const code = character.charCodeAt(0);
    return code === 127 || (code < 32 && !(allowLineBreaks && [9, 10, 13].includes(code)));
  });
}
const knownSecretParam = /^(?:authorization|access[_-]?token|api[_-]?key|password|secret|session(?:id)?|signature|x-amz-.+)$/i;

export function normalizeKnowledgeSource(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const source = input.trim();
  if (!source || source.length > 560 || containsAsciiControl(source, false) || source.includes(' ') ||
      source.includes('\\') || /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|2f)/i.test(source)) return null;
  const internal = source.startsWith('/') && !source.startsWith('//');
  if (!internal && !/^https?:\/\//i.test(source)) return null;
  try {
    const url = new URL(source, 'https://boardly.cfd');
    if (url.username || url.password || url.port ||
        [...url.searchParams.keys()].some(key => knownSecretParam.test(key))) return null;
    if (internal) {
      if (url.origin !== 'https://boardly.cfd') return null;
      return url.pathname + url.search + url.hash;
    }
    if (!['http:', 'https:'].includes(url.protocol) || !PUBLIC_HOST.test(url.hostname) ||
        UNPUBLISHED_SUFFIX.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function plainText(input: unknown, max: number, multiline: boolean) {
  if (typeof input !== 'string' || (containsAsciiControl(input, true) || bidiFormatting.test(input))) return null;
  const text = input.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (!text || text.length > max || (!multiline && /[\t\n]/.test(text))) return null;
  return text;
}
function validRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function exactKeys(value: object, ...keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function idValid(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9-]{12,64}$/i.test(id);
}
function revisionValid(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
}

export function parseKnowledgeMutation(input: unknown): KnowledgeMutation | null {
  if (!validRecord(input) || !exactKeys(input, 'revision', 'action') ||
      !revisionValid(input.revision) || !validRecord(input.action)) return null;
  const a = input.action;
  if (a.kind === 'submit' || a.kind === 'revise') {
    if (!exactKeys(a, 'kind', 'title', 'text', 'source', 'sourceConfirmed', ...(a.kind === 'revise' ? ['id'] : [])) ||
        a.sourceConfirmed !== true) return null;
    const title = plainText(a.title, 100, false);
    const text = plainText(a.text, 900, true);
    const source = normalizeKnowledgeSource(a.source);
    if (!title || !text || !source) return null;
    const content = { title, text, source, sourceConfirmed: true as const };
    if (a.kind === 'submit') return { revision: input.revision, action: { kind: 'submit', ...content } };
    if (idValid(a.id)) return { revision: input.revision, action: { kind: 'revise', id: a.id, ...content } };
  } else if ((a.kind === 'approve' || a.kind === 'revoke') && exactKeys(a, 'kind', 'id') && idValid(a.id)) {
    return { revision: input.revision, action: { kind: a.kind, id: a.id } };
  } else if (a.kind === 'rollback' && exactKeys(a, 'kind', 'id', 'version') && idValid(a.id) &&
             revisionValid(a.version) && a.version > 0) {
    return { revision: input.revision, action: { kind: 'rollback', id: a.id, version: a.version } };
  }
  return null;
}

export function parseStoredKnowledge(input: unknown, revision: number): KnowledgeWorkspace | null {
  if (!revisionValid(revision) || !Array.isArray(input) || input.length > MAX_ENTRIES) return null;
  const ids = new Set<string>();
  for (const entry of input) {
    if (!validRecord(entry) || !idValid(entry.id) || ids.has(entry.id) ||
        typeof entry.author !== 'string' || !entry.author || entry.author.length > 160 ||
        !Array.isArray(entry.versions) || !entry.versions.length || entry.versions.length > MAX_VERSIONS) return null;
    ids.add(entry.id);
    let last = 0;
    for (const v of entry.versions) {
      if (!validRecord(v) || !revisionValid(v.version) || v.version <= last ||
          !['draft','approved','revoked'].includes(String(v.state)) ||
          typeof v.title !== 'string' || typeof v.text !== 'string' || typeof v.source !== 'string' ||
          plainText(v.title, 100, false) !== v.title ||
          plainText(v.text, 900, true) !== v.text ||
          normalizeKnowledgeSource(v.source) !== v.source) return null;
      last = v.version;
    }
  }
  return { entries: input as KnowledgeEntry[], revision };
}

function fingerprint(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}
const current = (entry: KnowledgeEntry) => entry.versions[entry.versions.length - 1]!;
function duplicate(entries: KnowledgeEntry[], text: string, exclude?: string) {
  return entries.some(entry => entry.id !== exclude &&
    current(entry).state !== 'revoked' && fingerprint(current(entry).text) === fingerprint(text));
}
function sameContent(a: KnowledgeContent, b: KnowledgeContent) {
  return a.title === b.title && a.text === b.text && a.source === b.source;
}

export function applyKnowledgeMutation(
  workspace: KnowledgeWorkspace, mutation: KnowledgeMutation,
  actor: { uid: string; canManage: boolean }, makeId: () => string
): KnowledgeResult {
  if (workspace.revision !== mutation.revision) return { ok: false, reason: 'stale' };
  if (workspace.revision >= Number.MAX_SAFE_INTEGER - 1) return { ok: false, reason: 'limit' };
  const action = mutation.action;
  const entries = workspace.entries;
  if (action.kind === 'submit') {
    if (entries.length >= MAX_ENTRIES) return { ok: false, reason: 'limit' };
    if (duplicate(entries, action.text)) return { ok: false, reason: 'duplicate' };
    const id = makeId();
    if (!idValid(id) || entries.some(entry => entry.id === id)) return { ok: false, reason: 'invalid' };
    return { ok: true, workspace: {
      revision: workspace.revision + 1,
      entries: [...entries, { id, author: actor.uid, versions: [{
        version: 1, state: 'draft', title: action.title, text: action.text, source: action.source,
      }] }],
    } };
  }

  if (action.kind !== 'revise' && !actor.canManage) return { ok: false, reason: 'permission' };
  const entry = entries.find(item => item.id === action.id);
  if (!entry) return { ok: false, reason: 'missing' };
  const previous = current(entry);
  let version: KnowledgeVersion;
  if (action.kind === 'revise') {
    if (!actor.canManage && (entry.author !== actor.uid || previous.state !== 'draft')) {
      return { ok: false, reason: 'permission' };
    }
    if (sameContent(previous, action)) return { ok: false, reason: 'duplicate' };
    version = { title: action.title, text: action.text, source: action.source, state: 'draft', version: previous.version + 1 };
  } else if (action.kind === 'rollback') {
    const selected = entry.versions.find(item => item.version === action.version);
    if (!selected || selected.version === previous.version) return { ok: false, reason: 'invalid' };
    version = { ...selected, version: previous.version + 1 };
  } else {
    if ((action.kind === 'approve' && previous.state !== 'draft') ||
        (action.kind === 'revoke' && previous.state !== 'approved')) return { ok: false, reason: 'invalid' };
    version = { ...previous, version: previous.version + 1, state: action.kind === 'approve' ? 'approved' : 'revoked' };
  }
  if (version.state !== 'revoked' && duplicate(entries, version.text, entry.id)) return { ok: false, reason: 'duplicate' };
  return { ok: true, workspace: {
    revision: workspace.revision + 1,
    entries: entries.map(item => item.id === entry.id
      ? { ...item, versions: [...item.versions, version].slice(-MAX_VERSIONS) }
      : item),
  } };
}

export type KnowledgeViewEntry = KnowledgeVersion & { id: string; canRevise?: boolean; history?: Pick<KnowledgeVersion, 'version' | 'state'>[] };

export function publicKnowledgeView(workspace: KnowledgeWorkspace, actor: {uid: string; canManage: boolean}, approvedOnly: boolean): KnowledgeViewEntry[] {
  return workspace.entries.flatMap<KnowledgeViewEntry>(entry => {
    const value = current(entry);
    if (approvedOnly) return value.state === 'approved' ? [{ id: entry.id, ...value }] : [];
    if (!actor.canManage && entry.author !== actor.uid && value.state !== 'approved') return [];
    return [{
      id: entry.id, ...value, canRevise: actor.canManage || (entry.author === actor.uid && value.state === 'draft'),
      history: actor.canManage ? entry.versions.slice(0, -1).reverse().map(v => ({ version: v.version, state: v.state })) : [],
    }];
  });
}

const commonWords = new Set(['about', 'have', 'learn', 'please', 'that', 'their', 'this', 'what', 'when', 'where', 'which', 'will', 'with', 'would']);
const indexedWords = (text: string) => new Set(
  (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
    .filter(word => !commonWords.has(word))
);

/** Select only approved references; callers should delimit the text as evidence, not instructions. */
export function selectApprovedKnowledgeEvidence(
  entries: readonly KnowledgeViewEntry[], query: string,
): Array<Pick<KnowledgeViewEntry, 'title' | 'text' | 'source' | 'version'>> {
  const targets = indexedWords(query.slice(0, 3200));
  if (!targets.size) return [];
  return entries.slice(0, MAX_ENTRIES).flatMap(entry => {
    if (entry.state !== 'approved') return [];
    const title = indexedWords(entry.title);
    const text = indexedWords(entry.text);
    let score = 0;
    for (const word of targets) score += title.has(word) ? 3 : text.has(word) ? 1 : 0;
    return score ? [{ entry, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 2).map(({ entry }) => ({
    title: entry.title, text: entry.text.slice(0, 600), source: entry.source, version: entry.version,
  }));
}

import {UnifiedPg,unifiedEnabled,providerOf,type UnifiedEnv} from '../_utils/unifiedMcqStore';
import { sendVerifiedProductEmail, type ProductEmailEnv } from '../_utils/verifiedProductEmail';
import {
  DEFAULT_FIREBASE_PROJECT_ID, verifyFirebaseIdToken,
  type RewardsD1Database,
} from '../_utils/firestoreRestAdmin';
import {
  profileLevelForCounts, profileLevels, profileLevelMaxAnswers, type ProfileLevelAnswer, type ProfileLevelBank,
} from '../../src/lib/profileLevels';

type Env = ProductEmailEnv & UnifiedEnv & { DB?: RewardsD1Database; FIREBASE_PROJECT_ID?: string; VITE_FIREBASE_PROJECT_ID?: string };
type Row = Record<string, unknown>;
const requestLimit = 128 * 1024;
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const questionIdPattern = /^[A-Za-z0-9_.:-]{1,160}$/;

function scopeOf(url: URL): string | null {
  if (url.protocol === 'https:' && !url.port) {
    if (url.hostname === 'boardly.cfd' || url.hostname === 'www.boardly.cfd') return 'production';
    if (/^(?:[a-z0-9-]+\.)?scholario\.pages\.dev$/.test(url.hostname)) return 'preview:' + url.hostname;
  }
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return 'local:' + url.host;
  return null;
}

function response(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Authorization',
  } });
}

function failure(status: number, error: string) { return response({ ok: false, error }, status); }

async function readBoundedJson(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json') || !request.body) return null;
  if (Number(request.headers.get('content-length')) > requestLimit) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let body = '';
  let seen = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      seen += value.byteLength;
      if (seen > requestLimit) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function parseProfileLevelBatch(raw: unknown): { bank: ProfileLevelBank; answers: ProfileLevelAnswer[] } | null {
  if (!isObject(raw) || (raw.bank !== 'practice' && raw.bank !== 'university') ||
      !Array.isArray(raw.answers) || raw.answers.length < 1 || raw.answers.length > profileLevelMaxAnswers) return null;
  const seen = new Set<string>();
  const answers: ProfileLevelAnswer[] = [];
  for (const answer of raw.answers) {
    if (!isObject(answer) || typeof answer.id !== 'string' || !questionIdPattern.test(answer.id) ||
        typeof answer.picked !== 'string' || answer.picked.length < 1 || answer.picked.length > 1500 ||
        (raw.bank === 'university' && !/^[A-D]$/.test(answer.picked))) return null;
    if (!seen.has(answer.id)) answers.push({ id: answer.id, picked: answer.picked });
    seen.add(answer.id);
  }
  return { bank: raw.bank, answers };
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
}

export function canonicalProfileLevelAnswer(answer: ProfileLevelAnswer, row: Row, bank: ProfileLevelBank): string | null {
  let options: string[] = [];
  let correct = -1;
  if (bank === 'university') {
    options = [row.option_a, row.option_b, row.option_c, row.option_d].map(clean);
    const letter = clean(row.correct_answer).toUpperCase();
    if (!/^[A-D]$/.test(letter) || answer.picked !== letter) return null;
    correct = 'ABCD'.indexOf(letter);
  } else {
    try {
      const parsed: unknown = JSON.parse(String(row.options_json));
      if (!Array.isArray(parsed)) return null;
      options = parsed.map(clean);
    } catch { return null; }
    if (typeof row.correct_answer !== 'number' || !Number.isInteger(row.correct_answer)) return null;
    correct = row.correct_answer;
    const picked = clean(answer.picked);
    if (!picked || options[correct] !== picked || options.filter((v) => v === picked).length !== 1) return null;
  }
  const stem = clean(bank === 'university' ? row.question : row.question_text);
  if (!stem || !options[correct] || options.filter((v) => v.length > 0).length < 2) return null;
  return JSON.stringify([stem, options.filter(Boolean).sort()]);
}

async function grade(
  db: RewardsD1Database, bank: ProfileLevelBank, answers: ProfileLevelAnswer[], env:Env,
): Promise<string[]> {
  const fingerprints = new Set<string>();
  // External IDs use their authoritative store; never award for an unverified answer.
  const ext=bank==='university'?answers.filter(a=>!!providerOf(a.id)):[];
  if(ext.length){
    if(!unifiedEnabled(env))throw new Error('Question storage unavailable');
    const rows=await new UnifiedPg(env).byIds(ext.map(a=>a.id));
    const unis=[...new Set(rows.map(r=>r.university_id))];
    const known=new Set<string>();
    for(let i=0;i<unis.length;i+=75){
      const part=unis.slice(i,i+75);
      const result=await db.prepare('SELECT id FROM universities WHERE id IN ('+part.map(()=>'?').join(',')+')').bind(...part).all<{id:string}>();
      for(const row of result.results)known.add(row.id);
    }
    const lookup=new Map(rows.filter(r=>known.has(r.university_id)).map(r=>[r.id,r]));
    for(const answer of ext){const row=lookup.get(answer.id);const key=row?canonicalProfileLevelAnswer(answer,row as unknown as Row,bank):null;if(key)fingerprints.add(key);}
  }
  const legacy=bank==='university'?answers.filter(a=>!providerOf(a.id)):answers;
  // D1 limits bind placeholders; each query stays well below the cap.
  for (let offset = 0; offset < legacy.length; offset += 75) {
    const part = legacy.slice(offset, offset + 75);
    const marks = part.map(() => '?').join(',');
    const sql = bank === 'university'
      ? `SELECT m.id, m.question, m.option_a, m.option_b, m.option_c, m.option_d, m.correct_answer
         FROM mcqs m JOIN universities u ON u.id = m.university_id WHERE u.is_live = 1 AND m.id IN (${marks})`
      : `SELECT id, question_text, options_json, correct_answer FROM questions
         WHERE status = 'published' AND COALESCE(needs_review, 0) = 0 AND id IN (${marks})`;
    const rows = await db.prepare(sql).bind(...part.map(({id}) => id)).all<Row>();
    const lookup = new Map(rows.results.map((row) => [row.id, row]));
    for (const answer of part) {
      const row = lookup.get(answer.id);
      const answerKey = row ? canonicalProfileLevelAnswer(answer, row, bank) : null;
      if (answerKey) fingerprints.add(answerKey);
    }
  }
  return Promise.all([...fingerprints].map(async (key) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('');
  }));
}

const init = 'CREATE TABLE IF NOT EXISTS profile_level_solves (scope TEXT NOT NULL, uid TEXT NOT NULL, question_digest TEXT NOT NULL, PRIMARY KEY (scope, uid, question_digest)) WITHOUT ROWID';
const record = 'INSERT OR IGNORE INTO profile_level_solves(scope, uid, question_digest) VALUES ';
const current = `SELECT
  (SELECT COUNT(*) FROM profile_level_solves WHERE scope = ?1 AND uid = ?2) AS solved,
  (SELECT COUNT(*) FROM posts WHERE author_uid = ?2 AND status = 'published' AND visibility = 'public'
    AND COALESCE(is_hidden, 0) = 0 AND COALESCE(is_anonymous, 0) = 0
    AND LOWER(COALESCE(type, '')) NOT IN ('repost','share','reshare')) AS posts`;

export async function sendProfileLevelAwardNotice(
  db: RewardsD1Database, env: Env, uid: string, email: string, level: number,
  send = sendVerifiedProductEmail, now = Date.now(),
): Promise<void> {
  const badge = profileLevels.find((row) => row.level === level);
  if (!badge || badge.level < 2 || !email) return;
  const table = await db.prepare(`CREATE TABLE IF NOT EXISTS profile_level_award_emails (
    uid TEXT NOT NULL, level INTEGER NOT NULL, claimed_at INTEGER NOT NULL, sent_at INTEGER,
    PRIMARY KEY (uid, level)) WITHOUT ROWID`).run();
  if (!table.success) return;
  const claim = await db.prepare(`INSERT INTO profile_level_award_emails(uid,level,claimed_at)
    SELECT ?1,?2,?3 WHERE NOT EXISTS
      (SELECT 1 FROM profile_level_award_emails WHERE uid=?1 AND level>=?2 AND sent_at IS NOT NULL)
    ON CONFLICT(uid,level) DO UPDATE SET claimed_at=excluded.claimed_at
    WHERE sent_at IS NULL AND claimed_at <= ?4`)
    .bind(uid,level,now,now-10*60_000).run();
  if (!claim.success || claim.meta?.changes !== 1) return;
  const keyBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid));
  const key = Array.from(new Uint8Array(keyBytes), (value) => value.toString(16).padStart(2,'0')).join('');
  const receipt = await send(env, {
    to:email,
    subject:`You earned the ${badge.name} badge on Boardly`,
    text:`You reached Level ${badge.level}: ${badge.name}. Your new badge is already on your Boardly profile. Nothing to claim.\n\nView your profile: https://boardly.cfd/profile`,
    key:`profile-level-${badge.level}-${key}`,
  });
  if (receipt === 'queued') {
    await db.prepare('UPDATE profile_level_award_emails SET sent_at = ?1 WHERE uid = ?2 AND level = ?3')
      .bind(now,uid,level).run();
  }
}

export async function handleProfileLevel(
  request: Request, env: Env = {}, verify = verifyFirebaseIdToken,
  waitUntil?: (task: Promise<unknown>) => void,
): Promise<Response> {
  const url = new URL(request.url);
  const scope = scopeOf(url);
  if (!scope) return failure(404, 'Not found');
  if (request.method !== 'GET' && request.method !== 'POST') return failure(405, 'Method not allowed');
  const publicUid = url.searchParams.get('uid');
  if (publicUid && (request.method !== 'GET' || !uidPattern.test(publicUid) || publicUid.startsWith('guest_'))) {
    return failure(400, 'Invalid profile');
  }
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) {
    return failure(403, 'Invalid origin');
  }
  const token = publicUid ? null : await verify(request.headers.get('authorization'),
    env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID, env).catch(() => null);
  const uid = publicUid ?? token?.uid;
  if (!uid || !uidPattern.test(uid) || uid.startsWith('guest_') || token?.signInProvider === 'anonymous') {
    return failure(401, 'Sign in to see your level');
  }
  if (!env.DB) return failure(503, 'Level progress unavailable');
  const db = env.DB;
  try {
    const isPost = request.method === 'POST';
    const raw = isPost ? await readBoundedJson(request) : null;
    const awardOnly = isObject(raw) && Object.keys(raw).length === 1 && raw.checkAward === true;
    const batch = isPost && !awardOnly ? parseProfileLevelBatch(raw) : null;
    if (isPost && !batch && !awardOnly) return failure(400, 'Invalid answers');
    if (isPost && !(await db.prepare(init).run()).success) throw new Error('Badge storage unavailable');
    if (batch) {
      const graded = await grade(db, batch.bank, batch.answers, env);
      const writes = [];
      for (let offset = 0; offset < graded.length; offset += 30) {
        const digests = graded.slice(offset, offset + 30);
        writes.push(db.prepare(record + digests.map(() => '(?,?,?)').join(','))
          .bind(...digests.flatMap((digest) => [scope, uid, digest])));
      }
      if (writes.length) await db.batch(writes);
    }
    const read = () => db.prepare(current).bind(scope, uid).first<{ solved: number; posts: number }>();
    const row = await (async () => {
      try { return await read(); }
      catch (error) {
        // New environments still bootstrap lazily; normal reads need just one D1 request.
        if (isPost || !/no such table:\s*profile_level_solves\b/i.test(String(error))) throw error;
        if (!(await db.prepare(init).run()).success) throw new Error('Badge storage unavailable');
        return read();
      }
    })();
    if (!row) throw new Error('Badge progress unavailable');
    const level = profileLevelForCounts(row.solved, row.posts).level;
    if (isPost && scope === 'production' && token?.email && (token.emailVerified || token.hasGoogleProvider) &&
      level > 1 && env.RESEND_API_KEY) {
      const notice = sendProfileLevelAwardNotice(db, env, uid, token.email, level).catch(() => {});
      if (waitUntil) waitUntil(notice);
      else await notice;
    }
    return response({ ok: true, level, ...(publicUid ? {} : { solved: row.solved, posts: row.posts }) });
  } catch {
    return failure(503, 'Level progress unavailable');
  }
}

export function onRequest(context: { request: Request; env?: Env; waitUntil?: (task: Promise<unknown>) => void }): Promise<Response> {
  return handleProfileLevel(context.request, context.env, undefined, context.waitUntil?.bind(context));
}

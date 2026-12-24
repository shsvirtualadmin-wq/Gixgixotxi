import { BALANCED_MCQ_POOL, type BalancedSeedQuestion } from '../../../src/data/seedBalancedPool';
import worker, {type Env} from '../../../cloudflare/worker';
import {unifiedEnabled} from '../../_utils/unifiedMcqStore';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const GENERATE_IP_RATE = new Map<string, { count: number; resetAt: number }>();
const GENERATE_COUNT_CACHE = new Map<string, { total: number; expiresAt: number }>();
let GENERATE_UNIS_CACHE: {
  rows: Array<{ id: string; slug: string; name: string; mcq_count: number }>;
  expiresAt: number;
} | null = null;

async function getCachedUniversitiesForGenerate(
  db: NonNullable<Env['DB']>
): Promise<Array<{ id: string; slug: string; name: string; mcq_count: number }>> {
  const now = Date.now();
  if (GENERATE_UNIS_CACHE && GENERATE_UNIS_CACHE.expiresAt > now) {
    return GENERATE_UNIS_CACHE.rows;
  }
  const res = await db
    .prepare('SELECT id, slug, name, mcq_count FROM universities LIMIT 200')
    .all<{ id: string; slug: string; name: string; mcq_count: number }>()
    .catch(() => ({ results: [] }));
  const rows = (res.results || []).map((u) => ({
    id: String(u.id || ''),
    slug: String(u.slug || '').toLowerCase(),
    name: String(u.name || '').toLowerCase(),
    mcq_count: Number(u.mcq_count || 0),
  }));
  GENERATE_UNIS_CACHE = { rows, expiresAt: now + 10 * 60_000 };
  return rows;
}

function checkGenerateRateLimit(request: Request, maxPerMinute = 60): boolean {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const now = Date.now();
  const entry = GENERATE_IP_RATE.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (GENERATE_IP_RATE.size >= 1000) GENERATE_IP_RATE.clear();
    GENERATE_IP_RATE.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMinute) return false;
  entry.count += 1;
  return true;
}

export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (!checkGenerateRateLimit(request, 60)) {
    return new Response(JSON.stringify({ error: 'Too many requests. Please slow down.' }), {
      status: 429,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Retry-After': '60' },
    });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      count?: number;
      subject?: string;
      chapter?: string;
      university?: string;
      excludeIds?: string[];
      batchIndex?: number;
    };

    const urlObj = new URL(request.url);
    const host = urlObj.hostname.toLowerCase();
    const isLocalDevHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

    const count = Math.min(Math.max(Math.floor(Number(body.count) || 5), 1), 20);
    const subject = String(body.subject || 'All').trim();
    const chapter = String(body.chapter || '').trim();
    const university = String(body.university || '').trim();
    const excludeIds = new Set(Array.isArray(body.excludeIds) ? body.excludeIds : []);
    const subjectLower = subject.toLowerCase();
    const chapterLower = chapter.toLowerCase();
    const universityLower = university.toLowerCase();

    if (!isLocalDevHost && (!env?.DB || typeof env.DB.prepare !== 'function')) {
      console.error('[PagesFunction:/api/tests/generate] D1 binding missing (env.DB is undefined).');
      return new Response(
        JSON.stringify({
          ok: false,
          success: false,
          code: 'D1_BINDING_MISSING',
          error:
            'D1 binding missing: Cloudflare D1 database binding "DB" (boardly-posts-db) is not configured on this environment.',
        }),
        { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    let pool: BalancedSeedQuestion[] = isLocalDevHost ? [...BALANCED_MCQ_POOL] : [];

    // Query D1 `mcqs` table using exact composite index filters (no OR full-table scan)
    if (env?.DB && typeof env.DB.prepare === 'function') {
      try {
        let rows:Record<string,unknown>[];
        if(unifiedEnabled(env)){
          const target=new URL('/api/mcqs',request.url);
          target.searchParams.set('sampling','fresh');
          target.searchParams.set('limit',String(Math.min(Math.max(count*3,15),40)));
          target.searchParams.set('include_answers','1');
          if(universityLower&&!['all','any'].includes(universityLower))target.searchParams.set('university',university);
          if(subjectLower&&!['all','all subjects','any','general'].includes(subjectLower))target.searchParams.set('subject',subject);
          if(chapterLower&&!['all','all topics','any'].includes(chapterLower))target.searchParams.set('topic',chapter);
          const result=await worker.fetch(new Request(target,{headers:{'CF-Connecting-IP':request.headers.get('CF-Connecting-IP')||'unknown'}}),env,{waitUntil:()=>{}} as any);
          if(!result.ok)throw Error('Question storage unavailable');
          const response=await result.json() as {mcqs?:Record<string,unknown>[]};
          rows=Array.isArray(response.mcqs)?response.mcqs:[];
        }else{
        const whereParts: string[] = [];
        const binds: unknown[] = [];
        let matchedUni: { id: string; slug: string; name: string; mcq_count: number } | undefined;

        const hasSubjectFilter = Boolean(
          subjectLower &&
            subjectLower !== 'all' &&
            subjectLower !== 'all subjects' &&
            subjectLower !== 'any' &&
            subjectLower !== 'general'
        );
        const hasChapterFilter = Boolean(
          chapterLower && chapterLower !== 'all' && chapterLower !== 'all topics' && chapterLower !== 'any'
        );

        if (universityLower && universityLower !== 'all' && universityLower !== 'any') {
          const uniSlug = universityLower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const allUnis = await getCachedUniversitiesForGenerate(env.DB);
          matchedUni = allUnis.find(
            (u) =>
              u.id.toLowerCase() === uniSlug ||
              u.id.toLowerCase() === universityLower ||
              u.slug === uniSlug ||
              u.name === universityLower ||
              u.name.replace(/\s*\(.*?\)\s*/g, '').trim() ===
                universityLower.replace(/\s*\(.*?\)\s*/g, '').trim()
          );
          if (matchedUni) {
            whereParts.push('university_id = ?');
            binds.push(matchedUni.id);
          } else {
            whereParts.push('university_slug = ? COLLATE NOCASE');
            binds.push(uniSlug);
          }
        }
        if (hasSubjectFilter) {
          whereParts.push('subject = ? COLLATE NOCASE');
          binds.push(subject);
        }
        if (hasChapterFilter) {
          whereParts.push('topic = ? COLLATE NOCASE');
          binds.push(chapter);
        }

        const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
        const fetchLimit = Math.min(Math.max(count * 3, 15), 40);
        const cacheKey = `${matchedUni?.id || universityLower}|${subjectLower}|${chapterLower}`;
        const now = Date.now();
        let totalMatching = GENERATE_COUNT_CACHE.get(cacheKey)?.expiresAt && GENERATE_COUNT_CACHE.get(cacheKey)!.expiresAt > now
          ? GENERATE_COUNT_CACHE.get(cacheKey)!.total
          : -1;

        // Reuse stored universities.mcq_count only when positive (> 0); always verify with COUNT(*) if 0
        if (totalMatching < 0 && !hasSubjectFilter && !hasChapterFilter) {
          if (matchedUni && matchedUni.mcq_count > 0) {
            totalMatching = matchedUni.mcq_count;
            GENERATE_COUNT_CACHE.set(cacheKey, { total: totalMatching, expiresAt: now + 10 * 60_000 });
          } else if (!universityLower || universityLower === 'all' || universityLower === 'any') {
            const allUnis = await getCachedUniversitiesForGenerate(env.DB);
            const sumMcqs = allUnis.reduce((acc, u) => acc + u.mcq_count, 0);
            if (sumMcqs > 0) {
              totalMatching = sumMcqs;
              GENERATE_COUNT_CACHE.set(cacheKey, { total: totalMatching, expiresAt: now + 10 * 60_000 });
            }
          }
        }

        if (totalMatching <= 0) {
          const cntRow = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM mcqs ${whereClause}`
          )
            .bind(...binds)
            .first<{ cnt?: number }>();
          totalMatching = Number(cntRow?.cnt || 0);
          if (GENERATE_COUNT_CACHE.size >= 200) GENERATE_COUNT_CACHE.clear();
          GENERATE_COUNT_CACHE.set(cacheKey, { total: totalMatching, expiresAt: now + 10 * 60_000 });
        }

        const maxOffset = Math.max(0, totalMatching - fetchLimit);
        const randomOffset = maxOffset > 0 ? Math.floor(Math.random() * (maxOffset + 1)) : 0;

        const d1Res = totalMatching > 0
          ? await env.DB.prepare(
              `SELECT id, subject, topic, question, option_a, option_b, option_c, option_d, correct_answer, explanation, difficulty
               FROM mcqs
               ${whereClause}
               ORDER BY id ASC
               LIMIT ? OFFSET ?`
            )
              .bind(...binds, fetchLimit, randomOffset)
              .all()
          : { results: [] };

        rows = Array.isArray(d1Res?.results) ? d1Res.results : [];
        }
        if (rows.length > 0) {
          const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
          const d1Questions: BalancedSeedQuestion[] = rows.map((r: Record<string, unknown>) => {
            const ansLetter = String(r.correct_answer || '').toUpperCase();
            const correctIdx = letterMap[ansLetter];
            const qText = String(r.question || '');
            const expText = String(r.explanation || '');
            const diffRaw = String(r.difficulty || 'medium').toLowerCase();
            const diff: 'Easy' | 'Medium' | 'Hard' =
              diffRaw === 'easy' ? 'Easy' : diffRaw === 'hard' ? 'Hard' : 'Medium';
            return {
              id: String(r.id || ''),
              subject: String(r.subject || subject || 'General'),
              chapter: String(r.topic || chapter || ''),
              topic: String(r.topic || chapter || ''),
              university: university || 'FAST-NUCES',
              difficulty: diff,
              q: qText,
              question: qText,
              options: [
                String(r.option_a || 'A'),
                String(r.option_b || 'B'),
                String(r.option_c || 'C'),
                String(r.option_d || 'D'),
              ],
              correct: correctIdx,
              correctAnswer: correctIdx,
              explain: expText,
              explanation: expText,
            };
          });
          pool = [...d1Questions.filter(q=>Number.isInteger(q.correct)), ...pool];
        }
      } catch (dbErr: unknown) {
        if (!isLocalDevHost) {
          console.error('[Tests Generate] D1 query failed in production:', dbErr);
          return new Response(
            JSON.stringify({
              success: false,
              code: 'MCQ_QUERY_FAILED',
              error: 'Failed to load questions from database. Please retry.',
            }),
            { status: 503, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }
      }
    }

    let candidates = pool.filter((q) => {
      if (excludeIds.has(q.id)) return false;
      if (
        subjectLower &&
        subjectLower !== 'all' &&
        subjectLower !== 'all subjects' &&
        subjectLower !== 'any' &&
        subjectLower !== 'general'
      ) {
        if (q.subject && !q.subject.toLowerCase().includes(subjectLower)) return false;
      }
      if (universityLower && !['all','any'].includes(universityLower) && isLocalDevHost && String(q.university||'').trim().toLowerCase() !== universityLower) return false;
      if (chapter && !['all','all topics','any'].includes(chapterLower)) {
        const cLower = chapter.toLowerCase();
        const qChapter = (q.chapter || '').toLowerCase();
        const qTopic = (q.topic || '').toLowerCase();
        if (!qChapter.includes(cLower) && !qTopic.includes(cLower)) return false;
      }
      return true;
    });

    // Never broaden a requested university/topic to the general pool.
    // Return an explicit availability error instead of silently shortening an exam.
    const uniqueMap = new Map<string, BalancedSeedQuestion>();
    for (const c of candidates) {
      if (!uniqueMap.has(c.id)) uniqueMap.set(c.id, c);
    }
    const uniqueList = Array.from(uniqueMap.values());
    if (uniqueList.length < count) return new Response(JSON.stringify({success:false,code:'INSUFFICIENT_QUESTIONS',error:'Not enough questions in the selected bank.',available:uniqueList.length}),{status:409,headers:{...CORS_HEADERS,'Content-Type':'application/json'}});
    // Fisher-Yates instead of a biased random comparator.
    const shuffled = [...uniqueList];
    for(let i=shuffled.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]]; }
    const selectedRaw = shuffled.slice(0, count);

    const selected = selectedRaw.map((q) => ({
      id: q.id,
      q: q.q || q.question || '',
      options:
        Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['A', 'B', 'C', 'D'],
      correct: typeof q.correct === 'number' ? q.correct : (q.correctAnswer ?? 0),
      explain: q.explain || q.explanation || '',
      subject: q.subject || subject || 'General',
      chapter: q.chapter || q.topic || chapter || '',
      difficulty: q.difficulty || 'Medium',
      university: q.university || university || 'FAST-NUCES',
    }));

    return new Response(
      JSON.stringify({
        success: true,
        questions: selected,
        count: selected.length,
        batchIndex: Number(body.batchIndex) || 0,
        hasMore: uniqueList.length > count,
      }),
      {
        status: 200,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error generating test batch';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
}


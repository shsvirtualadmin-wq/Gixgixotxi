import { GRAND_LINE_NAME, formatMockCircuitCrew, formatMockCircuitDescription, formatMockCircuitTitle } from '../constants/branding';
import { api } from '../lib/api';
import { auth } from '../lib/firebase';
import {
  recordServerTimeOffset,
  normalizeOptionalTimestampMs,
  normalizeStatusMode,
  type GrandLineStatusMode,
  type GrandLineEffectiveStatus,
} from '../utils/grandLineSchedule';
import { trackStreakBatch } from './boardlyStreakService';

export interface AmbassadorTestQuestion {
  id: string;
  position?: number;
  question: string;
  options: [string, string, string, string];
  correctIndex?: number; // Present for captain/admin editing or after attempt submission; omitted for students before submission
  explanation?: string;
  topic?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface AmbassadorCustomTest {
  id: string;
  title: string;
  description: string;
  subject: string;
  durationMinutes: number;
  questions: AmbassadorTestQuestion[];
  questionCount: number;
  captainUid: string;
  captainName: string;
  creatorUid: string;
  creatorName: string;
  creatorShortId: string;
  crewId?: string | null;
  crewName: string;
  visibility: 'public' | 'private';
  status: 'draft' | 'published' | 'unpublished';
  isPublic: boolean;
  attemptsCount: number;
  avgScore?: number;
  resultsFinalised?: boolean;
  finalisedAt?: number | null;
  mockNumber?: number | null;
  startAt?: number | null;
  endAt?: number | null;
  statusMode?: GrandLineStatusMode;
  reason?: string | null;
  forceCloseAttemptsAt?: number | null;
  attemptStartedAt?: number | null;
  attemptDeadlineAt?: number | null;
  effectiveStatus?: GrandLineEffectiveStatus;
  createdAt: any;
  updatedAt?: any;
}

export interface GradedAttemptQuestion {
  id: string;
  position: number;
  question: string;
  options: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation?: string;
}

export interface AmbassadorTestAttempt {
  id: string;
  testId: string;
  testTitle: string;
  subject: string;
  captainUid: string;
  captainName: string;
  studentUid: string;
  userUid?: string;
  studentName: string;
  userName?: string;
  name?: string;
  userAvatar?: string | null;
  score: number;
  totalQuestions: number;
  percentage: number;
  timeTakenSeconds: number;
  rank?: number;
  date?: string;
  submittedAt?: any;
  gradedQuestions?: GradedAttemptQuestion[];
  createdAt: any;
}

export interface GrandLineLeaderboardEntry {
  uid: string;
  userUid?: string;
  displayName: string;
  userName?: string;
  studentName?: string;
  name?: string;
  userAvatar?: string | null;
  testsCompleted: number;
  totalScore: number;
  totalQuestions: number;
  bestPercentage: number;
  timeTakenSeconds?: number;
  rank?: number;
  lastTestTitle: string;
  updatedAt: any;
}

function toTimestampCompat(msOrDate: any) {
  const ms =
    typeof msOrDate === 'number'
      ? msOrDate
      : msOrDate
      ? Date.parse(String(msOrDate)) || Date.now()
      : Date.now();
  const d = new Date(ms);
  return {
    seconds: Math.floor(ms / 1000),
    nanoseconds: 0,
    toDate: () => d,
    toMillis: () => ms,
  };
}

function normalizeTestRow(raw: any): AmbassadorCustomTest {
  const visibility: 'public' | 'private' =
    raw.visibility === 'private' || raw.isPublic === false ? 'private' : 'public';
  const status: 'draft' | 'published' | 'unpublished' =
    raw.status === 'unpublished' || raw.status === 'draft' ? raw.status : 'published';
  const questions: AmbassadorTestQuestion[] = Array.isArray(raw.questions)
    ? raw.questions.map((q: any, i: number) => {
        const opts = Array.isArray(q.options) ? q.options : [];
        return {
          id: String(q.id || `q_${i + 1}`),
          position: typeof q.position === 'number' ? q.position : i,
          question: String(q.question || q.question_text || ''),
          options: [
            String(opts[0] ?? ''),
            String(opts[1] ?? ''),
            String(opts[2] ?? ''),
            String(opts[3] ?? ''),
          ],
          ...(q.correctIndex !== undefined || q.correct_index !== undefined
            ? { correctIndex: Number(q.correctIndex ?? q.correct_index ?? 0) }
            : {}),
          explanation: q.explanation ? String(q.explanation) : undefined,
          topic: q.topic ? String(q.topic) : undefined,
          difficulty: q.difficulty || 'medium',
        };
      })
    : [];

  const captainUid = String(raw.captainUid || raw.captain_uid || raw.creatorUid || '');
  const captainName = String(raw.captainName || raw.captain_name || raw.creatorName || 'Captain');
  const creatorShortId =
    String(raw.creatorShortId || '') ||
    (captainUid ? captainUid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() : 'CAPT');

  const normalized: AmbassadorCustomTest = {
    id: String(raw.id || ''),
    title: formatMockCircuitTitle(String(raw.title || 'Untitled Test'), String(raw.id || '')),
    description: formatMockCircuitDescription(String(raw.description || ''), String(raw.id || '')),
    subject: String(raw.subject || 'General'),
    durationMinutes: Number(raw.durationMinutes ?? raw.duration_minutes ?? 20),
    questions,
    questionCount: Number(raw.questionCount ?? raw.question_count ?? questions.length),
    captainUid,
    captainName,
    creatorUid: captainUid,
    creatorName: captainName,
    creatorShortId,
    crewId: raw.crewId ?? raw.crew_id ?? null,
    crewName: formatMockCircuitCrew(String(raw.crewName || raw.crew_name || `${GRAND_LINE_NAME} Crew`)),
    visibility,
    status,
    isPublic: visibility === 'public' && status === 'published',
    attemptsCount: Number(raw.attemptsCount ?? raw.attempts_count ?? 0),
    avgScore: Number(raw.avgScore ?? raw.avg_score ?? 0),
    resultsFinalised: Boolean(raw.resultsFinalised ?? raw.results_finalised),
    finalisedAt: raw.finalisedAt ?? raw.finalised_at ?? null,
    mockNumber: raw.mockNumber ?? raw.mock_number ?? null,
    createdAt: toTimestampCompat(raw.createdAt ?? raw.created_at),
    updatedAt: toTimestampCompat(raw.updatedAt ?? raw.updated_at ?? raw.createdAt),
  };

  if (raw.startAt !== undefined || raw.start_at !== undefined) {
    normalized.startAt = normalizeOptionalTimestampMs(raw.startAt ?? raw.start_at);
  }
  if (raw.endAt !== undefined || raw.end_at !== undefined) {
    normalized.endAt = normalizeOptionalTimestampMs(raw.endAt ?? raw.end_at);
  }
  const mode = normalizeStatusMode(raw.statusMode ?? raw.status_mode);
  if (mode) {
    normalized.statusMode = mode;
  }
  if (raw.reason !== undefined) {
    normalized.reason = raw.reason ? String(raw.reason) : null;
  }
  if (raw.forceCloseAttemptsAt !== undefined || raw.force_close_attempts_at !== undefined) {
    normalized.forceCloseAttemptsAt = normalizeOptionalTimestampMs(
      raw.forceCloseAttemptsAt ?? raw.force_close_attempts_at
    );
  }
  if (
    raw.effectiveStatus === 'live' ||
    raw.effectiveStatus === 'scheduled' ||
    raw.effectiveStatus === 'ended' ||
    raw.effectiveStatus === 'draft'
  ) {
    normalized.effectiveStatus = raw.effectiveStatus;
  }

  normalized.attemptStartedAt = normalizeOptionalTimestampMs(raw.attemptStartedAt);
  normalized.attemptDeadlineAt = normalizeOptionalTimestampMs(raw.attemptDeadlineAt);
  return normalized;
}

export function normalizeAttemptRow(raw: any): AmbassadorTestAttempt {
  const userUid = String(raw.userUid || raw.studentUid || raw.user_uid || '');
  const rawName = String(
    raw.userName || raw.studentName || raw.name || raw.user_name || ''
  ).trim();
  const userName = rawName || 'Student';
  const ts = toTimestampCompat(raw.createdAt ?? raw.created_at);
  const dateStr =
    typeof raw.date === 'string' && raw.date.trim()
      ? raw.date.trim()
      : ts.toDate().toLocaleDateString('en-PK', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

  const score = Number(raw.score ?? 0);
  const totalQuestions = Number(raw.totalQuestions ?? raw.total_questions ?? 0);
  const percentage = computeScorePercentage(score, totalQuestions, Number(raw.percentage ?? 0));

  return {
    id: String(raw.id || ''),
    testId: String(raw.testId || raw.test_id || ''),
    testTitle: formatMockCircuitTitle(String(raw.testTitle || raw.test_title || ''), String(raw.testId || raw.test_id || '')),
    subject: String(raw.subject || 'General'),
    captainUid: String(raw.captainUid || raw.captain_uid || ''),
    captainName: String(raw.captainName || raw.captain_name || 'Captain'),
    studentUid: userUid,
    userUid,
    studentName: userName,
    userName,
    name: userName,
    userAvatar: raw.userAvatar ?? raw.user_avatar ?? null,
    score,
    totalQuestions,
    percentage,
    timeTakenSeconds: Number(raw.timeTakenSeconds ?? raw.time_taken_seconds ?? 0),
    rank: raw.rank !== undefined ? Number(raw.rank) : undefined,
    date: dateStr,
    gradedQuestions: Array.isArray(raw.gradedQuestions) ? raw.gradedQuestions : undefined,
    createdAt: ts,
  };
}

export function computeScorePercentage(
  score: number,
  totalQuestions: number,
  fallbackPercentage = 0
): number {
  const safeScore = Number(score);
  const safeTotal = Number(totalQuestions);
  if (Number.isFinite(safeScore) && Number.isFinite(safeTotal) && safeTotal > 0) {
    return Math.max(0, Math.min(100, Math.round((safeScore / safeTotal) * 100)));
  }
  const safeFallback = Number(fallbackPercentage);
  return Number.isFinite(safeFallback)
    ? Math.max(0, Math.min(100, Math.round(safeFallback)))
    : 0;
}

/**
 * Parses CSV text on the frontend into validated JSON question rows.
 * Supported headers:
 *   question, optionA, optionB, optionC, optionD, correctOption (A/B/C/D or 1/2/3/4 or 0/1/2/3), explanation, topic, difficulty
 */
export function parseAmbassadorQuestionsCsv(csvText: string): {
  questions: AmbassadorTestQuestion[];
  errors: string[];
} {
  const questions: AmbassadorTestQuestion[] = [];
  const errors: string[] = [];

  if (!csvText || !csvText.trim()) {
    return { questions, errors: ['No question data provided.'] };
  }

  const parseCsvRows = (text: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (inQuotes) {
        if (char === '"' && nextChar === '"') {
          currentCell += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          currentCell += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          currentRow.push(currentCell.trim());
          currentCell = '';
        } else if (char === '\n' || (char === '\r' && nextChar === '\n')) {
          if (char === '\r') i++;
          currentRow.push(currentCell.trim());
          if (currentRow.some((c) => c.length > 0)) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentCell = '';
        } else {
          currentCell += char;
        }
      }
    }
    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
    }
    return rows;
  };

  const rawRows = parseCsvRows(csvText);
  if (rawRows.length === 0) {
    return { questions, errors: ['No valid rows found.'] };
  }

  const firstRowLower = rawRows[0].map((c) => c.toLowerCase());
  const hasHeader =
    firstRowLower.some((c) => c.includes('question') || c === 'q') &&
    firstRowLower.some((c) => c.includes('option') || c === 'a' || c === 'opt1');

  const startIdx = hasHeader ? 1 : 0;

  for (let i = startIdx; i < rawRows.length; i++) {
    const row = rawRows[i];
    const rowNum = i + 1;

    if (row.length < 6) {
      errors.push(
        `Row ${rowNum}: Expected at least 6 columns (Question, Option A, Option B, Option C, Option D, Correct Answer), found ${row.length}.`
      );
      continue;
    }

    const [qText, optA, optB, optC, optD, rawCorrect, explanation, topic, rawDifficulty] = row;

    if (!qText) {
      errors.push(`Row ${rowNum}: Question text is empty.`);
      continue;
    }
    if (!optA || !optB || !optC || !optD) {
      errors.push(`Row ${rowNum}: All 4 options (A, B, C, D) are required.`);
      continue;
    }

    let correctIndex = -1;
    const cleanCorrect = (rawCorrect || '').trim().toUpperCase();
    if (cleanCorrect === 'A' || cleanCorrect === 'OPTION A' || cleanCorrect === '1') {
      correctIndex = 0;
    } else if (cleanCorrect === 'B' || cleanCorrect === 'OPTION B' || cleanCorrect === '2') {
      correctIndex = 1;
    } else if (cleanCorrect === 'C' || cleanCorrect === 'OPTION C' || cleanCorrect === '3') {
      correctIndex = 2;
    } else if (cleanCorrect === 'D' || cleanCorrect === 'OPTION D' || cleanCorrect === '4') {
      correctIndex = 3;
    } else if (['0', '1', '2', '3'].includes(cleanCorrect)) {
      correctIndex = Number(cleanCorrect);
    } else {
      const matchIdx = [optA, optB, optC, optD].findIndex(
        (o) => o.trim().toLowerCase() === cleanCorrect.toLowerCase()
      );
      if (matchIdx !== -1) correctIndex = matchIdx;
    }

    if (correctIndex < 0 || correctIndex > 3) {
      errors.push(`Row ${rowNum}: Invalid correct answer "${rawCorrect}". Use A, B, C, or D.`);
      continue;
    }

    let difficulty: 'easy' | 'medium' | 'hard' = 'medium';
    const dLower = (rawDifficulty || '').trim().toLowerCase();
    if (dLower === 'easy' || dLower === 'medium' || dLower === 'hard') {
      difficulty = dLower;
    }

    questions.push({
      id: `q_${i}_${Math.random().toString(36).slice(2, 7)}`,
      position: questions.length,
      question: qText,
      options: [optA, optB, optC, optD],
      correctIndex,
      explanation: explanation || undefined,
      topic: topic || undefined,
      difficulty,
    });
  }

  return { questions, errors };
}

function formatQuestionPayload(q: AmbassadorTestQuestion, defaultTopic = 'General') {
  const opts = Array.isArray(q.options) ? q.options : [];
  const fourOptions: [string, string, string, string] = [
    String(opts[0] ?? ''),
    String(opts[1] ?? ''),
    String(opts[2] ?? ''),
    String(opts[3] ?? ''),
  ];
  return {
    question: String(q.question || '').trim(),
    options: fourOptions,
    correctIndex: Number(q.correctIndex ?? 0),
    explanation: String(q.explanation || ''),
    topic: String(q.topic || defaultTopic || 'General'),
    difficulty: (q.difficulty || 'medium') as 'easy' | 'medium' | 'hard',
  };
}

const CACHE_TTL_MS = 30_000;
const responseCache = new Map<string, { expiresAt: number; data: any }>();
const inFlightRequests = new Map<string, Promise<any>>();

export function invalidateAmbassadorTestCache(): void {
  responseCache.clear();
  inFlightRequests.clear();
}

function cachedFetch<T>(key: string, fetcher: () => Promise<T>, ttlMs = CACHE_TTL_MS): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.data as T);
  }
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const p = fetcher()
    .then((res) => {
      responseCache.set(key, { expiresAt: Date.now() + ttlMs, data: res });
      inFlightRequests.delete(key);
      return res;
    })
    .catch((err) => {
      inFlightRequests.delete(key);
      throw err;
    });
  inFlightRequests.set(key, p);
  return p;
}

export async function createAmbassadorTest(params: {
  title: string;
  description?: string;
  subject: string;
  durationMinutes?: number;
  scheduleWindow?: { startAt: number | null; endAt: number | null };
  questions: AmbassadorTestQuestion[];
  captainUid?: string;
  captainName?: string;
  crewName?: string;
  visibility?: 'public' | 'private';
  status?: 'draft' | 'published' | 'unpublished';
  isPublic?: boolean;
}): Promise<string> {
  const visibility =
    params.visibility || (params.isPublic === false ? 'private' : 'public');
  const status = params.status || 'published';
  const subject = params.subject.trim();
  const formattedQuestions = params.questions
    .slice(0, 200)
    .map((q) => formatQuestionPayload(q, subject));

  const res = await api.post<{ id: string }>(
    '/api/tests',
    {
      title: params.title.trim(),
      subject,
      description: (params.description || '').trim(),
      visibility,
      status,
      scheduleWindow: params.scheduleWindow,
      durationMinutes:
        params.durationMinutes || Math.max(10, Math.round(formattedQuestions.length * 1.5)),
      questions: formattedQuestions,
    },
    { requireAuth: true }
  );

  invalidateAmbassadorTestCache();
  return res.id;
}

export async function updateAmbassadorTest(
  testId: string,
  params: {
    title?: string;
    description?: string;
    subject?: string;
    durationMinutes?: number;
    scheduleWindow?: { startAt: number | null; endAt: number | null };
    visibility?: 'public' | 'private';
    status?: 'draft' | 'published' | 'unpublished';
    questions?: AmbassadorTestQuestion[];
  }
): Promise<void> {
  const defaultTopic = params.subject || 'General';
  await api.put(
    `/api/tests/${encodeURIComponent(testId)}`,
    {
      title: params.title,
      subject: params.subject,
      description: params.description,
      visibility: params.visibility,
      status: params.status,
      scheduleWindow: params.scheduleWindow,
      durationMinutes: params.durationMinutes,
      ...(params.questions
        ? {
            questions: params.questions
              .slice(0, 200)
              .map((q) => formatQuestionPayload(q, defaultTopic)),
          }
        : {}),
    },
    { requireAuth: true }
  );
  invalidateAmbassadorTestCache();
}

export async function togglePublishAmbassadorTest(
  testId: string,
  options?: { status?: 'published' | 'unpublished'; visibility?: 'public' | 'private' }
): Promise<{ status: string; visibility: string }> {
  const res = await api.post<{ status: string; visibility: string }>(
    `/api/tests/${encodeURIComponent(testId)}/publish`,
    {
      status: options?.status || 'published',
      ...(options?.visibility ? { visibility: options.visibility } : {}),
    },
    { requireAuth: true }
  );
  invalidateAmbassadorTestCache();
  return res;
}

export async function bulkInsertTestQuestions(
  testId: string,
  questions: AmbassadorTestQuestion[],
  replace = true
): Promise<{ inserted: number; questionCount: number }> {
  const res = await api.post<{ inserted: number; questionCount: number }>(
    `/api/tests/${encodeURIComponent(testId)}/questions`,
    {
      questions: questions.slice(0, 200).map((q) => formatQuestionPayload(q, 'General')),
      replace,
    },
    { requireAuth: true }
  );
  invalidateAmbassadorTestCache();
  return res;
}

export async function getTestsByCaptain(captainUid?: string): Promise<AmbassadorCustomTest[]> {
  const query = captainUid ? `?captainUid=${encodeURIComponent(captainUid)}` : '';
  const data = await api.get<{ tests: any[]; serverTimeMs?: number }>(`/api/tests/mine${query}`, {
    requireAuth: true,
    silentErrorToast: true,
  });
  recordServerTimeOffset(data?.serverTimeMs);
  return (data.tests || []).map(normalizeTestRow);
}

export async function getAllGrandLineTestsForAdmin(): Promise<AmbassadorCustomTest[]> {
  const [mineRes, pubRes] = await Promise.all([
    api
      .get<{ tests: any[]; serverTimeMs?: number }>('/api/tests/mine?all=1', {
        requireAuth: true,
        silentErrorToast: true,
      })
      .catch(() => ({ tests: [], serverTimeMs: undefined })),
    api
      .get<{ tests: any[]; serverTimeMs?: number }>('/api/tests/public', {
        silentErrorToast: true,
      })
      .catch(() => ({ tests: [], serverTimeMs: undefined })),
  ]);
  recordServerTimeOffset(mineRes?.serverTimeMs || pubRes?.serverTimeMs);
  const byId = new Map<string, AmbassadorCustomTest>();
  for (const row of pubRes?.tests || []) {
    const norm = normalizeTestRow(row);
    if (norm.id) byId.set(norm.id, norm);
  }
  for (const row of mineRes?.tests || []) {
    const norm = normalizeTestRow(row);
    if (norm.id) {
      const existing = byId.get(norm.id);
      byId.set(norm.id, existing ? { ...existing, ...norm } : norm);
    }
  }
  return Array.from(byId.values());
}

export async function updateGrandLineScheduleAndStatus(
  testId: string,
  payload: {
    startAt?: number | null;
    endAt?: number | null;
    statusMode?: GrandLineStatusMode;
    reason?: string | null;
    closeAllAttemptsNow?: boolean;
  }
): Promise<{
  ok: boolean;
  test: AmbassadorCustomTest;
  serverTimeMs?: number;
}> {
  const data = await api.post<{
    ok: boolean;
    test: any;
    serverTimeMs?: number;
  }>(`/api/tests/${encodeURIComponent(testId)}/schedule`, payload, {
    requireAuth: true,
  });
  recordServerTimeOffset(data?.serverTimeMs);
  invalidateAmbassadorTestCache();
  return {
    ok: Boolean(data?.ok),
    test: normalizeTestRow(data?.test || { id: testId }),
    serverTimeMs: data?.serverTimeMs,
  };
}

export async function getAllPublicAmbassadorTests(subject?: string): Promise<AmbassadorCustomTest[]> {
  const normSubj = subject && subject !== 'All' ? subject : 'All';
  const cacheKey = `public_tests:${normSubj}`;
  return cachedFetch(cacheKey, async () => {
    const query = normSubj !== 'All' ? `?subject=${encodeURIComponent(normSubj)}` : '';
    const data = await api.get<{ tests: any[]; serverTimeMs?: number }>(`/api/tests/public${query}`, {
      silentErrorToast: true,
    });
    recordServerTimeOffset(data?.serverTimeMs);
    return (data.tests || []).map(normalizeTestRow);
  });
}

export async function getAmbassadorTestById(
  testId: string,
  includeAnswers = false,
  options?: { view?: 'info'; silentErrorToast?: boolean }
): Promise<(AmbassadorCustomTest & { myAttempt?: AmbassadorTestAttempt | null }) | null> {
  try {
    const params = new URLSearchParams();
    if (includeAnswers) params.set('includeAnswers', '1');
    if (options?.view) params.set('view', options.view);
    const qs = params.toString();
    const query = qs ? `?${qs}` : '';
    const data = await api.get<{ test: any; myAttempt?: any; serverTimeMs?: number }>(
      `/api/tests/${encodeURIComponent(testId)}${query}`,
      {
        requireAuth: false,
        silentErrorToast: options?.silentErrorToast ?? true,
      }
    );
    recordServerTimeOffset(data?.serverTimeMs);
    if (!data?.test) return null;
    const normalized = normalizeTestRow(data.test) as AmbassadorCustomTest & {
      myAttempt?: AmbassadorTestAttempt | null;
    };
    if (data.myAttempt) {
      normalized.myAttempt = normalizeAttemptRow(data.myAttempt);
    }
    return normalized;
  } catch (err: any) {
    if (err?.status === 404) return null;
    throw err;
  }
}

export async function getMyTestAttemptForTest(testId: string, officialAnswerKey = false): Promise<{
  attempt: AmbassadorTestAttempt | null;
  test: (AmbassadorCustomTest & { adminName?: string }) | null;
  gradedQuestions?: GradedAttemptQuestion[];
  isAdminAnswerKey?: boolean;
}> {
  const data = await api.get<{
    attempt?: any;
    test?: any;
    gradedQuestions?: GradedAttemptQuestion[];
    isAdminAnswerKey?: boolean;
    serverTimeMs?: number;
  }>(`/api/tests/${encodeURIComponent(testId)}/my-attempt${officialAnswerKey ? '?view=answer-key' : ''}`, {
    requireAuth: true,
    silentErrorToast: true,
  });
  recordServerTimeOffset(data?.serverTimeMs);

  return {
    attempt: data.attempt ? normalizeAttemptRow(data.attempt) : null,
    test: data.test ? { ...normalizeTestRow(data.test), adminName: data.test.adminName } : null,
    gradedQuestions: data.gradedQuestions || data.attempt?.gradedQuestions,
    isAdminAnswerKey: data.isAdminAnswerKey === true,
  };
}

export async function deleteAmbassadorTest(testId: string): Promise<void> {
  await api.delete(`/api/tests/${encodeURIComponent(testId)}`, { requireAuth: true });
  invalidateAmbassadorTestCache();
}

export interface ArenaQuestionProgress {
  currentPosition: number;
  questionStartedAt: number;
  questionDeadlineAt: number;
  status: 'active' | 'completed' | 'expired';
  answers: Record<number, number>;
}

export async function getArenaQuestionProgress(testId: string): Promise<ArenaQuestionProgress> {
  const data = await api.get<{ progress: ArenaQuestionProgress; serverTimeMs?: number }>(
    `/api/tests/${encodeURIComponent(testId)}/progress`,
    { requireAuth: true, silentErrorToast: true }
  );
  recordServerTimeOffset(data?.serverTimeMs);
  return data.progress;
}

export async function saveArenaQuestionAnswer(
  testId: string,
  position: number,
  questionId: string,
  selectedIndex: number
): Promise<ArenaQuestionProgress> {
  const data = await api.post<{ progress: ArenaQuestionProgress; serverTimeMs?: number }>(
    `/api/tests/${encodeURIComponent(testId)}/progress`,
    { action: 'answer', position, questionId, selectedIndex },
    { requireAuth: true, silentErrorToast: true, keepalive: true, timeoutMs: 60000 }
  );
  recordServerTimeOffset(data?.serverTimeMs);
  return data.progress;
}

export async function advanceArenaQuestion(
  testId: string,
  position: number
): Promise<ArenaQuestionProgress> {
  const data = await api.post<{ progress: ArenaQuestionProgress; serverTimeMs?: number }>(
    `/api/tests/${encodeURIComponent(testId)}/progress`,
    { action: 'advance', position },
    { requireAuth: true, silentErrorToast: true }
  );
  recordServerTimeOffset(data?.serverTimeMs);
  return data.progress;
}

/**
 * Submits student answers to the Worker for server-side scoring.
 * Never relies on client-side correct answers before submission.
 */
export async function submitAmbassadorTestAttempt(params: {
  testId: string;
  answers: Record<string | number, number> | number[];
  timeTakenSeconds: number;
  userName?: string;
  userAvatar?: string | null;
  keepalive?: boolean;
}): Promise<AmbassadorTestAttempt> {
  try {
    const data = await api.post<{ attempt: any }>(
      `/api/tests/${encodeURIComponent(params.testId)}/attempts`,
      {
        answers: params.answers,
        timeTakenSeconds: params.timeTakenSeconds,
        userName: params.userName,
        userAvatar: params.userAvatar,
      },
      { requireAuth: false, silentErrorToast: true, keepalive: Boolean(params.keepalive), timeoutMs: params.keepalive ? 60000 : 15000 }
    );
    invalidateAmbassadorTestCache();
    const normalized = normalizeAttemptRow(data.attempt);

    // Track answered MCQs atomically in Boardly Streak after submission succeeds
    try {
      const answeredIds: string[] = [];
      if (Array.isArray(normalized.gradedQuestions) && normalized.gradedQuestions.length > 0) {
        for (let idx = 0; idx < normalized.gradedQuestions.length; idx++) {
          const gq = normalized.gradedQuestions[idx];
          if (typeof gq.selectedIndex === 'number' && gq.selectedIndex >= 0) {
            answeredIds.push(String(gq.id || `${params.testId}:${idx}`));
          }
        }
      } else if (Array.isArray(params.answers)) {
        params.answers.forEach((ans, idx) => {
          if (typeof ans === 'number' && ans >= 0) {
            answeredIds.push(`${params.testId}:${idx}`);
          }
        });
      } else if (params.answers && typeof params.answers === 'object') {
        Object.entries(params.answers).forEach(([qKey, ans]) => {
          if (typeof ans === 'number' && ans >= 0) {
            answeredIds.push(`${params.testId}:${qKey}`);
          }
        });
      }
      if (answeredIds.length > 0) {
        void trackStreakBatch('mcq', answeredIds).catch(() => {});
      }
    } catch {
      // Streak tracking must never block or break test submission
    }

    return normalized;
  } catch (err) {
    invalidateAmbassadorTestCache();
    throw err;
  }
}

/**
 * Legacy-compatible wrapper that submits answers to the D1 API.
 */
export async function recordAmbassadorTestAttempt(params: {
  testId: string;
  testTitle?: string;
  subject?: string;
  captainUid?: string;
  captainName?: string;
  studentUid?: string;
  studentName?: string;
  score?: number;
  totalQuestions?: number;
  timeTakenSeconds: number;
  answers?: Record<string | number, number> | number[];
}): Promise<AmbassadorTestAttempt> {
  return submitAmbassadorTestAttempt({
    testId: params.testId,
    answers: params.answers || {},
    timeTakenSeconds: params.timeTakenSeconds,
    userName: params.studentName,
  });
}

export async function getMyTestAttempts(): Promise<AmbassadorTestAttempt[]> {
  const uid = auth.currentUser?.uid || 'anon';
  const cacheKey = `my_attempts:${uid}`;
  return cachedFetch(cacheKey, async () => {
    const data = await api.get<{ attempts: any[] }>('/api/attempts/mine', {
      requireAuth: false,
      silentErrorToast: true,
    });
    return (data.attempts || []).map(normalizeAttemptRow);
  });
}

export async function getTestResultsForCaptain(testId: string): Promise<AmbassadorTestAttempt[]> {
  const data = await api.get<{ results: any[] }>(
    `/api/tests/${encodeURIComponent(testId)}/results`,
    { requireAuth: true, silentErrorToast: true }
  );
  return (data.results || []).map(normalizeAttemptRow);
}

export async function getTestLeaderboard(testId: string): Promise<AmbassadorTestAttempt[]> {
  const cacheKey = `test_lb:${testId}`;
  return cachedFetch(cacheKey, async () => {
    const data = await api.get<{ results: any[] }>(
      `/api/tests/${encodeURIComponent(testId)}/leaderboard`,
      { silentErrorToast: true, skipAuth: true }
    );
    return (data.results || []).map(normalizeAttemptRow);
  });
}

export async function getGrandLineLeaderboard(maxCount = 50): Promise<GrandLineLeaderboardEntry[]> {
  const cacheKey = `gl_lb_v2:${maxCount}`;
  return cachedFetch(cacheKey, async () => {
    const data = await api.get<{ leaderboard?: any[]; results?: any[] }>(
      `/api/leaderboard/grand-line?limit=${maxCount}`,
      { silentErrorToast: true, skipAuth: true, timeoutMs: 20000 }
    );
    const list = data.leaderboard || data.results || [];
    return list.map((d: any, idx: number) => {
      const uid = String(d.uid || d.userUid || '');
      const displayName = String(
        d.displayName || d.userName || d.studentName || d.name || 'Student'
      ).trim() || 'Student';
      const totalScore = Number(d.totalScore ?? d.score ?? 0);
      const totalQuestions = Number(d.totalQuestions ?? 0);
      const computedPct = totalQuestions > 0
        ? 100 * totalScore / totalQuestions
        : 0;
      return {
        uid,
        userUid: uid,
        displayName,
        userName: displayName,
        studentName: displayName,
        name: displayName,
        userAvatar: d.userAvatar ?? d.user_avatar ?? null,
        testsCompleted: Number(d.testsCompleted || 1),
        totalScore,
        totalQuestions,
        bestPercentage: computedPct,
        timeTakenSeconds: Number(d.timeTakenSeconds ?? d.time_taken_seconds ?? 0),
        rank: d.rank !== undefined ? Number(d.rank) : idx + 1,
        lastTestTitle: formatMockCircuitTitle(String(d.lastTestTitle || d.testTitle || `${GRAND_LINE_NAME} Test`), d.testId),
        updatedAt: toTimestampCompat(d.updatedAt || d.createdAt),
      };
    });
  });
}

export type AmbassadorTestDoc = AmbassadorCustomTest & {
  questionsCount?: number;
  timeLimitMinutes?: number;
  authorId?: string;
  authorName?: string;
  attempts?: number;
};

export interface PublicLeaderboardEntry extends AmbassadorTestAttempt {
  name?: string;
  timeTakenSec?: number;
}

export async function getAllPublicGrandLineTests(subject?: string): Promise<AmbassadorTestDoc[]> {
  const list = await getAllPublicAmbassadorTests(subject);
  return list.map((t) => ({
    ...t,
    questionsCount: t.questionCount,
    timeLimitMinutes: t.durationMinutes,
    authorId: t.captainUid,
    authorName: t.captainName,
    attempts: t.attemptsCount,
  }));
}

export async function getAmbassadorTestsForCreator(captainUid: string): Promise<AmbassadorTestDoc[]> {
  const allPublic = await getAllPublicGrandLineTests();
  return allPublic.filter((t) => t.captainUid === captainUid || t.authorId === captainUid);
}

export async function hasUserAttemptedTest(testId: string, _userUid?: string): Promise<boolean> {
  try {
    const attempts = await getMyTestAttempts();
    return attempts.some((a) => a.testId === testId);
  } catch {
    return false;
  }
}

export interface GlobalTopScorerEntry {
  uid: string;
  studentUid?: string;
  name: string;
  userName?: string;
  studentName?: string;
  testTitle?: string;
  userAvatar?: string | null;
  score: number;
  totalQuestions: number;
  percentage: number;
  timeTakenSeconds: number;
  testsCompleted: number;
  rank: number;
}

export async function getGlobalGrandLineTopScorers(
  maxCount = 10
): Promise<GlobalTopScorerEntry[]> {
  const entries = await getGrandLineLeaderboard(maxCount);
  return entries.map((e, idx) => {
    const score = Number(e.totalScore ?? 0);
    const totalQuestions = Number(e.totalQuestions ?? 0);
    const percentage = e.bestPercentage;
    return {
      uid: e.uid,
      studentUid: e.uid,
      name: e.displayName,
      userAvatar: e.userAvatar || null,
      score,
      totalQuestions,
      percentage,
      timeTakenSeconds: e.timeTakenSeconds || 0,
      testsCompleted: e.testsCompleted,
      rank: e.rank ?? idx + 1,
    };
  });
}

export const SAMPLE_CSV_TEMPLATE = `question,optionA,optionB,optionC,optionD,correctOption,explanation,topic,difficulty
"Evaluate the definite integral $\\int_{0}^{1} x(1 - x)^{9}\\,dx$.","$\\frac{1}{110}$","$\\frac{1}{90}$","$\\frac{1}{100}$","$\\frac{1}{10}$","A","Using the Beta function or substitution $u = 1 - x$: $\\int_{0}^{1} (1 - u)u^{9}\\,du = \\frac{1}{10} - \\frac{1}{11} = \\frac{1}{110}$.","Calculus","medium"
"If $\\alpha$ and $\\beta$ are the roots of $x^{2} - 5x + 6 = 0$, what is $\\alpha^{2} + \\beta^{2}$?","$13$","$\\sqrt{5}$","$25$","$12$","A","Since $\\alpha + \\beta = 5$ and $\\alpha\\beta = 6$, we have $\\alpha^{2} + \\beta^{2} = (\\alpha + \\beta)^{2} - 2\\alpha\\beta = 25 - 12 = 13$.","Quadratic Equations","easy"
"For $x > 0$, the function $f(x) = x^{1/x}$ attains its maximum value at:","$x = e$","$x = \\sqrt{5}$","$x = 1$","$x = 2$","A","Taking $\\ln f(x) = \\frac{\\ln x}{x}$ and differentiating gives $f'(x) = x^{1/x} \\cdot \\frac{1 - \\ln x}{x^{2}} = 0 \\implies x = e$.","Differentiation","medium"`;


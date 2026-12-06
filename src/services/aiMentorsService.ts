import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  AI_COST_RULES,
  AI_MENTORS,
  FREE_AI_CREDITS_PER_MONTH,
  buildChatTitle,
  getMonthlyCreditsLimit,
  getPktDateKey,
  getPktMonthKey,
  getPktMonthResetInfo,
  getPktResetInfo,
  type AiDepthId,
  type AiMentorId,
  type AiPlan,
  type ApiContentMessage,
} from '@/utils/aiMentorsLogic';
import { normalizePlanTier, type PlansConfigDoc } from '@/lib/planTier';
import { formatEmailPktDate } from '@/lib/emails';
import { notifyAiLimitReached } from '@/services/emailNotificationService';
import { readSwrCache, writeSwrCache } from '@/utils/userStateSource';

export interface AiCreditsStatus {
  creditsUsed: number;
  creditsLeft: number;
  /** Canonical monthly credit cap (Free 30 / Pro 300 / Plus 800 / Max 2000) */
  dailyLimit: number;
  monthlyLimit: number;
  isUnlimited: boolean;
  isPro: boolean;
  isPlus: boolean;
  isMax: boolean;
  isPaid: boolean;
  isSuperAdmin: boolean;
  deepMaxUnlocked: boolean;
  plan: AiPlan;
  source: 'superadmin' | 'personal' | 'crew' | 'none';
  dateKey: string;
  resetAt: string;
  syncedFromServer: boolean;
}

export type AiErrorStage =
  | 'missing_key'
  | 'auth'
  | 'model_not_found'
  | 'region_blocked'
  | 'quota'
  | 'timeout'
  | 'bad_request'
  | 'upstream_error';

function formatActionableAiErrorMessage(
  stage: AiErrorStage | undefined,
  status: number,
  fallback = 'AI is temporarily unavailable, try again'
): string {
  switch (stage) {
    case 'timeout':
      return 'The AI mentor took too long to respond. Tap Retry or switch to Quick depth.';
    case 'quota':
      return 'AI mentor is experiencing high demand right now. Wait a few seconds and tap Retry.';
    case 'region_blocked':
      return 'AI mentor routing hit a temporary region issue. Tap Retry to reconnect.';
    case 'missing_key':
    case 'auth':
    case 'model_not_found':
      return 'AI mentor service is currently reconnecting. Please try again in a moment.';
    case 'bad_request':
      return 'Could not process that message format. Try shortening your prompt or removing attachments and retry.';
    default:
      if (status === 408 || status === 504) {
        return 'The AI mentor took too long to respond. Tap Retry or switch to Quick depth.';
      }
      if (status === 429) {
        return 'AI mentor is experiencing high demand right now. Wait a few seconds and tap Retry.';
      }
      if (status === 0) {
        return 'Could not reach Boardly AI. Check your internet connection and tap Retry.';
      }
      return fallback;
  }
}

export interface StoredAiMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isGreeting?: boolean;
  isError?: boolean;
  errorStage?: AiErrorStage;
  errorDetail?: string;
  isStreaming?: boolean;
  isVisualScene?: boolean;
  sceneCacheHit?: boolean;
  attachmentLabels?: string[];
  retryPayload?: {
    text: string;
    attachments: PreparedAttachment[];
  };
  createdAt?: number;
}

export interface SavedAiChat {
  id: string;
  mentor: AiMentorId;
  title: string;
  updatedAt: number;
  messages: Array<{ role: 'user' | 'model'; text: string }>;
}

const AI_CREDITS_CACHE_PREFIX = 'boardly_ai_credits_v1:';
const AI_CHATS_CACHE_PREFIX = 'boardly_ai_chats_v1:';
const AI_SAVE_HISTORY_PREF_PREFIX = 'boardly_ai_save_history_v1:';

export function getSaveChatHistoryPref(uid?: string | null): boolean {
  try {
    const key = `${AI_SAVE_HISTORY_PREF_PREFIX}${uid || 'default'}`;
    const raw = localStorage.getItem(key);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setSaveChatHistoryPref(uid: string | null | undefined, enabled: boolean): void {
  try {
    const key = `${AI_SAVE_HISTORY_PREF_PREFIX}${uid || 'default'}`;
    localStorage.setItem(key, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('boardly:ai-prefs-changed', { detail: { saveHistory: enabled } }));
  } catch {
    // Ignore storage quota errors
  }
  if (uid && !uid.startsWith('guest_')) {
    void setDoc(
      doc(db, 'users', uid, 'settings', 'ai'),
      { saveChatHistory: enabled, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
  }
}

const AI_MONTHLY_USED_PREFIX = 'boardly_ai_monthly_used_v1:';

export function getLocalMonthlyAiCreditsUsed(
  uid?: string | null,
  monthKey: string = getPktMonthKey()
): number {
  if (!uid || typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(`${AI_MONTHLY_USED_PREFIX}${uid}:${monthKey}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function syncLocalMonthlyAiCreditsUsed(
  uid: string | null | undefined,
  used: number,
  monthKey: string = getPktMonthKey()
): number {
  const safeUsed = Math.max(0, Math.floor(Number(used) || 0));
  if (!uid || typeof window === 'undefined') return safeUsed;
  try {
    const prev = getLocalMonthlyAiCreditsUsed(uid, monthKey);
    const merged = Math.max(prev, safeUsed);
    localStorage.setItem(`${AI_MONTHLY_USED_PREFIX}${uid}:${monthKey}`, String(merged));
    return merged;
  } catch {
    return safeUsed;
  }
}

export function incrementLocalMonthlyAiCreditsUsed(
  uid: string | null | undefined,
  delta: number,
  monthKey: string = getPktMonthKey()
): number {
  const safeDelta = Math.max(1, Math.floor(Number(delta) || 1));
  const next = getLocalMonthlyAiCreditsUsed(uid, monthKey) + safeDelta;
  return syncLocalMonthlyAiCreditsUsed(uid, next, monthKey);
}

export function buildFallbackCreditsStatus(opts: {
  uid?: string | null;
  plan?: AiPlan;
  isPro: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  isSuperAdmin: boolean;
  source?: 'superadmin' | 'personal' | 'crew' | 'none';
  plansConfig?: PlansConfigDoc | null;
}): AiCreditsStatus {
  const reset = getPktMonthResetInfo();
  const resolvedPlan: AiPlan = opts.isSuperAdmin
    ? 'max'
    : opts.plan === 'max' || opts.isMax
      ? 'max'
      : opts.plan === 'plus' || opts.isPlus
        ? 'plus'
        : opts.plan === 'pro' || opts.isPro
          ? 'pro'
          : 'free';
  const monthlyLimit = getMonthlyCreditsLimit(resolvedPlan, opts.plansConfig);
  const isPaid = resolvedPlan !== 'free' || opts.isSuperAdmin;
  const isPlus = resolvedPlan === 'plus' || resolvedPlan === 'max' || opts.isSuperAdmin;
  const isMax = resolvedPlan === 'max' || opts.isSuperAdmin;
  const localUsed = getLocalMonthlyAiCreditsUsed(opts.uid, reset.monthKey);
  const creditsLeft = Math.max(0, monthlyLimit - localUsed);
  return {
    creditsUsed: localUsed,
    creditsLeft,
    dailyLimit: monthlyLimit,
    monthlyLimit,
    isUnlimited: false,
    isPro: isPaid,
    isPlus,
    isMax,
    isPaid,
    isSuperAdmin: opts.isSuperAdmin,
    deepMaxUnlocked: isPaid,
    plan: resolvedPlan,
    source: opts.isSuperAdmin ? 'superadmin' : opts.source || (isPaid ? 'personal' : 'none'),
    dateKey: reset.monthKey,
    resetAt: reset.resetAtIso,
    syncedFromServer: false,
  };
}

export function getCachedAiCreditsStatus(uid?: string | null): AiCreditsStatus | null {
  if (!uid) return null;
  const cached = readSwrCache<AiCreditsStatus>(`${AI_CREDITS_CACHE_PREFIX}${uid}`);
  if (!cached) return null;
  // Invalidate if PKT month rolled over
  if (cached.dateKey !== getPktMonthKey()) return null;
  const plan: AiPlan = normalizePlanTier(
    cached.plan || (cached.isMax ? 'max' : cached.isPlus ? 'plus' : cached.isPro ? 'pro' : 'free')
  );
  const monthlyLimit = Number(cached.monthlyLimit || cached.dailyLimit || getMonthlyCreditsLimit(plan));
  const creditsUsed = Math.max(0, Math.floor(Number(cached.creditsUsed || 0)));
  return {
    ...cached,
    plan,
    dailyLimit: monthlyLimit,
    monthlyLimit,
    creditsUsed,
    creditsLeft: Math.max(0, monthlyLimit - creditsUsed),
    isUnlimited: false,
    isMax: Boolean(cached.isMax || plan === 'max' || cached.isSuperAdmin),
    isPlus: Boolean(cached.isPlus || plan === 'plus' || plan === 'max' || cached.isSuperAdmin),
    isPaid: Boolean(cached.isPaid || cached.isPro || plan !== 'free' || cached.isSuperAdmin),
  };
}

export function cacheAiCreditsStatus(uid: string | null | undefined, status: AiCreditsStatus): void {
  if (!uid) return;
  writeSwrCache(`${AI_CREDITS_CACHE_PREFIX}${uid}`, status);
  try {
    window.dispatchEvent(new CustomEvent('boardly:ai-credits-updated', { detail: status }));
  } catch {
    // Ignore
  }
  if (!status.isUnlimited && status.monthlyLimit > 0 && status.creditsLeft <= 0 && !uid.startsWith('guest_')) {
    const monthKey = status.dateKey || getPktMonthKey();
    const resetDateLabel = formatEmailPktDate(status.resetAt || getPktMonthResetInfo().resetAtIso);
    notifyAiLimitReached({
      studentUid: uid,
      studentEmail: auth.currentUser?.email || undefined,
      plan: status.plan || 'free',
      creditsUsed: status.creditsUsed || status.monthlyLimit,
      creditsLimit: status.monthlyLimit,
      monthKey,
      resetDateLabel,
    });
  }
}

export async function fetchAiCreditsStatus(
  uid?: string | null,
  fallbackOpts?: {
    plan?: AiPlan;
    isPro: boolean;
    isPlus?: boolean;
    isMax?: boolean;
    isSuperAdmin: boolean;
    source?: 'superadmin' | 'personal' | 'crew' | 'none';
    plansConfig?: PlansConfigDoc | null;
  }
): Promise<AiCreditsStatus> {
  if (!auth.currentUser && typeof auth.authStateReady === 'function') {
    try {
      await auth.authStateReady();
    } catch {
      // ignore
    }
  }
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  const targetUid = uid || auth.currentUser?.uid || null;
  if (!token) {
    return buildFallbackCreditsStatus(
      fallbackOpts
        ? { ...fallbackOpts, uid: targetUid }
        : { uid: targetUid, plan: 'free', isPro: false, isPlus: false, isMax: false, isSuperAdmin: false, source: 'none' }
    );
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('/api/ai', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const clientFallbackTier: AiPlan = fallbackOpts?.isSuperAdmin
      ? 'max'
      : fallbackOpts?.plan
        ? normalizePlanTier(fallbackOpts.plan)
        : fallbackOpts?.isMax
          ? 'max'
          : fallbackOpts?.isPlus
            ? 'plus'
            : fallbackOpts?.isPro
              ? 'pro'
              : 'free';
    const serverTier: AiPlan =
      data.isSuperAdmin === true || data.plan === 'max' || data.isMax === true
        ? 'max'
        : data.plan === 'plus' || data.isPlus === true
          ? 'plus'
          : data.plan === 'pro' || data.isPro === true
            ? 'pro'
            : 'free';
    const resolvedPlan: AiPlan =
      getMonthlyCreditsLimit(clientFallbackTier, fallbackOpts?.plansConfig) >
      getMonthlyCreditsLimit(serverTier, fallbackOpts?.plansConfig)
        ? clientFallbackTier
        : serverTier;
    const isSuperAdmin = Boolean(data.isSuperAdmin || fallbackOpts?.isSuperAdmin);
    const isPaid = resolvedPlan !== 'free' || isSuperAdmin;
    const isPlus = resolvedPlan === 'plus' || resolvedPlan === 'max' || isSuperAdmin;
    const isMax = resolvedPlan === 'max' || isSuperAdmin;
    const monthReset = getPktMonthResetInfo();
    const monthlyLimit = getMonthlyCreditsLimit(resolvedPlan, fallbackOpts?.plansConfig);
    const serverUsed = Math.max(0, Math.floor(Number(data.creditsUsed || 0)));
    const mergedUsed = syncLocalMonthlyAiCreditsUsed(targetUid, serverUsed, monthReset.monthKey);
    const creditsLeft = Math.max(0, monthlyLimit - mergedUsed);

    const status: AiCreditsStatus = {
      creditsUsed: mergedUsed,
      creditsLeft: Number.isFinite(creditsLeft) ? creditsLeft : FREE_AI_CREDITS_PER_MONTH,
      dailyLimit: monthlyLimit,
      monthlyLimit,
      isUnlimited: false,
      isPro: isPaid,
      isPlus,
      isMax,
      isPaid,
      isSuperAdmin,
      deepMaxUnlocked: Boolean(data.deepMaxUnlocked ?? isPaid),
      plan: resolvedPlan,
      source: isSuperAdmin ? 'superadmin' : data.source || fallbackOpts?.source || 'none',
      dateKey: monthReset.monthKey,
      resetAt: monthReset.resetAtIso,
      syncedFromServer: true,
    };
    cacheAiCreditsStatus(targetUid, status);
    return status;
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface AiMessageTimings {
  ttfbMs: number;
  ttftMs: number;
  totalMs: number;
  wordCount: number;
  model?: string;
  depth?: number;
}

export interface SendAiMessageResult {
  text: string;
  creditsLeft?: number;
  creditsUsed?: number;
  dailyLimit?: number;
  isUnlimited: boolean;
  cost: number;
  resetAt: string;
  dateKey: string;
  isVisualScene?: boolean;
  cacheHit?: boolean;
  tokensUsed?: number;
  estimatedCostUsd?: number;
  timings?: AiMessageTimings;
}

export class AiMentorApiError extends Error {
  status: number;
  code?: string;
  stage?: AiErrorStage;
  detail?: string;
  creditsLeft?: number;
  dailyLimit?: number;
  resetAt?: string;

  constructor(
    message: string,
    status: number,
    meta?: {
      code?: string;
      stage?: AiErrorStage;
      detail?: string;
      creditsLeft?: number;
      dailyLimit?: number;
      resetAt?: string;
    }
  ) {
    super(message);
    this.name = 'AiMentorApiError';
    this.status = status;
    this.code = meta?.code;
    this.stage = meta?.stage;
    this.detail = meta?.detail;
    this.creditsLeft = meta?.creditsLeft;
    this.dailyLimit = meta?.dailyLimit;
    this.resetAt = meta?.resetAt;
  }
}

async function getIdTokenWithTimeout(timeoutMs = 10_000): Promise<string | null> {
  if (!auth.currentUser && typeof auth.authStateReady === 'function') {
    try {
      await auth.authStateReady();
    } catch {
      // ignore
    }
  }
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  let timer: number | null = null;
  try {
    return await Promise.race([
      currentUser.getIdToken().catch(() => null),
      new Promise<null>((resolve) => {
        timer = window.setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

function createIdempotentRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `req_${crypto.randomUUID()}`;
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function countWordsSimple(text: string): number {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export async function sendAiMentorMessage(params: {
  mentor: AiMentorId;
  depth: AiDepthId;
  contents: ApiContentMessage[];
  signal?: AbortSignal;
  requestId?: string;
  stream?: boolean;
  visualEnabled?: boolean;
  bypassCache?: boolean;
  mentorStyle?: Record<string, unknown>;
  memoryItems?: string[];
  onDelta?: (delta: string, fullText: string) => void;
  onMeta?: (meta: {
    model?: string;
    depth?: number;
    cost?: number;
    visualMode?: boolean;
    cacheHit?: boolean;
  }) => void;
}): Promise<SendAiMessageResult> {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const token = await getIdTokenWithTimeout(10_000);
  if (!token) {
    throw new AiMentorApiError('Please sign in with a registered Boardly account to chat.', 401);
  }

  const TOTAL_TIMEOUT_MS =
    params.depth === 0 ? 50_000 : params.depth === 1 ? 65_000 : params.depth === 2 ? 85_000 : 100_000;
  const STREAM_INACTIVITY_TIMEOUT_MS = 35_000;

  const controller = new AbortController();
  let timedOut = false;
  let timeoutReason: 'total' | 'inactivity' = 'total';
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    timeoutReason = 'total';
    controller.abort();
  }, TOTAL_TIMEOUT_MS);

  let inactivityTimerId: number | null = null;
  const resetInactivityWatchdog = () => {
    if (inactivityTimerId !== null) {
      window.clearTimeout(inactivityTimerId);
    }
    inactivityTimerId = window.setTimeout(() => {
      timedOut = true;
      timeoutReason = 'inactivity';
      controller.abort();
    }, STREAM_INACTIVITY_TIMEOUT_MS);
  };
  const clearInactivityWatchdog = () => {
    if (inactivityTimerId !== null) {
      window.clearTimeout(inactivityTimerId);
      inactivityTimerId = null;
    }
  };

  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      window.clearTimeout(timeoutId);
      throw new AiMentorApiError('Request was cancelled.', 499, { code: 'ABORTED' });
    }
    params.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const requestId = params.requestId || createIdempotentRequestId();
  const wantStream = params.stream !== false;

  console.info(
    `[AI Mentor Client] start requestId=${requestId} mentor=${params.mentor} depth=${params.depth} stream=${wantStream} turns=${params.contents.length}`
  );

  try {
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(wantStream ? { Accept: 'text/event-stream' } : {}),
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        mentor: params.mentor,
        depth: params.depth,
        contents: params.contents,
        stream: wantStream,
        requestId,
        ...(typeof params.visualEnabled === 'boolean'
          ? { visualEnabled: params.visualEnabled }
          : {}),
        ...(params.bypassCache ? { bypassCache: true } : {}),
        ...(params.mentorStyle ? { mentorStyle: params.mentorStyle } : {}),
        ...(params.memoryItems && params.memoryItems.length > 0
          ? { memoryItems: params.memoryItems }
          : {}),
      }),
      signal: controller.signal,
    });

    const tHeaders = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const ttfbMs = Math.round(tHeaders - tStart);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    console.info(
      `[AI Mentor Client] headers requestId=${requestId} status=${res.status} contentType=${contentType || 'none'} TTFB=${ttfbMs}ms`
    );

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const rawError = String(data?.error || '').trim();
      const stage = (typeof data?.stage === 'string' ? data.stage : undefined) as AiErrorStage | undefined;
      const detail =
        (typeof data?.detail === 'string' && data.detail.trim()) ||
        (typeof data?.adminError === 'string' && data.adminError.trim()) ||
        rawError ||
        `HTTP ${res.status}`;
      console.error(
        `[AI Mentor Client] HTTP error requestId=${requestId} status=${res.status} stage=${stage || 'unknown'} code=${data?.code || 'NONE'} error=${rawError || 'unknown'} detail=${detail}`
      );

      const userSafeCodes = new Set([
        'MENTOR_PLAN_REQUIRED',
        'DEPTH_LOCKED',
        'PRO_DEPTH_REQUIRED',
        'INSUFFICIENT_CREDITS',
        'RATE_LIMITED',
        'SUBSCRIPTION_VERIFY_FAILED',
      ]);
      const isUserSafeCode = userSafeCodes.has(String(data?.code || ''));
      const isTechnicalOrUpstreamError =
        (!isUserSafeCode && res.status >= 500) ||
        /location is not supported|http\s*400|failed_precondition|api key|upstream|gemini/i.test(rawError) ||
        (!isUserSafeCode && res.status !== 401 && res.status !== 403 && res.status !== 429);

      const userFacingMsg = isTechnicalOrUpstreamError
        ? formatActionableAiErrorMessage(stage, res.status)
        : rawError || formatActionableAiErrorMessage(stage, res.status);

      throw new AiMentorApiError(userFacingMsg, res.status, {
        code: data?.code,
        stage,
        detail,
        creditsLeft: typeof data?.creditsLeft === 'number' ? data.creditsLeft : undefined,
        dailyLimit: typeof data?.dailyLimit === 'number' ? data.dailyLimit : undefined,
        resetAt: typeof data?.resetAt === 'string' ? data.resetAt : undefined,
      });
    }

    // Streaming SSE path — render tokens immediately as they arrive
    if (contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let ttftMs: number | null = null;
      let donePayload: Record<string, any> | null = null;
      let metaModel: string | undefined;
      let metaDepth: number = params.depth;

      const processEventBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];

        for (const rawLine of lines) {
          const line = rawLine.replace(/\r$/, '');
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }

        if (dataLines.length === 0) return;
        const payloadStr = dataLines.join('\n');
        if (!payloadStr || payloadStr === '[DONE]') return;

        let parsed: Record<string, any>;
        try {
          parsed = JSON.parse(payloadStr);
        } catch {
          return;
        }

        if (eventName === 'meta') {
          metaModel = typeof parsed.model === 'string' ? parsed.model : metaModel;
          if (typeof parsed.depth === 'number') metaDepth = parsed.depth;
          console.info(
            `[AI Mentor Client] meta requestId=${requestId} model=${metaModel || 'unknown'} depth=${metaDepth} visual=${Boolean(parsed.visualMode)} cacheHit=${Boolean(parsed.cacheHit)}`
          );
          params.onMeta?.({
            model: metaModel,
            depth: metaDepth,
            cost: typeof parsed.cost === 'number' ? parsed.cost : undefined,
            visualMode: typeof parsed.visualMode === 'boolean' ? parsed.visualMode : undefined,
            cacheHit: typeof parsed.cacheHit === 'boolean' ? parsed.cacheHit : undefined,
          });
        } else if (eventName === 'replace') {
          const replacementText = typeof parsed.text === 'string' ? parsed.text : '';
          if (replacementText) {
            fullText = replacementText;
            params.onDelta?.(replacementText, fullText);
          }
        } else if (eventName === 'delta') {
          const delta = typeof parsed.text === 'string' ? parsed.text : '';
          if (delta) {
            if (ttftMs === null) {
              const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
              ttftMs = Math.round(now - tStart);
              console.info(
                `[AI Mentor Client] first-token requestId=${requestId} model=${metaModel || 'unknown'} TTFT=${ttftMs}ms`
              );
            }
            fullText += delta;
            params.onDelta?.(delta, fullText);
          }
        } else if (eventName === 'done') {
          donePayload = parsed;
        } else if (eventName === 'error') {
          const stage = (typeof parsed.stage === 'string' ? parsed.stage : 'upstream_error') as AiErrorStage;
          const detail =
            (typeof parsed.detail === 'string' && parsed.detail.trim()) ||
            (typeof parsed.adminError === 'string' && parsed.adminError.trim()) ||
            (typeof parsed.error === 'string' && parsed.error.trim()) ||
            'SSE stream error';
          console.error(
            `[AI Mentor Client] SSE error event requestId=${requestId} stage=${stage} code=${parsed.code || 'STREAM_ERROR'} detail=${detail}`
          );
          throw new AiMentorApiError(
            formatActionableAiErrorMessage(stage, Number(parsed.status) || 502),
            Number(parsed.status) || 502,
            {
              code: typeof parsed.code === 'string' ? parsed.code : undefined,
              stage,
              detail,
              creditsLeft: typeof parsed.creditsLeft === 'number' ? parsed.creditsLeft : undefined,
              dailyLimit: typeof parsed.dailyLimit === 'number' ? parsed.dailyLimit : undefined,
              resetAt: typeof parsed.resetAt === 'string' ? parsed.resetAt : undefined,
            }
          );
        }
      };

      resetInactivityWatchdog();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          resetInactivityWatchdog();
          buffer += decoder.decode(value, { stream: true });

          const sepRegex = /\r?\n\r?\n/;
          let match = sepRegex.exec(buffer);
          while (match) {
            const block = buffer.slice(0, match.index);
            buffer = buffer.slice(match.index + match[0].length);
            if (block.trim()) {
              processEventBlock(block);
            }
            match = sepRegex.exec(buffer);
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          processEventBlock(buffer);
        }
      } finally {
        clearInactivityWatchdog();
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }

      const finalText = (
        typeof donePayload?.text === 'string' && donePayload.text.trim()
          ? donePayload.text
          : fullText
      ).trim();
      if (!finalText) {
        console.error(`[AI Mentor Client] empty SSE answer requestId=${requestId}`);
        throw new AiMentorApiError(
          'AI is temporarily unavailable, try again',
          502,
          {
            code: 'EMPTY_ANSWER',
            stage: 'upstream_error',
            detail: 'AI endpoint closed SSE stream with an empty answer.',
          }
        );
      }

      const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const totalMs = Math.round(tEnd - tStart);
      const resolvedTtft = ttftMs ?? totalMs;
      const wordCount = countWordsSimple(finalText);
      const cost = Number(donePayload?.cost ?? 0);

      console.info(
        `[AI Mentor Client] done requestId=${requestId} mentor=${params.mentor} depth=${metaDepth} model=${metaModel || 'unknown'} ` +
          `TTFB=${ttfbMs}ms TTFT=${resolvedTtft}ms Total=${totalMs}ms words=${wordCount} cost=${cost} visual=${Boolean(donePayload?.isVisualScene)} cacheHit=${Boolean(donePayload?.cacheHit)}`
      );

      return {
        text: finalText,
        creditsLeft:
          typeof donePayload?.creditsLeft === 'number'
            ? donePayload.creditsLeft
            : undefined,
        creditsUsed:
          typeof donePayload?.creditsUsed === 'number'
            ? donePayload.creditsUsed
            : undefined,
        dailyLimit:
          typeof donePayload?.dailyLimit === 'number'
            ? donePayload.dailyLimit
            : undefined,
        isUnlimited: Boolean(donePayload?.isUnlimited),
        cost,
        resetAt: String(donePayload?.resetAt || getPktResetInfo().resetAtIso),
        dateKey: String(donePayload?.dateKey || getPktDateKey()),
        isVisualScene: Boolean(donePayload?.isVisualScene),
        cacheHit: Boolean(donePayload?.cacheHit),
        tokensUsed: typeof donePayload?.tokensUsed === 'number' ? donePayload.tokensUsed : undefined,
        estimatedCostUsd:
          typeof donePayload?.estimatedCostUsd === 'number'
            ? donePayload.estimatedCostUsd
            : undefined,
        timings: {
          ttfbMs,
          ttftMs: resolvedTtft,
          totalMs,
          wordCount,
          model: metaModel,
          depth: metaDepth,
        },
      };
    }

    // Standard JSON fallback path
    const data = await res.json().catch(() => ({}));
    const answerText = String(data.text || '').trim();
    if (!answerText) {
      console.error(`[AI Mentor Client] empty JSON answer requestId=${requestId}`);
      throw new AiMentorApiError(
        'AI is temporarily unavailable, try again',
        502,
        {
          code: 'EMPTY_ANSWER',
          stage: 'upstream_error',
          detail: 'AI endpoint returned JSON with an empty answer.',
        }
      );
    }

    const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const totalMs = Math.round(tEnd - tStart);
    const wordCount = countWordsSimple(answerText);
    const cost = Number(data.cost ?? 0);

    params.onDelta?.(answerText, answerText);

    console.info(
      `[AI Mentor Client] done (json) requestId=${requestId} mentor=${params.mentor} depth=${params.depth} ` +
        `TTFB=${ttfbMs}ms TTFT=${totalMs}ms Total=${totalMs}ms words=${wordCount} cost=${cost}`
    );

    return {
      text: answerText,
      creditsLeft:
        typeof data.creditsLeft === 'number' ? data.creditsLeft : undefined,
      creditsUsed:
        typeof data.creditsUsed === 'number' ? data.creditsUsed : undefined,
      dailyLimit:
        typeof data.dailyLimit === 'number' ? data.dailyLimit : undefined,
      isUnlimited: Boolean(data.isUnlimited),
      cost,
      resetAt: String(data.resetAt || getPktResetInfo().resetAtIso),
      dateKey: String(data.dateKey || getPktDateKey()),
      isVisualScene: Boolean(data.isVisualScene),
      cacheHit: Boolean(data.cacheHit),
      tokensUsed: typeof data.tokensUsed === 'number' ? data.tokensUsed : undefined,
      estimatedCostUsd:
        typeof data.estimatedCostUsd === 'number' ? data.estimatedCostUsd : undefined,
      timings: {
        ttfbMs,
        ttftMs: totalMs,
        totalMs,
        wordCount,
        model: data.model,
        depth: data.depth ?? params.depth,
      },
    };
  } catch (err: any) {
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart
    );
    if (err instanceof AiMentorApiError) {
      console.error(
        `[AI Mentor Client] failed requestId=${requestId} elapsed=${elapsedMs}ms status=${err.status} stage=${err.stage || 'unknown'} code=${err.code || 'NONE'} detail=${err.detail || err.message}`
      );
      throw err;
    }
    if (err?.name === 'AbortError') {
      if (timedOut) {
        console.error(
          `[AI Mentor Client] timeout (${timeoutReason}) requestId=${requestId} elapsed=${elapsedMs}ms`
        );
        throw new AiMentorApiError(
          formatActionableAiErrorMessage('timeout', 408),
          408,
          {
            code: 'CLIENT_TIMEOUT',
            stage: 'timeout',
            detail: `Client ${timeoutReason} timeout after ${elapsedMs}ms waiting for /api/ai.`,
          }
        );
      }
      console.info(`[AI Mentor Client] aborted requestId=${requestId} elapsed=${elapsedMs}ms`);
      throw new AiMentorApiError('Request was cancelled.', 499, { code: 'ABORTED' });
    }
    console.error(
      `[AI Mentor Client] network/unexpected error requestId=${requestId} elapsed=${elapsedMs}ms`,
      err
    );
    throw new AiMentorApiError(
      formatActionableAiErrorMessage('upstream_error', 0),
      0,
      {
        code: 'NETWORK_ERROR',
        stage: 'upstream_error',
        detail: err instanceof Error ? err.message : String(err || 'Network request failed'),
      }
    );
  } finally {
    window.clearTimeout(timeoutId);
    clearInactivityWatchdog();
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// ─── Voice Audio Fallback Transcription (MediaRecorder -> /api/ai) ────────────

export async function transcribeVoiceAudio(params: {
  audioBase64: string;
  mimeType: string;
  lang: string;
}): Promise<string> {
  const token = await getIdTokenWithTimeout(10_000);
  if (!token) {
    throw new AiMentorApiError('Please sign in to use voice input.', 401);
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'transcribe',
        audioBase64: params.audioBase64,
        mimeType: params.mimeType,
        lang: params.lang,
      }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new AiMentorApiError(
        data?.error || `Voice transcription failed (HTTP ${res.status}).`,
        res.status,
        { code: data?.code }
      );
    }
    return String(data?.transcript || '').trim();
  } finally {
    window.clearTimeout(timeout);
  }
}

// ─── Admin Aisha Visual Telemetry Summary (GET /api/ai?adminStats=1) ─────────

export interface AishaAdminStats {
  dateKey: string;
  aishaAnimationsEnabled: boolean;
  totalVisualAnswers: number;
  cacheHits: number;
  textFallbacks: number;
  totalTokens: number;
  estimatedCostUsd: number;
  byDepth: Record<'quick' | 'balanced' | 'deep' | 'max', number>;
  recentEntries?: Array<{
    ts: string;
    depth: string;
    tokens: number;
    costUsd: number;
    cacheHit: boolean;
  }>;
}

export async function fetchAishaAdminStats(): Promise<AishaAdminStats | null> {
  const token = await getIdTokenWithTimeout(10_000);
  if (!token) return null;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('/api/ai?adminStats=1', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data as AishaAdminStats;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

// ─── Attachment Preparation (Resize JPEG <= 1280px, PDF <= 4MB) ──────────────

export interface PreparedAttachment {
  id: string;
  kind: 'photo' | 'pdf';
  name: string;
  mimeType: string;
  base64Data: string;
  previewUrl?: string;
}

export async function prepareImageAttachment(file: File): Promise<PreparedAttachment> {
  const maxPx = AI_COST_RULES.maxImagePx;
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxPx / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable to compress image.');
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.84);
  const base64Data = jpegDataUrl.split(',')[1] || '';

  return {
    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind: 'photo',
    name: file.name || 'Photo.jpg',
    mimeType: 'image/jpeg',
    base64Data,
    previewUrl: jpegDataUrl,
  };
}

export async function preparePdfAttachment(file: File): Promise<PreparedAttachment> {
  if (file.size > AI_COST_RULES.maxPdfBytes) {
    throw new Error('PDF is too large. Maximum size is 4 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });
  const base64Data = dataUrl.split(',')[1] || '';
  return {
    id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind: 'pdf',
    name: file.name || 'Document.pdf',
    mimeType: 'application/pdf',
    base64Data,
  };
}

// ─── Firestore Chat History (users/{uid}/aiChats/{chatId}) ────────────────────

function parseUpdatedAtMs(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val.toMillis === 'function') return val.toMillis();
  if (val && typeof val.seconds === 'number') return val.seconds * 1000;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

export function getCachedAiChats(uid?: string | null): SavedAiChat[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${AI_CHATS_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedAiChats(uid: string, chats: SavedAiChat[]): void {
  try {
    localStorage.setItem(`${AI_CHATS_CACHE_PREFIX}${uid}`, JSON.stringify(chats.slice(0, 60)));
  } catch {
    // Ignore quota errors
  }
}

export async function loadAiChatsFromFirestore(uid: string): Promise<SavedAiChat[]> {
  if (!uid || uid.startsWith('guest_')) return [];
  const q = query(
    collection(db, 'users', uid, 'aiChats'),
    orderBy('updatedAt', 'desc'),
    limit(60)
  );
  const snap = await getDocs(q);
  const list: SavedAiChat[] = snap.docs.map((d) => {
    const data = d.data() as Record<string, any>;
    const rawMessages = Array.isArray(data.messages) ? data.messages : [];
    return {
      id: d.id,
      mentor: Math.max(0, Math.min(AI_MENTORS.length - 1, Number(data.mentor) || 0)) as AiMentorId,
      title: String(data.title || 'New chat').slice(0, 48),
      updatedAt: parseUpdatedAtMs(data.updatedAt),
      messages: rawMessages
        .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
        .map((m) => ({ role: m.role, text: m.text })),
    };
  });
  writeCachedAiChats(uid, list);
  return list;
}

export async function saveAiChatToFirestore(params: {
  uid: string;
  chatId: string;
  mentor: AiMentorId;
  messages: StoredAiMessage[];
}): Promise<SavedAiChat | null> {
  const { uid, chatId, mentor, messages } = params;
  if (!uid || uid.startsWith('guest_')) return null;

  // Persist only real user/model messages (never greetings, errors, or base64 blobs)
  const persistedMessages = messages
    .filter((m) => !m.isGreeting && !m.isError)
    .map((m) => {
      const labelPrefix =
        Array.isArray(m.attachmentLabels) && m.attachmentLabels.length > 0
          ? `${m.attachmentLabels.join(' ')}${m.text.trim() ? '\n' : ''}`
          : '';
      return {
        role: m.role,
        text: `${labelPrefix}${m.text.trim()}`.trim(),
      };
    })
    .filter((m) => m.text.length > 0)
    .slice(-100);

  if (persistedMessages.length === 0) return null;

  const firstUserMsg = persistedMessages.find((m) => m.role === 'user')?.text || 'New chat';
  const title = buildChatTitle(firstUserMsg);
  const nowMs = Date.now();

  const saved: SavedAiChat = {
    id: chatId,
    mentor,
    title,
    updatedAt: nowMs,
    messages: persistedMessages,
  };

  // Update local cache immediately
  const existing = getCachedAiChats(uid).filter((c) => c.id !== chatId);
  writeCachedAiChats(uid, [saved, ...existing]);

  await setDoc(
    doc(db, 'users', uid, 'aiChats', chatId),
    {
      mentor,
      title,
      updatedAt: nowMs,
      messages: persistedMessages,
    },
    { merge: true }
  );

  return saved;
}

export async function deleteAiChatFromFirestore(uid: string, chatId: string): Promise<void> {
  if (!uid || uid.startsWith('guest_')) return;
  const remaining = getCachedAiChats(uid).filter((c) => c.id !== chatId);
  writeCachedAiChats(uid, remaining);
  await deleteDoc(doc(db, 'users', uid, 'aiChats', chatId));
}

export async function deleteAllAiChatsFromFirestore(uid: string): Promise<number> {
  if (!uid || uid.startsWith('guest_')) return 0;
  writeCachedAiChats(uid, []);
  const colRef = query(collection(db, 'users', uid, 'aiChats'), limit(500));
  const snap = await getDocs(colRef);
  let deleted = 0;
  // Firestore batches support up to 500 ops each
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = writeBatch(db);
    const slice = snap.docs.slice(i, i + 450);
    for (const d of slice) {
      batch.delete(d.ref);
      deleted++;
    }
    await batch.commit();
  }
  return deleted;
}

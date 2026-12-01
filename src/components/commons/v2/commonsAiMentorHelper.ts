export const COMMONS_AI_ENDPOINT = '/api/ai/commons-mentor';
export const COMMONS_AI_TIMEOUT_MS = 15_000;
export const COMMONS_AI_MAX_QUERY_LENGTH = 240;
export const COMMONS_AI_ERROR_MESSAGE = 'AI is temporarily unavailable, try again';

export type CommonsAiMentorResult =
  | {
      ok: true;
      mode: 'answer';
      answer: string;
      status: number;
      sentQuestion: string;
    }
  | {
      ok: true;
      mode: 'visual';
      aiChatUrl: string;
      sentQuestion: string;
    }
  | {
      ok: false;
      mode: 'error';
      error: string;
      reason: 'timeout' | 'offline' | 'http_error' | 'empty_response' | 'invalid_json' | 'aborted';
      status?: number;
      stage?: string;
      detail?: string;
      sentQuestion: string;
    };

const VISUAL_OR_DIAGRAM_RE =
  /\b(visual\s+(diagram|animation|simulation|model|explanation)|animated?\s+(diagram|simulation|model|pendulum|wave|motion|circuit|graph|visual)|animation\s+of\b|animate\s+(a|an|the|how)?\b|interactive\s+(simulation|animation|diagram|visual)|make\s+(a|an|me)?\s*(visual|animated|interactive|labeled|labelled|neat)?\s*(diagram|animation|simulation|flowchart|chart|graph|illustration|sketch)|draw\s+(a|an|me|the)?\s*(visual|labeled|labelled|neat)?\s*(diagram|flowchart|circuit|graph|ray|free[- ]?body|structure|figure|sketch)|sketch\s+(a|an|the)?\s*(diagram|graph|circuit|curve|figure)|illustrate\s+(with|using|a|an)?\s*(diagram|visual|animation|figure)|free[- ]?body\s+diagram|ray\s+diagram|circuit\s+diagram|labeled\s+diagram|labelled\s+diagram|flow\s*chart|venn\s+diagram|plot\s+(a|the)?\s*graph)\b/i;

export function isDiagramOrVisualRequest(query: string): boolean {
  const clean = String(query || '').trim();
  if (!clean) return false;
  return VISUAL_OR_DIAGRAM_RE.test(clean);
}

/**
 * Normalizes whitespace and trims overly long search queries to a safe length
 * on a word boundary before sending to the lightweight search-card endpoint.
 */
export function sanitizeCommonsAiQuery(
  rawQuery: string,
  maxLength = COMMONS_AI_MAX_QUERY_LENGTH
): string {
  const normalized = String(rawQuery || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length <= maxLength) return normalized;

  const sliced = normalized.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return trimmed.replace(/[,;:-]+$/, '').trim();
}

/**
 * Formats an AI Mentor answer to a crisp 2–4 line card summary without
 * corrupting inline LaTeX ($...$).
 */
export function formatShortMentorAnswer(rawAnswer: string): string {
  const cleaned = String(rawAnswer || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';

  // Keep at most 4 non-empty lines and ~420 characters so the search card stays compact.
  const lines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  let concise = lines.slice(0, 4).join('\n');

  if (concise.length > 420) {
    // Cut at the last sentence boundary before 420 chars if available and balanced on `$`
    const candidate = concise.slice(0, 420);
    const sentenceEnd = Math.max(
      candidate.lastIndexOf('. '),
      candidate.lastIndexOf('! '),
      candidate.lastIndexOf('? ')
    );
    let cut = sentenceEnd > 140 ? candidate.slice(0, sentenceEnd + 1) : candidate.trimEnd();

    // Avoid leaving an unclosed inline LaTeX delimiter `$`
    const dollarCount = (cut.match(/(?<!\\)\$/g) || []).length;
    if (dollarCount % 2 !== 0) {
      const lastDollar = cut.lastIndexOf('$');
      if (lastDollar > 80) {
        cut = cut.slice(0, lastDollar).trimEnd();
      }
    }
    concise = sentenceEnd > 140 ? cut : `${cut.replace(/[,;:-]+$/, '').trimEnd()}…`;
  }

  return concise;
}

export function buildBoardlyAiChatUrl(
  query: string,
  options?: { visual?: boolean }
): string {
  const params = new URLSearchParams();
  if (options?.visual) {
    params.set('mentor', 'aisha');
  }
  const cleanPrompt = String(query || '').trim().slice(0, 800);
  if (cleanPrompt) {
    params.set('prompt', cleanPrompt);
  }
  const qs = params.toString();
  return qs ? `/dashboard/ai?${qs}` : '/dashboard/ai';
}

export interface RequestCommonsAiMentorParams {
  question: string;
  subject?: string | null;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  logger?: Pick<Console, 'info' | 'warn'>;
}

export async function requestCommonsAiMentorAnswer(
  params: RequestCommonsAiMentorParams
): Promise<CommonsAiMentorResult> {
  const {
    question,
    subject,
    timeoutMs = COMMONS_AI_TIMEOUT_MS,
    signal,
    fetchImpl = typeof fetch !== 'undefined' ? fetch : undefined,
    logger = console,
  } = params;

  const trimmedRaw = String(question || '').trim();
  if (!trimmedRaw) {
    return {
      ok: false,
      mode: 'error',
      error: COMMONS_AI_ERROR_MESSAGE,
      reason: 'empty_response',
      sentQuestion: '',
    };
  }

  if (isDiagramOrVisualRequest(trimmedRaw)) {
    const aiChatUrl = buildBoardlyAiChatUrl(trimmedRaw, { visual: true });
    logger.info('[Commons AI Mentor] visual/diagram query routed to AI chat', {
      queryLength: trimmedRaw.length,
      aiChatUrl,
    });
    return {
      ok: true,
      mode: 'visual',
      aiChatUrl,
      sentQuestion: trimmedRaw,
    };
  }

  const sentQuestion = sanitizeCommonsAiQuery(trimmedRaw);
  const resolvedSubject = String(subject || '').trim() || 'General';

  if (!fetchImpl) {
    logger.warn('[Commons AI Mentor] fetch unavailable');
    return {
      ok: false,
      mode: 'error',
      error: COMMONS_AI_ERROR_MESSAGE,
      reason: 'offline',
      sentQuestion,
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      return {
        ok: false,
        mode: 'error',
        error: COMMONS_AI_ERROR_MESSAGE,
        reason: 'aborted',
        sentQuestion,
      };
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  logger.info('[Commons AI Mentor] request', {
    endpoint: COMMONS_AI_ENDPOINT,
    subject: resolvedSubject,
    questionLength: sentQuestion.length,
    trimmed: sentQuestion.length < trimmedRaw.length,
  });

  try {
    const response = await fetchImpl(COMMONS_AI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        question: sentQuestion,
        subject: resolvedSubject,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    const rawAnswer =
      parsed && typeof parsed === 'object'
        ? String(parsed.answer ?? parsed.reply ?? parsed.text ?? '').trim()
        : '';

    logger.info('[Commons AI Mentor] response', {
      status: response.status,
      ok: response.ok,
      hasJson: Boolean(parsed),
      answerLength: rawAnswer.length,
      error: parsed && typeof parsed.error === 'string' ? parsed.error : undefined,
    });

    if (!response.ok) {
      const stage =
        parsed && typeof parsed.stage === 'string' && parsed.stage.trim()
          ? parsed.stage.trim()
          : response.status === 429
            ? 'quota'
            : response.status === 504
              ? 'timeout'
              : 'upstream_error';
      const detail =
        (parsed && typeof parsed.detail === 'string' && parsed.detail.trim()) ||
        (parsed && typeof parsed.error === 'string' && parsed.error.trim()) ||
        `HTTP ${response.status}`;
      return {
        ok: false,
        mode: 'error',
        error: COMMONS_AI_ERROR_MESSAGE,
        reason: 'http_error',
        status: response.status,
        stage,
        detail,
        sentQuestion,
      };
    }

    if (!parsed) {
      return {
        ok: false,
        mode: 'error',
        error: COMMONS_AI_ERROR_MESSAGE,
        reason: 'invalid_json',
        status: response.status,
        stage: 'upstream_error',
        detail: 'Commons AI endpoint returned non-JSON response.',
        sentQuestion,
      };
    }

    const conciseAnswer = formatShortMentorAnswer(rawAnswer);
    if (!conciseAnswer) {
      return {
        ok: false,
        mode: 'error',
        error: COMMONS_AI_ERROR_MESSAGE,
        reason: 'empty_response',
        status: response.status,
        stage: 'upstream_error',
        detail: 'Commons AI endpoint returned an empty answer.',
        sentQuestion,
      };
    }

    return {
      ok: true,
      mode: 'answer',
      answer: conciseAnswer,
      status: response.status,
      sentQuestion,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const reason = timedOut ? 'timeout' : isAbort ? 'aborted' : 'offline';
    const errMessage = err instanceof Error ? err.message : String(err);
    logger.warn('[Commons AI Mentor] request failed', {
      reason,
      message: errMessage,
    });
    return {
      ok: false,
      mode: 'error',
      error: COMMONS_AI_ERROR_MESSAGE,
      reason,
      stage: timedOut ? 'timeout' : 'upstream_error',
      detail: timedOut ? `Request timed out after ${timeoutMs}ms.` : errMessage,
      sentQuestion,
    };
  } finally {
    clearTimeout(timerId);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

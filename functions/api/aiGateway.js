/**
 * Unified Server-Side AI Gateway for Boardly
 *
 * Single server-side upstream layer shared by:
 * - /api/ai (Boardly AI Mentors: Noor, Zain, Sehar, Hamza, Mahnoor, Aisha + voice transcription)
 * - /api/ai/commons-mentor (Community Search AI Mentor card & Post View AI Mentor)
 * - /api/ai-tutor (Legacy tutor endpoint)
 *
 * Guarantees:
 * 1. API keys stay strictly server-side (never exposed to browser code, responses, or logs).
 * 2. Single configured model source of truth (ai-config.json DEFAULT_MODEL, overridable via GEMINI_MODEL).
 * 3. Supports a pinned supported-region proxy (GEMINI_PROXY_BASE_URL, e.g. US/EU Cloudflare/Firebase proxy)
 *    plus Cloudflare Smart Placement ([placement] mode = "smart" in wrangler.toml).
 * 4. Automatic 1x fallback on HTTP 400/403 "User location is not supported" (or upstream outage):
 *    - Retries once through GEMINI_BACKUP_PROXY_URL (different region proxy), and/or
 *    - Retries once through OpenRouter (OPENROUTER_API_KEY) normalized to Gemini response/SSE shape.
 * 5. Structured diagnostics: every error classifies into one of:
 *    missing_key | auth | model_not_found | region_blocked | quota | timeout | bad_request | upstream_error
 *    with a key-scrubbed provider detail string and console.error logging for Cloudflare real-time logs.
 */

import aiConfig from '../../ai-config.json';

export const FRIENDLY_AI_UNAVAILABLE_MESSAGE = 'AI Mentor is busy, please retry';

export const AI_ERROR_STAGES = Object.freeze([
  'missing_key',
  'auth',
  'model_not_found',
  'region_blocked',
  'quota',
  'timeout',
  'bad_request',
  'upstream_error',
]);

export const DEFAULT_CONFIGURED_AI_MODEL =
  String(aiConfig?.DEFAULT_MODEL || 'gemini-4-hydrogen')
    .trim()
    .replace(/^models\//i, '') || 'gemini-4-hydrogen';
export const DEFAULT_CONFIGURED_FAST_MODEL =
  String(aiConfig?.FAST_MODEL || 'gemini-3.1-flash-lite')
    .trim()
    .replace(/^models\//i, '') || 'gemini-3.1-flash-lite';

const DEFAULT_GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
const DEFAULT_OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash';

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)$/i;

export function resolveConfiguredAiModel(env) {
  const fromEnv = String(env?.GEMINI_MODEL || '').trim().replace(/^models\//i, '');
  return fromEnv || DEFAULT_CONFIGURED_AI_MODEL;
}

export function resolveConfiguredFallbackModels(env) {
  const primary = resolveConfiguredAiModel(env);
  const envFallback = String(env?.GEMINI_FALLBACK_MODEL || '').trim().replace(/^models\//i, '');
  const cfgList = Array.isArray(aiConfig?.FALLBACK_MODELS) ? aiConfig.FALLBACK_MODELS : [];
  return Array.from(
    new Set(
      [primary, envFallback, aiConfig?.FALLBACK_MODEL, DEFAULT_CONFIGURED_FAST_MODEL, ...cfgList]
        .map((m) => String(m || '').trim().replace(/^models\//i, ''))
        .filter(Boolean)
    )
  );
}

export function resolveGeminiApiKey(env) {
  const direct = String(env?.GEMINI_API_KEY || env?.GOOGLE_API_KEY || '').trim();
  if (direct) return direct;
  const pool = String(env?.GEMINI_API_KEYS || '').trim();
  if (pool) {
    const first = pool
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .find(Boolean);
    if (first) return first;
  }
  return '';
}

export function resolveOpenRouterConfig(env) {
  const apiKey = String(env?.OPENROUTER_API_KEY || '').trim();
  const model =
    String(env?.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL).trim() || DEFAULT_OPENROUTER_MODEL;
  return { apiKey, model };
}

/**
 * Validates that a configured proxy base URL is an external HTTPS endpoint
 * (blocks non-HTTPS and private/loopback/metadata IP ranges).
 */
export function validateSafeProxyBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || PRIVATE_HOST_RE.test(parsed.hostname)) return '';
    if (parsed.hostname.endsWith('.local') || parsed.hostname.endsWith('.internal')) return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function hasAnyAiProviderKey(env) {
  return Boolean(
    resolveGeminiApiKey(env) ||
      validateSafeProxyBaseUrl(env?.GEMINI_PROXY_BASE_URL) ||
      validateSafeProxyBaseUrl(env?.GEMINI_BACKUP_PROXY_URL) ||
      resolveOpenRouterConfig(env).apiKey
  );
}

/**
 * Strips any API key, bearer token, proxy secret, or query-string key from error strings
 * so secrets can NEVER leak into API responses, UI details, or Cloudflare logs.
 */
export function sanitizeAiErrorDetail(rawText, env = null, maxLen = 280) {
  let out = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!out) return '';

  const secretValues = [];
  if (env && typeof env === 'object') {
    for (const k of [
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'OPENROUTER_API_KEY',
      'AI_PROXY_SECRET',
      'FIREBASE_SERVICE_ACCOUNT',
      'GOOGLE_SERVICE_ACCOUNT_KEY',
    ]) {
      const val = String(env[k] || '').trim();
      if (val && val.length >= 6) secretValues.push(val);
    }
    const pool = String(env.GEMINI_API_KEYS || '').trim();
    if (pool) {
      for (const item of pool.split(/[\n,]+/)) {
        const val = item.trim();
        if (val && val.length >= 6) secretValues.push(val);
      }
    }
  }

  for (const secret of secretValues) {
    out = out.split(secret).join('[REDACTED]');
  }

  out = out
    .replace(/\bAIza[0-9A-Za-z\-_]{16,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-or-v1-[0-9A-Za-z\-_]{16,}\b/g, '[REDACTED_KEY]')
    .replace(/\bsk-[0-9A-Za-z\-_]{16,}\b/g, '[REDACTED_KEY]')
    .replace(/([?&](?:key|api_key|apikey|token)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1[REDACTED]')
    .replace(/\b(x-goog-api-key|x-ai-proxy-secret|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');

  return out.slice(0, maxLen).trim();
}

/**
 * Detects Google Gemini geo-restriction errors such as:
 * HTTP 400: "User location is not supported for the API use."
 */
export function isLocationNotSupportedError(status, bodyText) {
  const numericStatus = Number(status) || 0;
  if (numericStatus !== 400 && numericStatus !== 403) return false;
  const lower = String(bodyText || '').toLowerCase();
  return (
    lower.includes('user location is not supported') ||
    lower.includes('location is not supported') ||
    lower.includes('not available in your country') ||
    lower.includes('unsupported region') ||
    (lower.includes('failed_precondition') && (lower.includes('location') || lower.includes('region')))
  );
}

export function extractUpstreamErrorMessage(bodyText) {
  const raw = String(bodyText || '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    const msg =
      parsed?.error?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : '') ||
      parsed?.message ||
      '';
    return String(msg || '').trim();
  } catch {
    return raw.slice(0, 260);
  }
}

/**
 * Maps any upstream / configuration / timeout failure into the strict stage taxonomy:
 *   missing_key | auth | model_not_found | region_blocked | quota | timeout | bad_request | upstream_error
 */
export function classifyAiError({
  status = 0,
  errorBody = '',
  timedOut = false,
  missingKey = false,
  locationBlocked = false,
  model = '',
  env = null,
} = {}) {
  const numericStatus = Number(status) || 0;
  const extracted = extractUpstreamErrorMessage(errorBody);
  const rawMessage = extracted || String(errorBody || '').trim();
  const safeDetail = sanitizeAiErrorDetail(rawMessage, env);
  const lower = rawMessage.toLowerCase();

  if (missingKey) {
    return {
      stage: 'missing_key',
      code: 'MISSING_GEMINI_API_KEY',
      httpStatus: 503,
      detail:
        safeDetail ||
        'GEMINI_API_KEY is not configured in Cloudflare Secrets (Settings -> Variables and Secrets).',
    };
  }

  if (
    timedOut ||
    numericStatus === 504 ||
    numericStatus === 408 ||
    lower.includes('aborted') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return {
      stage: 'timeout',
      code: 'UPSTREAM_TIMEOUT',
      httpStatus: 504,
      detail: safeDetail || `Upstream AI request timed out${model ? ` (model=${model})` : ''}.`,
    };
  }

  if (locationBlocked || isLocationNotSupportedError(numericStatus, errorBody)) {
    return {
      stage: 'region_blocked',
      code: 'REGION_UNSUPPORTED',
      httpStatus: 503,
      detail: safeDetail || 'User location is not supported for the API use.',
    };
  }

  if (
    numericStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return {
      stage: 'quota',
      code: 'RATE_LIMITED',
      httpStatus: 429,
      detail: safeDetail || 'AI provider quota or rate limit exceeded.',
    };
  }

  const isModelNotFound =
    numericStatus === 404 ||
    ((lower.includes('model') || lower.includes('models/')) &&
      (lower.includes('not found') ||
        lower.includes('not supported for generatecontent') ||
        lower.includes('is no longer available') ||
        lower.includes('has been retired') ||
        lower.includes('deprecated')));

  if (isModelNotFound) {
    return {
      stage: 'model_not_found',
      code: 'MODEL_NOT_FOUND',
      httpStatus: 502,
      detail:
        safeDetail ||
        `Configured model${model ? ` "${model}"` : ''} was not found or is unsupported by the provider.`,
    };
  }

  const isAuthError =
    numericStatus === 401 ||
    numericStatus === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized');

  if (isAuthError) {
    return {
      stage: 'auth',
      code: 'UPSTREAM_AUTH_ERROR',
      httpStatus: 502,
      detail: safeDetail || `AI provider rejected credentials (HTTP ${numericStatus || 401}).`,
    };
  }

  if (numericStatus === 400 || lower.includes('invalid_argument') || lower.includes('bad request')) {
    return {
      stage: 'bad_request',
      code: 'UPSTREAM_BAD_REQUEST',
      httpStatus: 400,
      detail: safeDetail || 'AI provider rejected the request payload (HTTP 400).',
    };
  }

  return {
    stage: 'upstream_error',
    code: 'UPSTREAM_UNAVAILABLE',
    httpStatus: 502,
    detail:
      safeDetail ||
      `AI provider request failed (HTTP ${numericStatus || 502}${model ? `, model=${model}` : ''}).`,
  };
}

export function buildAiFailurePayload({
  stage = 'upstream_error',
  code = 'UPSTREAM_UNAVAILABLE',
  detail = '',
  friendlyMessage = FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  env = null,
  extra = {},
} = {}) {
  const safeStage = AI_ERROR_STAGES.includes(stage) ? stage : 'upstream_error';
  const safeDetail = sanitizeAiErrorDetail(detail, env) || `AI failure at stage=${safeStage}`;
  return {
    ok: false,
    error: friendlyMessage,
    code,
    stage: safeStage,
    detail: safeDetail,
    ...extra,
  };
}

const DEFAULT_RETRY_DELAYS_MS = Object.freeze([1000, 3000]);
const RETRYABLE_UPSTREAM_STATUSES = new Set([429, 500, 503]);

function sleepMs(ms) {
  const wait = Math.max(0, Number(ms) || 0);
  if (wait <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, wait));
}

async function fetchWithAbortTimeout(url, options, timeoutMs, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalizes Gemini payload for model-specific constraints:
 * - Gemini 4 models disallow temperature, topP, topK, candidateCount, thinkingBudget, and MINIMAL/NONE thinkingLevel.
 * - Non-Gemini-4 models strip invalid NONE/OFF thinkingLevel.
 */
function sanitizeGeminiPayloadForModel(geminiPayload, modelName) {
  if (!geminiPayload || typeof geminiPayload !== 'object') return geminiPayload;
  if (!geminiPayload.generationConfig || typeof geminiPayload.generationConfig !== 'object') {
    return geminiPayload;
  }
  const lower = String(modelName || '').toLowerCase();
  const isGemini4 = /^gemini-4-/i.test(lower);
  const genCfg = { ...geminiPayload.generationConfig };

  if (genCfg.thinkingConfig && typeof genCfg.thinkingConfig === 'object') {
    const tc = { ...genCfg.thinkingConfig };
    if (isGemini4) {
      delete tc.thinkingBudget;
    }
    const lvl = String(tc.thinkingLevel || '').toUpperCase();
    if (isGemini4) {
      // Gemini 4 defaults to HIGH thinking when thinkingConfig is deleted;
      // coerce NONE/OFF/MINIMAL to LOW so latency stays fast instead of jumping to HIGH.
      if (lvl === 'NONE' || lvl === 'OFF' || lvl === 'MINIMAL') {
        tc.thinkingLevel = 'LOW';
      }
      genCfg.thinkingConfig = tc;
    } else if (lvl === 'NONE' || lvl === 'OFF') {
      if (lower.includes('flash-lite')) {
        tc.thinkingLevel = 'MINIMAL';
        genCfg.thinkingConfig = tc;
      } else {
        delete genCfg.thinkingConfig;
      }
    } else {
      genCfg.thinkingConfig = tc;
    }
  }

  if (isGemini4) {
    delete genCfg.temperature;
    delete genCfg.topP;
    delete genCfg.topK;
    delete genCfg.candidateCount;
  }
  return { ...geminiPayload, generationConfig: genCfg };
}

/**
 * Converts a Gemini generateContent payload ({ systemInstruction, contents, generationConfig })
 * into OpenAI/OpenRouter chat completion messages so backup provider failover is transparent.
 */
export function convertGeminiPayloadToOpenRouterMessages(geminiPayload) {
  const messages = [];

  const sysParts =
    geminiPayload?.systemInstruction?.parts ||
    geminiPayload?.system_instruction?.parts ||
    [];
  const sysText = sysParts
    .filter((p) => p && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
  if (sysText) {
    messages.push({ role: 'system', content: sysText });
  }

  const contents = Array.isArray(geminiPayload?.contents) ? geminiPayload.contents : [];
  for (const turn of contents) {
    const role = turn?.role === 'model' ? 'assistant' : 'user';
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    const contentBlocks = [];
    for (const part of parts) {
      if (part && typeof part.text === 'string' && part.text.trim()) {
        contentBlocks.push({ type: 'text', text: part.text });
      } else if (part?.inlineData?.data && part?.inlineData?.mimeType?.startsWith('image/')) {
        contentBlocks.push({
          type: 'image_url',
          image_url: {
            url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          },
        });
      }
    }
    if (contentBlocks.length === 1 && contentBlocks[0].type === 'text') {
      messages.push({ role, content: contentBlocks[0].text });
    } else if (contentBlocks.length > 0) {
      messages.push({ role, content: contentBlocks });
    }
  }

  return messages;
}

/**
 * Wraps plain text from OpenRouter into a Gemini-compatible Response (either JSON or SSE stream)
 * so existing streaming and structured-JSON parsers in ai.js work without modification.
 */
export function wrapTextAsGeminiResponse(text, { stream = false, usage = null } = {}) {
  const payload = {
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ text: String(text || '') }],
        },
        finishReason: 'STOP',
      },
    ],
    usageMetadata: {
      promptTokenCount: Number(usage?.prompt_tokens || 0),
      candidatesTokenCount: Number(usage?.completion_tokens || 0),
      totalTokenCount: Number(usage?.total_tokens || 0),
    },
  };

  if (stream) {
    const sseBody = `data: ${JSON.stringify(payload)}\n\n`;
    return new Response(sseBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
      },
    });
  }

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function buildGeminiTargetUrl(baseUrl, modelName, stream) {
  const safeModel = encodeURIComponent(
    String(modelName || DEFAULT_CONFIGURED_AI_MODEL).trim().replace(/^models\//i, '')
  );
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return `${baseUrl}/v1beta/models/${safeModel}:${action}`;
}

function buildGeminiHeaders(apiKey, proxySecret, isProxy) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'aistudio-build',
  };
  if (apiKey) {
    headers['x-goog-api-key'] = apiKey;
  }
  if (isProxy && proxySecret) {
    headers['x-ai-proxy-secret'] = proxySecret;
  }
  return headers;
}

async function invokeOpenRouterBackup({
  env,
  geminiPayload,
  stream,
  timeoutMs,
  fetchImpl,
  requestId,
  logger,
}) {
  const { apiKey, model } = resolveOpenRouterConfig(env);
  if (!apiKey) {
    return { attempted: false, ok: false };
  }

  const messages = convertGeminiPayloadToOpenRouterMessages(geminiPayload);
  if (messages.length === 0) {
    return { attempted: false, ok: false };
  }

  const genCfg = geminiPayload?.generationConfig || {};
  const openRouterBody = {
    model,
    messages,
    temperature: typeof genCfg.temperature === 'number' ? genCfg.temperature : 0.3,
    max_tokens: Number(genCfg.maxOutputTokens) || 1024,
  };
  if (genCfg.responseMimeType === 'application/json') {
    openRouterBody.response_format = { type: 'json_object' };
  }

  const siteUrl = String(env?.ALLOWED_ORIGIN || 'https://boardly.cfd').trim();

  try {
    const res = await fetchWithAbortTimeout(
      DEFAULT_OPENROUTER_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': siteUrl,
          'X-Title': 'Boardly AI Mentor',
        },
        body: JSON.stringify(openRouterBody),
      },
      timeoutMs,
      fetchImpl
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const safeDetail = sanitizeAiErrorDetail(extractUpstreamErrorMessage(errBody) || errBody, env);
      logger.error(
        `[AI Gateway] OpenRouter backup failed requestId=${requestId} model=${model} status=${res.status} detail=${safeDetail}`
      );
      return { attempted: true, ok: false, status: res.status, errorBody: errBody, detail: safeDetail };
    }

    const data = await res.json().catch(() => ({}));
    const rawContent = data?.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent
          .filter((c) => c && typeof c.text === 'string')
          .map((c) => c.text)
          .join('')
          .trim()
      : String(rawContent || '').trim();

    if (!text) {
      logger.error(`[AI Gateway] OpenRouter backup returned empty text requestId=${requestId} model=${model}`);
      return {
        attempted: true,
        ok: false,
        status: 502,
        errorBody: 'Empty OpenRouter response',
        detail: 'Empty OpenRouter response',
      };
    }

    logger.info(`[AI Gateway] OpenRouter backup succeeded requestId=${requestId} model=${model}`);
    return {
      attempted: true,
      ok: true,
      response: wrapTextAsGeminiResponse(text, { stream, usage: data?.usage || null }),
      provider: 'openrouter',
      route: 'openrouter-backup',
      model,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    const safeDetail = sanitizeAiErrorDetail(err?.message || String(err), env);
    logger.error(
      `[AI Gateway] OpenRouter backup exception requestId=${requestId} timeout=${isTimeout} detail=${safeDetail}`
    );
    return {
      attempted: true,
      ok: false,
      status: isTimeout ? 504 : 502,
      timedOut: isTimeout,
      errorBody: safeDetail,
      detail: safeDetail,
    };
  }
}

/**
 * Single server-side upstream dispatcher with:
 * - Pinned primary region proxy (if GEMINI_PROXY_BASE_URL is configured) or direct Gemini
 * - Automatic 1x backup retry on HTTP 400/403 "User location is not supported" (or provider failure):
 *   1) GEMINI_BACKUP_PROXY_URL (different supported region proxy)
 *   2) OpenRouter backup provider (if OPENROUTER_API_KEY is configured)
 * - Structured failure classification ({ ok: false, code, stage, detail, status, ... })
 */
export async function callAiUpstream({
  env,
  model,
  geminiPayload,
  stream = false,
  timeoutMs = 20_000,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  requestId = '',
  cfColo = '',
  fetchImpl = fetch,
  logger = console,
}) {
  const resolvedModel = String(model || resolveConfiguredAiModel(env)).trim() || DEFAULT_CONFIGURED_AI_MODEL;
  const apiKey = resolveGeminiApiKey(env);
  const proxySecret = String(env?.AI_PROXY_SECRET || '').trim();
  const primaryProxyBase = validateSafeProxyBaseUrl(env?.GEMINI_PROXY_BASE_URL);
  const backupProxyBase = validateSafeProxyBaseUrl(env?.GEMINI_BACKUP_PROXY_URL);
  const openRouterCfg = resolveOpenRouterConfig(env);

  const primaryIsProxy = Boolean(primaryProxyBase);
  const primaryBase = primaryProxyBase || DEFAULT_GEMINI_ORIGIN;
  const primaryRoute = primaryIsProxy ? 'pinned-proxy' : 'direct-gemini';
  const normalizedPayload = sanitizeGeminiPayloadForModel(geminiPayload, resolvedModel);
  const delays = Array.isArray(retryDelaysMs) ? retryDelaysMs.slice(0, 2) : DEFAULT_RETRY_DELAYS_MS;
  const maxPrimaryAttempts = 1 + delays.length;

  // Fast-fail if no provider credentials or proxy are configured at all
  if (!apiKey && !primaryIsProxy && !backupProxyBase && !openRouterCfg.apiKey) {
    const classified = classifyAiError({ missingKey: true, model: resolvedModel, env });
    logger.error(
      `[AI Gateway] stage=${classified.stage} code=${classified.code} requestId=${requestId} colo=${cfColo || 'unknown'} model=${resolvedModel} detail=${classified.detail}`
    );
    return {
      ok: false,
      response: null,
      status: classified.httpStatus,
      code: classified.code,
      stage: classified.stage,
      detail: classified.detail,
      errorBody: classified.detail,
      upstreamMessage: classified.detail,
      locationBlocked: false,
      timedOut: false,
      provider: 'gemini',
      route: primaryRoute,
      model: resolvedModel,
    };
  }

  let lastStatus = 0;
  let lastErrorBody = '';
  let lastResponse = null;
  let locationBlocked = false;
  let timedOut = false;
  let primaryClassified = null;

  // 1. Primary Gemini route (pinned proxy if configured, else Google endpoint)
  // Retries up to 2 times on HTTP 429, 500, and 503 (waiting 1s, then 3s) with a fresh 20s timeout per attempt.
  if (apiKey || primaryIsProxy) {
    const primaryUrl = buildGeminiTargetUrl(primaryBase, resolvedModel, stream);
    const headers = buildGeminiHeaders(apiKey, proxySecret, primaryIsProxy);
    const bodyJson = JSON.stringify(normalizedPayload);

    for (let attemptIdx = 0; attemptIdx < maxPrimaryAttempts; attemptIdx++) {
      timedOut = false;
      try {
        const res = await fetchWithAbortTimeout(
          primaryUrl,
          {
            method: 'POST',
            headers,
            body: bodyJson,
          },
          timeoutMs,
          fetchImpl
        );

        if (res.ok) {
          return {
            ok: true,
            response: res,
            status: res.status,
            provider: 'gemini',
            route: primaryRoute,
            model: resolvedModel,
            locationBlocked: false,
            recoveredFromLocationError: false,
          };
        }

        lastStatus = res.status;
        lastErrorBody = await res.text().catch(() => '');
        lastResponse = res;
        locationBlocked = isLocationNotSupportedError(res.status, lastErrorBody);
        primaryClassified = classifyAiError({
          status: lastStatus,
          errorBody: lastErrorBody,
          timedOut: false,
          locationBlocked,
          model: resolvedModel,
          env,
        });

        logger.error(
          `[AI Gateway] primary failed attempt=${attemptIdx + 1}/${maxPrimaryAttempts} stage=${primaryClassified.stage} code=${primaryClassified.code} ` +
            `requestId=${requestId} route=${primaryRoute} colo=${cfColo || 'unknown'} ` +
            `model=${resolvedModel} status=${res.status} locationBlocked=${locationBlocked} detail=${primaryClassified.detail}`
        );
        if (primaryClassified.stage === 'model_not_found') {
          logger.error(
            `[AI Gateway] [model_not_found] Gemini model "${resolvedModel}" is unavailable or not found (HTTP ${res.status}). Update GEMINI_MODEL env var. detail=${primaryClassified.detail}`
          );
        }

        if (
          !locationBlocked &&
          RETRYABLE_UPSTREAM_STATUSES.has(res.status) &&
          attemptIdx < maxPrimaryAttempts - 1
        ) {
          const waitMs = delays[attemptIdx] ?? 1000;
          logger.warn(
            `[AI Gateway] retrying transient HTTP ${res.status} after ${waitMs}ms requestId=${requestId} model=${resolvedModel} nextAttempt=${attemptIdx + 2}/${maxPrimaryAttempts}`
          );
          await sleepMs(waitMs);
          continue;
        }
        break;
      } catch (err) {
        timedOut = err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''));
        lastStatus = timedOut ? 504 : 502;
        lastErrorBody = timedOut
          ? `Upstream AI request timed out after ${timeoutMs}ms (model=${resolvedModel}, route=${primaryRoute}).`
          : err?.message || String(err);
        primaryClassified = classifyAiError({
          status: lastStatus,
          errorBody: lastErrorBody,
          timedOut,
          locationBlocked: false,
          model: resolvedModel,
          env,
        });
        logger.error(
          `[AI Gateway] primary exception attempt=${attemptIdx + 1}/${maxPrimaryAttempts} stage=${primaryClassified.stage} code=${primaryClassified.code} ` +
            `requestId=${requestId} route=${primaryRoute} colo=${cfColo || 'unknown'} ` +
            `model=${resolvedModel} timeout=${timedOut} timeoutMs=${timeoutMs} detail=${primaryClassified.detail}`
        );
        break;
      }
    }
  } else {
    lastStatus = 503;
    lastErrorBody = 'GEMINI_API_KEY is not configured.';
    primaryClassified = classifyAiError({ missingKey: true, model: resolvedModel, env });
  }

  // Determine whether we should try a backup region/provider:
  // Always retry ONCE on HTTP 400/403 location-not-supported, OR when primary had no key/network/429/5xx/timeout failure.
  const shouldTryBackup =
    locationBlocked ||
    !apiKey ||
    timedOut ||
    lastStatus === 0 ||
    lastStatus === 404 ||
    lastStatus === 429 ||
    lastStatus >= 500;

  let backupFailureNote = '';

  if (shouldTryBackup) {
    // 2. Backup Region Proxy (1x retry to a different pinned region, e.g. Firebase us-central1 / EU worker)
    if (backupProxyBase && backupProxyBase !== primaryBase) {
      const backupUrl = buildGeminiTargetUrl(backupProxyBase, resolvedModel, stream);
      logger.info(
        `[AI Gateway] retrying via backup region proxy requestId=${requestId} model=${resolvedModel} locationBlocked=${locationBlocked}`
      );
      try {
        const backupRes = await fetchWithAbortTimeout(
          backupUrl,
          {
            method: 'POST',
            headers: buildGeminiHeaders(apiKey, proxySecret, true),
            body: JSON.stringify(normalizedPayload),
          },
          Math.min(timeoutMs, 25_000),
          fetchImpl
        );

        if (backupRes.ok) {
          logger.info(
            `[AI Gateway] backup region proxy succeeded requestId=${requestId} model=${resolvedModel}`
          );
          return {
            ok: true,
            response: backupRes,
            status: backupRes.status,
            provider: 'gemini',
            route: 'backup-region-proxy',
            model: resolvedModel,
            locationBlocked: false,
            recoveredFromLocationError: locationBlocked,
          };
        }

        const backupErrBody = await backupRes.text().catch(() => '');
        const backupSafe = sanitizeAiErrorDetail(
          extractUpstreamErrorMessage(backupErrBody) || backupErrBody,
          env,
          140
        );
        logger.error(
          `[AI Gateway] backup region proxy failed requestId=${requestId} status=${backupRes.status} detail=${backupSafe}`
        );
        backupFailureNote = `backup-region-proxy HTTP ${backupRes.status}: ${backupSafe}`;
        if (!locationBlocked) {
          lastStatus = backupRes.status;
          lastErrorBody = backupErrBody || lastErrorBody;
          lastResponse = backupRes;
        }
        locationBlocked = locationBlocked || isLocationNotSupportedError(backupRes.status, backupErrBody);
      } catch (err) {
        const backupSafe = sanitizeAiErrorDetail(err?.message || String(err), env, 140);
        backupFailureNote = `backup-region-proxy error: ${backupSafe}`;
        logger.error(
          `[AI Gateway] backup region proxy exception requestId=${requestId} detail=${backupSafe}`
        );
      }
    }

    // 3. OpenRouter backup provider (1x retry if OPENROUTER_API_KEY is configured)
    if (openRouterCfg.apiKey) {
      logger.info(
        `[AI Gateway] retrying via OpenRouter backup requestId=${requestId} model=${openRouterCfg.model} locationBlocked=${locationBlocked}`
      );
      const orResult = await invokeOpenRouterBackup({
        env,
        geminiPayload: normalizedPayload,
        stream,
        timeoutMs: Math.min(timeoutMs, 25_000),
        fetchImpl,
        requestId,
        logger,
      });
      if (orResult.ok && orResult.response) {
        return {
          ok: true,
          response: orResult.response,
          status: 200,
          provider: 'openrouter',
          route: 'openrouter-backup',
          model: orResult.model,
          locationBlocked: false,
          recoveredFromLocationError: locationBlocked,
        };
      }
      if (orResult.attempted) {
        backupFailureNote = `openrouter-backup HTTP ${orResult.status || 502}: ${orResult.detail || 'failed'}`;
        if (!apiKey && !primaryIsProxy) {
          lastStatus = orResult.status || 502;
          lastErrorBody = orResult.errorBody || orResult.detail || lastErrorBody;
          timedOut = Boolean(orResult.timedOut);
          primaryClassified = classifyAiError({
            status: lastStatus,
            errorBody: lastErrorBody,
            timedOut,
            locationBlocked: false,
            model: openRouterCfg.model,
            env,
          });
        }
      }
    }
  }

  const finalClassified =
    primaryClassified ||
    classifyAiError({
      status: lastStatus || 502,
      errorBody: lastErrorBody,
      timedOut,
      locationBlocked,
      model: resolvedModel,
      env,
    });

  const combinedDetail = backupFailureNote
    ? sanitizeAiErrorDetail(`${finalClassified.detail} (${backupFailureNote})`, env)
    : finalClassified.detail;

  return {
    ok: false,
    response: lastResponse,
    status: lastStatus || finalClassified.httpStatus,
    code: finalClassified.code,
    stage: finalClassified.stage,
    detail: combinedDetail,
    errorBody: lastErrorBody,
    upstreamMessage: combinedDetail,
    locationBlocked,
    timedOut,
    provider: 'gemini',
    route: primaryRoute,
    model: resolvedModel,
  };
}

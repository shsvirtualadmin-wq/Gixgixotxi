/**
 * Unified Server-Side AI Gateway for Boardly
 *
 * Single server-side upstream layer shared by:
 * - /api/ai (Boardly AI Mentors: Noor, Aisha, Hamza, Bilal, Sana, Tariq + voice transcription)
 * - /api/ai/commons-mentor (Community Search AI Mentor card & Post View AI Mentor)
 * - /api/ai-tutor (Legacy tutor endpoint)
 *
 * Guarantees:
 * 1. API keys stay strictly server-side (never exposed to browser code).
 * 2. Supports a pinned supported-region proxy (GEMINI_PROXY_BASE_URL, e.g. US/EU Cloudflare/Firebase proxy)
 *    plus Cloudflare Smart Placement ([placement] mode = "smart" in wrangler.toml).
 * 3. Automatic 1x fallback on HTTP 400/403 "User location is not supported" (or upstream outage):
 *    - Retries once through GEMINI_BACKUP_PROXY_URL (different region proxy), and/or
 *    - Retries once through OpenRouter (OPENROUTER_API_KEY) normalized to Gemini response/SSE shape.
 * 4. Keeps user-facing errors friendly ("AI is temporarily unavailable, try again") while logging
 *    real upstream diagnostics on the server (and optionally for verified admins).
 */

export const FRIENDLY_AI_UNAVAILABLE_MESSAGE = 'AI is temporarily unavailable, try again';

const DEFAULT_GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
const DEFAULT_OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash';

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)$/i;

export function resolveGeminiApiKey(env) {
  const direct = String(env?.GEMINI_API_KEY || '').trim();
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
  const model = String(env?.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL).trim() || DEFAULT_OPENROUTER_MODEL;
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
    return raw.slice(0, 240);
  }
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
  const safeModel = encodeURIComponent(String(modelName || 'gemini-2.5-flash').trim());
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
      logger.error(
        `[AI Gateway] OpenRouter backup failed requestId=${requestId} model=${model} status=${res.status} body=${errBody.slice(0, 200)}`
      );
      return { attempted: true, ok: false, status: res.status, errorBody: errBody };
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
      return { attempted: true, ok: false, status: 502, errorBody: 'Empty OpenRouter response' };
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
    logger.error(
      `[AI Gateway] OpenRouter backup exception requestId=${requestId} err=${err?.message || String(err)}`
    );
    return {
      attempted: true,
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      errorBody: err?.message || String(err),
    };
  }
}

/**
 * Single server-side upstream dispatcher with:
 * - Pinned primary region proxy (if GEMINI_PROXY_BASE_URL is configured) or direct Gemini
 * - Automatic 1x backup retry on HTTP 400/403 "User location is not supported" (or provider failure):
 *   1) GEMINI_BACKUP_PROXY_URL (different supported region proxy)
 *   2) OpenRouter backup provider (if OPENROUTER_API_KEY is configured)
 */
export async function callAiUpstream({
  env,
  model,
  geminiPayload,
  stream = false,
  timeoutMs = 15_000,
  requestId = '',
  cfColo = '',
  fetchImpl = fetch,
  logger = console,
}) {
  const apiKey = resolveGeminiApiKey(env);
  const proxySecret = String(env?.AI_PROXY_SECRET || '').trim();
  const primaryProxyBase = validateSafeProxyBaseUrl(env?.GEMINI_PROXY_BASE_URL);
  const backupProxyBase = validateSafeProxyBaseUrl(env?.GEMINI_BACKUP_PROXY_URL);
  const openRouterCfg = resolveOpenRouterConfig(env);

  const primaryIsProxy = Boolean(primaryProxyBase);
  const primaryBase = primaryProxyBase || DEFAULT_GEMINI_ORIGIN;
  const primaryRoute = primaryIsProxy ? 'pinned-proxy' : 'direct-gemini';

  let lastStatus = 0;
  let lastErrorBody = '';
  let lastResponse = null;
  let locationBlocked = false;
  let timedOut = false;

  // 1. Primary Gemini route (pinned proxy if configured, else Google endpoint)
  if (apiKey || primaryIsProxy) {
    const primaryUrl = buildGeminiTargetUrl(primaryBase, model, stream);
    try {
      const res = await fetchWithAbortTimeout(
        primaryUrl,
        {
          method: 'POST',
          headers: buildGeminiHeaders(apiKey, proxySecret, primaryIsProxy),
          body: JSON.stringify(geminiPayload),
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
          model,
          locationBlocked: false,
          recoveredFromLocationError: false,
        };
      }

      lastStatus = res.status;
      lastErrorBody = await res.text().catch(() => '');
      lastResponse = res;
      locationBlocked = isLocationNotSupportedError(res.status, lastErrorBody);

      logger.error(
        `[AI Gateway] primary failed requestId=${requestId} route=${primaryRoute} colo=${cfColo || 'unknown'} ` +
          `model=${model} status=${res.status} locationBlocked=${locationBlocked} msg=${extractUpstreamErrorMessage(lastErrorBody).slice(0, 200)}`
      );
    } catch (err) {
      timedOut = err?.name === 'AbortError';
      lastStatus = timedOut ? 504 : 502;
      lastErrorBody = err?.message || String(err);
      logger.error(
        `[AI Gateway] primary exception requestId=${requestId} route=${primaryRoute} colo=${cfColo || 'unknown'} ` +
          `model=${model} timeout=${timedOut} err=${lastErrorBody.slice(0, 200)}`
      );
    }
  } else {
    lastStatus = 503;
    lastErrorBody = 'GEMINI_API_KEY is not configured.';
  }

  // Determine whether we should try a backup region/provider:
  // Always retry ONCE on HTTP 400/403 location-not-supported, OR when primary had no key/network/5xx failure.
  const shouldTryBackup =
    locationBlocked ||
    !apiKey ||
    lastStatus === 0 ||
    lastStatus === 429 ||
    lastStatus >= 500;

  if (shouldTryBackup) {
    // 2. Backup Region Proxy (1x retry to a different pinned region, e.g. Firebase us-central1 / EU worker)
    if (backupProxyBase && backupProxyBase !== primaryBase) {
      const backupUrl = buildGeminiTargetUrl(backupProxyBase, model, stream);
      logger.info(
        `[AI Gateway] retrying via backup region proxy requestId=${requestId} model=${model} locationBlocked=${locationBlocked}`
      );
      try {
        const backupRes = await fetchWithAbortTimeout(
          backupUrl,
          {
            method: 'POST',
            headers: buildGeminiHeaders(apiKey, proxySecret, true),
            body: JSON.stringify(geminiPayload),
          },
          Math.min(timeoutMs, 15_000),
          fetchImpl
        );

        if (backupRes.ok) {
          logger.info(
            `[AI Gateway] backup region proxy succeeded requestId=${requestId} model=${model}`
          );
          return {
            ok: true,
            response: backupRes,
            status: backupRes.status,
            provider: 'gemini',
            route: 'backup-region-proxy',
            model,
            locationBlocked: false,
            recoveredFromLocationError: locationBlocked,
          };
        }

        const backupErrBody = await backupRes.text().catch(() => '');
        logger.error(
          `[AI Gateway] backup region proxy failed requestId=${requestId} status=${backupRes.status} msg=${extractUpstreamErrorMessage(backupErrBody).slice(0, 200)}`
        );
        lastStatus = backupRes.status;
        lastErrorBody = backupErrBody || lastErrorBody;
        lastResponse = backupRes;
        locationBlocked = locationBlocked || isLocationNotSupportedError(backupRes.status, backupErrBody);
      } catch (err) {
        logger.error(
          `[AI Gateway] backup region proxy exception requestId=${requestId} err=${err?.message || String(err)}`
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
        geminiPayload,
        stream,
        timeoutMs: Math.min(timeoutMs, 15_000),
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
    }
  }

  return {
    ok: false,
    response: lastResponse,
    status: lastStatus || 502,
    errorBody: lastErrorBody,
    upstreamMessage: extractUpstreamErrorMessage(lastErrorBody),
    locationBlocked,
    timedOut,
    provider: 'gemini',
    route: primaryRoute,
    model,
  };
}

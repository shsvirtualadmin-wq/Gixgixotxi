import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  AI_ERROR_STAGES,
  buildAiFailurePayload,
  callAiUpstream,
  classifyAiError,
  convertGeminiPayloadToOpenRouterMessages,
  DEFAULT_CONFIGURED_AI_MODEL,
  FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  isLocationNotSupportedError,
  resolveConfiguredAiModel,
  resolveConfiguredFallbackModels,
  sanitizeAiErrorDetail,
  validateSafeProxyBaseUrl,
} from './aiGateway.js';
import { handleAiMentorsRequest, handleCommonsMentorQuestion } from './ai.js';
import { compactQuickMentorReply } from '../../shared/aiQuickReply.js';
import {
  AISHA_MENTOR_ID,
  buildModelGenerationConfig,
  resolveAiDepthExecution,
  resolveThinkingLevelForModel,
} from '../../shared/aiDepthRouter.js';
import {
  buildMentorResponseSchema,
  isRawJsonArtifactLine,
  looksLikeRawJsonText,
  normalizeVisualSubject,
  parseAndRepairJsonObject,
  parseStructuredAiMessage,
  validateStructuredAiReply,
  wrapPlainTextAsStructured,
} from '../../shared/aiStructuredSchema.js';

const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

const LOCATION_400_BODY = JSON.stringify({
  error: {
    code: 400,
    message: 'User location is not supported for the API use.',
    status: 'FAILED_PRECONDITION',
  },
});

const SAMPLE_TINY_JPEG_BASE64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

test('1. "Hi" message succeeds via single configured model and pinned proxy when configured', async () => {
  const seenUrls: string[] = [];
  const seenSecrets: string[] = [];
  const seenPayloads: Array<Record<string, unknown>> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    seenUrls.push(String(input));
    const hdrs = (init?.headers || {}) as Record<string, string>;
    seenSecrets.push(hdrs['x-ai-proxy-secret'] || '');
    seenPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Assalam-o-Alaikum! How can I help you study today?' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const configuredModel = resolveConfiguredAiModel({});
  assert.equal(configuredModel, DEFAULT_CONFIGURED_AI_MODEL);
  assert.ok(!resolveConfiguredFallbackModels({}).includes('gemini-2.0-flash'));

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
      GEMINI_PROXY_BASE_URL: 'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy',
      AI_PROXY_SECRET: 'shared-secret',
    },
    model: configuredModel,
    stream: false,
    requestId: 'req_hi',
    geminiPayload: {
      contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
      generationConfig: { maxOutputTokens: 512 },
    },
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(res.ok, true);
  assert.equal(res.route, 'pinned-proxy');
  assert.equal(seenUrls.length, 1);
  assert.ok(
    seenUrls[0].startsWith(
      `https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy/v1beta/models/${configuredModel}:generateContent`
    )
  );
  assert.equal(seenSecrets[0], 'shared-secret');
  assert.deepEqual(seenPayloads[0].contents, [{ role: 'user', parts: [{ text: 'Hi' }] }]);
});

test('2. Long question retries ONCE through backup region proxy when primary hits HTTP 400 User location is not supported', async () => {
  const calls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (calls.length === 1) {
      return new Response(LOCATION_400_BODY, {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Detailed explanation from supported US backup region.' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const longQuestion =
    'Explain why the time period of a simple pendulum depends on length and gravitational acceleration rather than bob mass, including small-angle approximation sin(theta) ≈ theta, torque equation tau = -mgL sin(theta), angular frequency omega = sqrt(g/L), and energy conservation across extreme and mean positions.';

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
      GEMINI_BACKUP_PROXY_URL: 'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy',
      AI_PROXY_SECRET: 'backup-secret',
    },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_long',
    cfColo: 'KHI',
    geminiPayload: {
      contents: [{ role: 'user', parts: [{ text: longQuestion }] }],
      generationConfig: { maxOutputTokens: 2048 },
    },
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].startsWith('https://generativelanguage.googleapis.com/'));
  assert.ok(calls[1].startsWith('https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy/'));
  assert.equal(res.ok, true);
  assert.equal(res.route, 'backup-region-proxy');
  assert.equal(res.recoveredFromLocationError, true);
});

test('3. Image question sends multimodal inlineData directly AND converts cleanly to OpenRouter image_url on region failover', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const imagePayload = {
    systemInstruction: { parts: [{ text: 'Solve the equation shown in the photo step by step.' }] },
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: SAMPLE_TINY_JPEG_BASE64 } },
          { text: 'Solve the physics problem in this image.' },
        ],
      },
    ],
    generationConfig: { maxOutputTokens: 1536 },
  };

  // Verify direct OpenRouter multimodal conversion
  const orMessages = convertGeminiPayloadToOpenRouterMessages(imagePayload);
  assert.equal(orMessages.length, 2);
  assert.equal(orMessages[0].role, 'system');
  assert.equal(orMessages[1].role, 'user');
  assert.ok(Array.isArray(orMessages[1].content));
  assert.ok(
    (orMessages[1].content as Array<{ type: string; image_url?: { url: string } }>).some(
      (b) => b.type === 'image_url' && b.image_url?.url.startsWith('data:image/jpeg;base64,')
    )
  );

  // Simulate region block on primary -> automatic failover to OpenRouter with image attached
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    calls.push({ url, body });
    if (url.includes('generativelanguage.googleapis.com')) {
      return new Response(LOCATION_400_BODY, {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: 'From the image, F = ma = 2 kg × 5 m/s² = 10 N.' } }],
        usage: { prompt_tokens: 210, completion_tokens: 45, total_tokens: 255 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
      OPENROUTER_API_KEY: 'sk-or-v1-test-backup-key-0123456789',
      OPENROUTER_MODEL: 'google/gemini-2.5-flash',
    },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: true,
    requestId: 'req_image',
    cfColo: 'HKG',
    geminiPayload: imagePayload,
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.startsWith('https://openrouter.ai/api/v1/chat/completions'));
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'openrouter');
  assert.equal(res.recoveredFromLocationError, true);
  const sseText = await res.response!.text();
  assert.ok(sseText.startsWith('data: '));
  assert.ok(sseText.includes('10 N'));
});

test('4. Forced failures return exact { ok:false, code, stage, detail } for all 8 stages, log via console.error, and scrub secrets', async () => {
  const loggedErrors: string[] = [];
  const captureLogger = {
    info: () => {},
    warn: () => {},
    error: (...args: unknown[]) => loggedErrors.push(args.map(String).join(' ')),
  };

  const secretKey = 'AIzaSuperSecretFakeKey9876543210';

  // 4a. missing_key (via handleCommonsMentorQuestion with empty env)
  const missingKeyRes = await handleCommonsMentorQuestion(
    new Request('https://boardly.cfd/api/ai/commons-mentor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Hi', subject: 'General' }),
    }),
    {}
  );
  assert.equal(missingKeyRes.status, 503);
  const missingBody = (await missingKeyRes.json()) as Record<string, unknown>;
  assert.equal(missingBody.ok, false);
  assert.equal(missingBody.stage, 'missing_key');
  assert.equal(missingBody.code, 'MISSING_GEMINI_API_KEY');
  assert.equal(missingBody.error, FRIENDLY_AI_UNAVAILABLE_MESSAGE);
  assert.ok(String(missingBody.detail || '').includes('GEMINI_API_KEY'));

  // 4b. auth (Google returns HTTP 400 API_KEY_INVALID and echoes key — key MUST be scrubbed!)
  const authRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_fail_auth',
    cfColo: 'LHR',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: `API key not valid. Please pass a valid API key. (key=${secretKey})`,
            status: 'INVALID_ARGUMENT',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      ),
    logger: captureLogger,
  });
  assert.equal(authRes.ok, false);
  assert.equal(authRes.stage, 'auth');
  assert.equal(authRes.code, 'UPSTREAM_AUTH_ERROR');
  assert.ok(authRes.detail.includes('API key not valid'));
  assert.ok(!authRes.detail.includes(secretKey), 'API key must never appear in detail');
  assert.ok(!loggedErrors.some((l) => l.includes(secretKey)), 'API key must never appear in logs');

  // 4c. model_not_found (HTTP 404 retired/invalid model)
  const modelRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: 'gemini-retired-model',
    stream: false,
    requestId: 'req_fail_model',
    cfColo: 'IAD',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 404,
            message: 'models/gemini-retired-model is not found for API version v1beta, or is not supported for generateContent.',
            status: 'NOT_FOUND',
          },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      ),
    logger: captureLogger,
  });
  assert.equal(modelRes.ok, false);
  assert.equal(modelRes.stage, 'model_not_found');
  assert.equal(modelRes.code, 'MODEL_NOT_FOUND');
  assert.ok(modelRes.detail.includes('is not found'));

  // 4d. region_blocked (HTTP 400 User location is not supported, no backup)
  const regionRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_fail_region',
    cfColo: 'SIN',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(LOCATION_400_BODY, {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    logger: captureLogger,
  });
  assert.equal(regionRes.ok, false);
  assert.equal(regionRes.stage, 'region_blocked');
  assert.equal(regionRes.code, 'REGION_UNSUPPORTED');
  assert.equal(regionRes.locationBlocked, true);
  assert.equal(isLocationNotSupportedError(400, LOCATION_400_BODY), true);
  assert.ok(regionRes.detail.includes('User location is not supported'));
  assert.ok(loggedErrors.some((line) => line.includes('stage=region_blocked')));

  // 4e. quota (HTTP 429 RESOURCE_EXHAUSTED)
  const quotaRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_fail_quota',
    cfColo: 'IAD',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 429,
            message: 'You exceeded your current quota, please check your plan and billing details.',
            status: 'RESOURCE_EXHAUSTED',
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      ),
    logger: captureLogger,
  });
  assert.equal(quotaRes.ok, false);
  assert.equal(quotaRes.stage, 'quota');
  assert.equal(quotaRes.code, 'RATE_LIMITED');
  assert.ok(quotaRes.detail.includes('exceeded your current quota'));

  // 4f. timeout (AbortError)
  const timeoutRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    timeoutMs: 25,
    requestId: 'req_fail_timeout',
    cfColo: 'IAD',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      }),
    logger: captureLogger,
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.stage, 'timeout');
  assert.equal(timeoutRes.code, 'UPSTREAM_TIMEOUT');
  assert.equal(timeoutRes.timedOut, true);

  // 4g. bad_request (HTTP 400 INVALID_ARGUMENT)
  const badReqRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_fail_badreq',
    cfColo: 'IAD',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: 'Invalid value at contents[0].role: expected user or model.',
            status: 'INVALID_ARGUMENT',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      ),
    logger: captureLogger,
  });
  assert.equal(badReqRes.ok, false);
  assert.equal(badReqRes.stage, 'bad_request');
  assert.equal(badReqRes.code, 'UPSTREAM_BAD_REQUEST');
  assert.ok(badReqRes.detail.includes('contents[0].role'));

  // 4h. upstream_error (HTTP 503 INTERNAL/UNAVAILABLE)
  const upstreamRes = await callAiUpstream({
    env: { GEMINI_API_KEY: secretKey },
    model: DEFAULT_CONFIGURED_AI_MODEL,
    stream: false,
    requestId: 'req_fail_upstream',
    cfColo: 'IAD',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 503,
            message: 'The service is currently unavailable.',
            status: 'UNAVAILABLE',
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      ),
    logger: captureLogger,
  });
  assert.equal(upstreamRes.ok, false);
  assert.equal(upstreamRes.stage, 'upstream_error');
  assert.equal(upstreamRes.code, 'UPSTREAM_UNAVAILABLE');
  assert.ok(upstreamRes.detail.includes('currently unavailable'));

  // Verify all 8 stages are covered and payload builder enforces schema
  const seenStages = new Set([
    missingBody.stage,
    authRes.stage,
    modelRes.stage,
    regionRes.stage,
    quotaRes.stage,
    timeoutRes.stage,
    badReqRes.stage,
    upstreamRes.stage,
  ]);
  for (const stage of AI_ERROR_STAGES) {
    assert.ok(seenStages.has(stage), `Expected forced failure coverage for stage=${stage}`);
  }

  const built = buildAiFailurePayload({
    stage: 'auth',
    code: 'UPSTREAM_AUTH_ERROR',
    detail: `Invalid Bearer eyJhbGciOiJIUzI1NiJ9.secret and ${secretKey}`,
    env: { GEMINI_API_KEY: secretKey },
  });
  assert.equal(built.ok, false);
  assert.equal(built.stage, 'auth');
  assert.equal(built.error, FRIENDLY_AI_UNAVAILABLE_MESSAGE);
  assert.ok(!built.detail.includes(secretKey));
  assert.ok(!built.detail.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.equal(
    classifyAiError({ status: 403, errorBody: 'PERMISSION_DENIED: API not enabled' }).stage,
    'auth'
  );
  assert.ok(!sanitizeAiErrorDetail(`https://x.test?key=${secretKey}`).includes(secretKey));
});

test('5. Proxy URL validator enforces external HTTPS and blocks SSRF private/loopback targets', () => {
  assert.equal(
    validateSafeProxyBaseUrl('https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy/'),
    'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy'
  );
  assert.equal(validateSafeProxyBaseUrl('http://us-central1-boardly.cloudfunctions.net/proxy'), '');
  assert.equal(validateSafeProxyBaseUrl('https://127.0.0.1/proxy'), '');
  assert.equal(validateSafeProxyBaseUrl('https://169.254.169.254/latest/meta-data'), '');
  assert.equal(validateSafeProxyBaseUrl('https://localhost:3000'), '');
});

test('6. Timeout regressions: Gemini 4 keeps explicit LOW thinking, depth budgets are realistic, and timeout detail is descriptive', async () => {
  // 6a. Gemini 4 must never strip NONE/OFF/MINIMAL into omitted thinkingConfig (which defaults to HIGH)
  assert.equal(resolveThinkingLevelForModel('gemini-4-hydrogen', 'NONE'), 'LOW');
  assert.equal(resolveThinkingLevelForModel('gemini-4-hydrogen', 'OFF'), 'LOW');
  assert.equal(resolveThinkingLevelForModel('gemini-4-hydrogen', 'MINIMAL'), 'LOW');
  assert.equal(resolveThinkingLevelForModel('gemini-3.1-flash-lite', 'NONE'), 'MINIMAL');

  const g4GenCfg = buildModelGenerationConfig('gemini-4-hydrogen', {
    maxOutputTokens: 1024,
    thinkingLevel: 'NONE',
  });
  assert.deepEqual(g4GenCfg.thinkingConfig, { thinkingLevel: 'LOW' });

  // Verify callAiUpstream payload sanitizer preserves LOW thinking on Gemini 4 even if caller passes NONE/MINIMAL
  const sentPayloads: Array<Record<string, unknown>> = [];
  const okRes = await callAiUpstream({
    env: { GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456' },
    model: 'gemini-4-hydrogen',
    stream: false,
    requestId: 'req_g4_low_thinking',
    geminiPayload: {
      contents: [{ role: 'user', parts: [{ text: '2+2?' }] }],
      generationConfig: {
        maxOutputTokens: 512,
        temperature: 0.7,
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      },
    },
    fetchImpl: async (_input, init) => {
      sentPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '4' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
    logger: silentLogger,
  });
  assert.equal(okRes.ok, true);
  assert.equal(sentPayloads.length, 1);
  const sentGenCfg = (sentPayloads[0].generationConfig || {}) as Record<string, unknown>;
  assert.equal(sentGenCfg.temperature, undefined, 'Gemini 4 must not receive unsupported temperature');
  assert.deepEqual(sentGenCfg.thinkingConfig, { thinkingLevel: 'LOW' });

  // 6b. Depth timeout budgets across normal mentors and Aisha are realistic (14s/18s/24s/30s+)
  const minTimeoutsByDepth = [14_000, 18_000, 24_000, 30_000];
  for (let depthId = 0; depthId < minTimeoutsByDepth.length; depthId += 1) {
    const normalPlan = resolveAiDepthExecution({ mentorId: 0, depthId });
    assert.ok(
      normalPlan.firstAttemptTimeoutMs >= minTimeoutsByDepth[depthId],
      `Normal mentor depth ${depthId} timeout ${normalPlan.firstAttemptTimeoutMs}ms should be >= ${minTimeoutsByDepth[depthId]}ms`
    );

    const aishaPlan = resolveAiDepthExecution({ mentorId: AISHA_MENTOR_ID, depthId, visualMode: true });
    assert.ok(
      aishaPlan.firstAttemptTimeoutMs >= minTimeoutsByDepth[depthId],
      `Aisha depth ${depthId} timeout ${aishaPlan.firstAttemptTimeoutMs}ms should be >= ${minTimeoutsByDepth[depthId]}ms`
    );
  }

  // 6c. Upstream timeout produces descriptive diagnostic detail instead of raw "The operation was aborted"
  const timeoutRes = await callAiUpstream({
    env: { GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456' },
    model: 'gemini-4-hydrogen',
    stream: true,
    timeoutMs: 30,
    requestId: 'req_timeout_detail',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Explain calculus.' }] }] },
    fetchImpl: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
    logger: silentLogger,
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.stage, 'timeout');
  assert.equal(timeoutRes.code, 'UPSTREAM_TIMEOUT');
  assert.ok(timeoutRes.detail.includes('timed out after 30ms'), `Unexpected timeout detail: ${timeoutRes.detail}`);
  assert.ok(timeoutRes.detail.includes('gemini-4-hydrogen'), `Timeout detail should include model: ${timeoutRes.detail}`);
  assert.ok(!timeoutRes.detail.includes('The operation was aborted'));
});

test('7. Visual Tutor JSON repair, responseSchema, subject typo normalization, and zero raw-JSON fallback', () => {
  // 7a. Curly quotes + fenced JSON + outer prose + unescaped LaTeX + "Phusics" typo + pointList diagram
  const messyVisualOutput = [
    'Sure, here is your thermodynamics diagram:',
    '```json',
    '{',
    '  “type”: “visual”,',
    '  “title”: “First Law of Thermodynamics: Energy Conservation”,',
    '  “subject”: “Phusics”,',
    '  “diagram”: {',
    '    “viewBox”: “0 0 800 500”,',
    '    “title”: “First Law of Thermodynamics”,',
    '    “pointList”: [',
    '      { “name”: “cylTL”, “x”: 220, “y”: 150 },',
    '      { “name”: “pistonMid”, “x”: 340, “y”: 210 },',
    '      { “name”: “heatIn”, “x”: 140, “y”: 300 },',
    '      { “name”: “workOut”, “x”: 460, “y”: 190 }',
    '    ],',
    '    “elements”: [',
    '      { “type”: “rect”, “x”: 220, “y”: 150, “w”: 240, “h”: 210, “fill”: “subtle”, “label”: “Gas System” },',
    '      { “type”: “arrow”, “from”: “heatIn”, “to”: “cylTL”, “color”: “red”, “label”: “Heat Q” },',
    '      { “type”: “arrow”, “from”: “pistonMid”, “to”: “workOut”, “color”: “blue”, “label”: “Work W” }',
    '    ]',
    '  },',
    '  “legend”: [“Q: Heat supplied”, “W: Work done by gas”],',
    '  “steps”: [',
    '    “Apply energy conservation: $\\Delta U = Q - W$ where $\\Delta U$ is internal energy change.”,',
    '    “When heat $Q$ enters at constant volume, $W = 0$ so $\\Delta U = Q$ and $\\frac{1}{2}mv^2$ increases.”,',
    '  ],',
    '  “answer”: “$\\Delta U = Q - W$ (First Law of Thermodynamics)”,',
    '  “spoken”: “Energy added as heat either increases internal energy or does mechanical work.”,',
    '}',
    '```',
    'Hope that helps!',
  ].join('\n');

  // Also test single-backslash unescaped LaTeX inside raw JSON strings (\Delta, \frac, \theta)
  const singleBackslashVisual = messyVisualOutput
    .replaceAll('\\\\Delta', '\\Delta')
    .replaceAll('\\\\frac', '\\frac');

  const repaired = parseAndRepairJsonObject(singleBackslashVisual);
  assert.ok(!repaired.error, `Expected repair to succeed, got: ${repaired.error}`);
  assert.ok(repaired.obj, 'Expected parsed JSON object');

  const validated = validateStructuredAiReply(singleBackslashVisual, {
    mentorId: AISHA_MENTOR_ID,
    latestUserText: 'thermodynamics',
    depthId: 1,
  });
  assert.equal(validated.valid, true, `Expected valid structured visual reply, got: ${validated.error}`);
  assert.equal(validated.payload?.type, 'visual');
  assert.equal(validated.payload?.subject, 'Physics');
  assert.ok(
    typeof validated.payload?.svg === 'string' && validated.payload.svg.includes('<svg'),
    'Expected compiled SVG from pointList diagram'
  );
  assert.equal(validated.payload?.legend.length, 2);
  assert.equal(validated.payload?.steps.length, 2);
  assert.ok(validated.payload?.steps[0].includes('\\Delta U = Q - W'));

  // 7b. Subject fuzzy normalization covers common typos
  assert.equal(normalizeVisualSubject('Phusics'), 'Physics');
  assert.equal(normalizeVisualSubject('Chemisty'), 'Chemistry');
  assert.equal(normalizeVisualSubject('Maths'), 'Mathematics');
  assert.equal(normalizeVisualSubject('Bilogy'), 'Biology');

  // 7c. Truncated raw JSON must NEVER leak line-by-line into Derivation steps
  const truncatedThermodynamicsJson = [
    '{',
    '  "type": "visual",',
    '  "title": "First Law of Thermodynamics: Energy Conservation",',
    '  "subject": "Phusics",',
    '  "diagram": {',
    '    "viewBox": "0 0 800 500",',
    '    "pointList": [',
    '      { "name": "a", "x": 120',
  ].join('\n');

  assert.equal(looksLikeRawJsonText(truncatedThermodynamicsJson), true);
  assert.equal(isRawJsonArtifactLine('"subject": "Phusics",'), true);
  assert.equal(isRawJsonArtifactLine('Apply $\\Delta U = Q - W$.'), false);

  const wrappedTruncated = wrapPlainTextAsStructured(truncatedThermodynamicsJson, AISHA_MENTOR_ID);
  assert.equal(wrappedTruncated.type, 'visual');
  assert.equal(wrappedTruncated.formatError, true);
  assert.equal(wrappedTruncated.steps.length, 0, 'Truncated JSON must never populate derivation steps');
  assert.equal(wrappedTruncated.answer, '');
  assert.equal(wrappedTruncated.subject, 'Physics');
  assert.equal(wrappedTruncated.title, 'First Law of Thermodynamics: Energy Conservation');

  // 7d. Previously corrupted stored Visual Tutor message with JSON lines in steps is scrubbed on parse
  const legacyCorruptedSavedJson = JSON.stringify({
    type: 'visual',
    title: 'First Law of Thermodynamics: Energy Conservation',
    subject: 'Phusics',
    steps: [
      '{',
      '"type": "visual",',
      '"title": "First Law of Thermodynamics: Energy Conservation",',
      '"subject": "Phusics",',
      '"diagram": {',
    ],
    answer: '"type": "visual",',
    diagramFallbackNote: 'Visual diagram could not be rendered for this response.',
  });
  const parsedLegacy = parseStructuredAiMessage(legacyCorruptedSavedJson);
  assert.ok(parsedLegacy && parsedLegacy.type === 'visual');
  assert.equal(parsedLegacy.subject, 'Physics');
  assert.equal(parsedLegacy.steps.length, 0, 'Legacy raw JSON lines in steps must be stripped');
  assert.equal(parsedLegacy.answer, '', 'Legacy raw JSON line in answer must be stripped');

  // 7e. Aisha responseSchema has no empty OBJECTs and all depths allocate >= 4096 maxOutputTokens
  const aishaSchema = buildMentorResponseSchema(AISHA_MENTOR_ID);
  assert.ok(aishaSchema && aishaSchema.type === 'OBJECT');
  const assertNoEmptyObjects = (node: unknown, path = 'root'): void => {
    if (!node || typeof node !== 'object') return;
    const rec = node as Record<string, unknown>;
    if (rec.type === 'OBJECT') {
      const props = rec.properties as Record<string, unknown> | undefined;
      assert.ok(props && Object.keys(props).length > 0, `Empty OBJECT schema at ${path}`);
      for (const [k, v] of Object.entries(props)) {
        assertNoEmptyObjects(v, `${path}.${k}`);
      }
    }
    if (rec.type === 'ARRAY' && rec.items) {
      assertNoEmptyObjects(rec.items, `${path}[]`);
    }
  };
  assertNoEmptyObjects(aishaSchema);

  for (let depthId = 0; depthId <= 3; depthId += 1) {
    const plan = resolveAiDepthExecution({ mentorId: AISHA_MENTOR_ID, depthId, visualMode: true });
    assert.ok(
      plan.maxOutputTokens >= 4096,
      `Aisha depth ${depthId} maxOutputTokens (${plan.maxOutputTokens}) must be >= 4096`
    );
    assert.ok(plan.responseSchema, `Aisha depth ${depthId} must attach responseSchema`);
    assert.ok(
      plan.generationConfig.responseSchema,
      `Aisha depth ${depthId} generationConfig must include responseSchema`
    );
  }
});

test('8. /api/ai works for BOTH admin and normal non-admin accounts when Service Account Firestore read returns 403, enforces gates, and surfaces real errors', async () => {
  const { publicKey: idPubKey, privateKey: idPrivKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const { privateKey: saPrivKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });

  const kid = 'test-firebase-kid-1';
  const jwk = {
    ...(idPubKey.export({ format: 'jwk' }) as Record<string, unknown>),
    kid,
    use: 'sig',
    alg: 'RS256',
  };
  const saPrivateKeyPem = saPrivKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const projectId = 'gen-lang-client-0365509316';
  const databaseId = 'ai-studio-gixgixotxi-25287ca6-33a1-49f8-8867-70061120a712';

  const signIdToken = (claims: Record<string, unknown>): string => {
    const nowSec = Math.floor(Date.now() / 1000);
    const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        iat: nowSec - 10,
        exp: nowSec + 3600,
        firebase: { sign_in_provider: 'password' },
        ...claims,
      })
    ).toString('base64url');
    const sig = crypto
      .sign('RSA-SHA256', Buffer.from(`${hdr}.${payload}`), idPrivKey)
      .toString('base64url');
    return `${hdr}.${payload}.${sig}`;
  };

  const adminToken = signIdToken({
    sub: 'uid_superadmin_test_8',
    email: 'shsvirtualadmin@gmail.com',
    email_verified: true,
    superAdmin: true,
  });
  const studentFreeToken = signIdToken({
    sub: 'uid_student_free_test_8',
    email: 'student.free@example.com',
    email_verified: true,
  });
  const studentProToken = signIdToken({
    sub: 'uid_student_pro_test_8',
    email: 'student.pro@example.com',
    email_verified: true,
  });
  const studentBrokenFsToken = signIdToken({
    sub: 'uid_student_broken_fs_test_8',
    email: 'student.broken@example.com',
    email_verified: true,
  });

  const env = {
    FIREBASE_PROJECT_ID: projectId,
    FIREBASE_DATABASE_ID: databaseId,
    GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      project_id: projectId,
      client_email: `firebase-adminsdk@${projectId}.iam.gserviceaccount.com`,
      private_key: saPrivateKeyPem,
      token_uri: 'https://oauth2.googleapis.com/token',
    }),
  };

  const repetitive = 'This extra background does not need to appear in a quick answer. '.repeat(10).trim();
  const validNoorReply = JSON.stringify({
    type: 'doubt',
    answer: `Newton's Second Law states $F = ma$. ${repetitive}`,
    steps: [`Write $F = ma$. ${repetitive}`, 'Substitute mass (kg) and acceleration (m/s²).'],
    note: 'Additional unit checks for a detailed answer.',
    spoken: `Newton second law states force equals mass times acceleration. ${repetitive}`,
  });

  const origFetch = globalThis.fetch;
  const origConsoleWarn = console.warn;
  const origConsoleError = console.error;
  const origConsoleLog = console.log;
  const seenFirestoreUserTokenFallbacks: string[] = [];

  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const authHeader =
      init?.headers instanceof Headers
        ? init.headers.get('Authorization') || ''
        : String(
            (init?.headers as Record<string, string> | undefined)?.Authorization ||
              (init?.headers as Record<string, string> | undefined)?.authorization ||
              ''
          );

    if (url.includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(
        JSON.stringify({ access_token: 'sa_oauth_token_with_403_firestore', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('firestore.googleapis.com/v1/')) {
      // Simulate the exact production root cause: Service Account token gets 403 PERMISSION_DENIED on Firestore
      if (authHeader === 'Bearer sa_oauth_token_with_403_firestore') {
        return new Response(
          JSON.stringify({
            error: {
              code: 403,
              status: 'PERMISSION_DENIED',
              message: 'Missing or insufficient permissions for service account.',
            },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // User's own verified Firebase ID token fallback
      seenFirestoreUserTokenFallbacks.push(url);

      if (url.endsWith('/documents/config/plans')) {
        return new Response(
          JSON.stringify({
            fields: {
              free: { mapValue: { fields: { aiCreditsPerMonth: { integerValue: '35' } } } },
              pro: { mapValue: { fields: { aiCreditsPerMonth: { integerValue: '320' } } } },
              plus: { mapValue: { fields: { aiCreditsPerMonth: { integerValue: '850' } } } },
              max: { mapValue: { fields: { aiCreditsPerMonth: { integerValue: '2100' } } } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/documents/users/uid_student_broken_fs_test_8')) {
        return new Response(
          JSON.stringify({
            error: { code: 503, status: 'UNAVAILABLE', message: 'Firestore backend unreachable' },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/documents/users/uid_student_free_test_8')) {
        return new Response(
          JSON.stringify({
            fields: {
              plan: { stringValue: 'free' },
              role: { stringValue: 'student' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/documents/users/uid_student_pro_test_8')) {
        return new Response(
          JSON.stringify({
            fields: {
              plan: { stringValue: 'pro' },
              isPro: { booleanValue: true },
              proUntil: { timestampValue: new Date(Date.now() + 30 * 86400 * 1000).toISOString() },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/aiUsage/')) {
        return new Response(
          JSON.stringify({
            fields: {
              creditsUsed: { integerValue: '4' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
    }

    if (url.includes('generativelanguage.googleapis.com')) {
      const ssePayload = `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text: validNoorReply }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 60 },
      })}\n\n`;
      return new Response(ssePayload, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    throw new Error(`Unexpected fetch URL in test 8: ${url}`);
  }) as typeof fetch;

  try {
    // 8a. Admin GET + POST succeed with real config/plans limit (2100) and real aiUsage (4)
    const adminGet = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env
    );
    assert.equal(adminGet.status, 200);
    const adminCredits = (await adminGet.json()) as Record<string, unknown>;
    assert.equal(adminCredits.plan, 'max');
    assert.equal(adminCredits.dailyLimit, 2100);
    assert.equal(adminCredits.creditsUsed, 4);

    const adminPost = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          mentor: 0,
          depth: 0,
          stream: false,
          contents: [{ role: 'user', parts: [{ text: 'What is Newton second law?' }] }],
        }),
      }),
      env
    );
    assert.equal(adminPost.status, 200);
    const adminReply = (await adminPost.json()) as Record<string, unknown>;
    assert.ok(String(adminReply.text || '').includes('Newton'));
    const quick = JSON.parse(String(adminReply.text));
    assert.match(quick.answer, /\$F = ma\$/);
    assert.ok(quick.answer.length < 300);
    assert.ok(quick.steps.length <= 1 && quick.steps[0].length < 200);
    assert.equal(quick.note, undefined);
    assert.ok(quick.spoken.length < 450);

    // 8b. Normal non-admin FREE account ALSO succeeds (previously failed with 503 -> "AI is temporarily unavailable")
    const freeGet = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'GET',
        headers: { Authorization: `Bearer ${studentFreeToken}` },
      }),
      env
    );
    assert.equal(freeGet.status, 200);
    const freeCredits = (await freeGet.json()) as Record<string, unknown>;
    assert.equal(freeCredits.plan, 'free');
    assert.equal(freeCredits.dailyLimit, 35);
    assert.equal(freeCredits.creditsUsed, 4);

    const freePost = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentFreeToken}`,
        },
        body: JSON.stringify({
          mentor: 0,
          depth: 0,
          stream: false,
          contents: [{ role: 'user', parts: [{ text: 'What is Newton second law?' }] }],
        }),
      }),
      env
    );
    assert.equal(freePost.status, 200);
    const freeReply = (await freePost.json()) as Record<string, unknown>;
    assert.ok(String(freeReply.text || '').includes('Newton'));
    assert.ok(
      seenFirestoreUserTokenFallbacks.some((u) => u.endsWith('/documents/users/uid_student_free_test_8')),
      'Expected non-admin user doc read to recover via verified Firebase ID token fallback'
    );

    const streamedQuick = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${studentFreeToken}`,
        },
        body: JSON.stringify({
          mentor: 0, depth: 0, stream: true,
          contents: [{ role: 'user', parts: [{ text: 'Explain this practice answer briefly. My choice: B. Official correct answer: A.' }] }],
        }),
      }),
      env
    );
    assert.equal(streamedQuick.status, 200);
    const streamText = await streamedQuick.text();
    const done = streamText.match(/event: done\ndata: ([^\n]+)/);
    assert.ok(done, 'expected the original Mentor SSE completion event');
    assert.ok(JSON.parse(done[1]).structured.answer.length < 300);
    assert.doesNotMatch(streamText, /Additional unit checks/);

    // 8c. Normal non-admin FREE account still enforces Pro depth gate cleanly
    const freeDeepPost = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentFreeToken}`,
        },
        body: JSON.stringify({
          mentor: 0,
          depth: 2,
          stream: false,
          contents: [{ role: 'user', parts: [{ text: 'Explain thermodynamics deeply.' }] }],
        }),
      }),
      env
    );
    assert.equal(freeDeepPost.status, 403);
    const freeDeepBody = (await freeDeepPost.json()) as Record<string, unknown>;
    assert.equal(freeDeepBody.code, 'PRO_DEPTH_REQUIRED');

    // 8d. Normal non-admin PRO account resolves Pro plan from Firestore and unlocks Pro depth
    const proDeepPost = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentProToken}`,
        },
        body: JSON.stringify({
          mentor: 0,
          depth: 2,
          stream: false,
          contents: [{ role: 'user', parts: [{ text: 'Explain Newton second law deeply.' }] }],
        }),
      }),
      env
    );
    assert.equal(proDeepPost.status, 200);
    const detailed = await proDeepPost.json();
    assert.ok(detailed.structured.answer.length > 300);
    assert.equal(detailed.structured.steps.length, 2);
    assert.equal(detailed.structured.note, 'Additional unit checks for a detailed answer.');

    // 8e. When BOTH Service Account and user ID token fail on Firestore, return real SUBSCRIPTION_VERIFY_FAILED error
    const brokenPost = await handleAiMentorsRequest(
      new Request('https://boardly.cfd/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentBrokenFsToken}`,
        },
        body: JSON.stringify({
          mentor: 0,
          depth: 0,
          stream: false,
          contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        }),
      }),
      env
    );
    assert.equal(brokenPost.status, 503);
    const brokenBody = (await brokenPost.json()) as Record<string, unknown>;
    assert.equal(brokenBody.ok, false);
    assert.equal(brokenBody.code, 'SUBSCRIPTION_VERIFY_FAILED');
    assert.equal(brokenBody.error, 'Could not verify your subscription status. Please try again.');
    assert.ok(String(brokenBody.detail || '').includes('PERMISSION_DENIED'));
    assert.ok(String(brokenBody.detail || '').includes('UNAVAILABLE'));
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origConsoleWarn;
    console.error = origConsoleError;
    console.log = origConsoleLog;
  }
});

test('9. Retries on 429/500/503 up to 2 times (1s, then 3s), uses GEMINI_FALLBACK_MODEL from env, and returns "AI Mentor is busy, please retry"', async () => {
  assert.equal(FRIENDLY_AI_UNAVAILABLE_MESSAGE, 'AI Mentor is busy, please retry');

  const fallbackModels = resolveConfiguredFallbackModels({
    GEMINI_MODEL: 'gemini-4-hydrogen',
    GEMINI_FALLBACK_MODEL: 'gemini-3.1-flash-lite',
  });
  assert.equal(fallbackModels[0], 'gemini-4-hydrogen');
  assert.equal(fallbackModels[1], 'gemini-3.1-flash-lite');

  const routerPlan = resolveAiDepthExecution({
    mentorId: 0,
    depthId: 1,
    env: {
      GEMINI_MODEL: 'gemini-4-hydrogen',
      GEMINI_FALLBACK_MODEL: 'gemini-3.1-flash-lite',
    },
  });
  assert.equal(routerPlan.modelCandidates[0], 'gemini-4-hydrogen');
  assert.equal(routerPlan.modelCandidates[1], 'gemini-3.1-flash-lite');

  // Verify callAiUpstream retries 503 -> 429 -> 200 with real 1s and 3s waits
  const callTimestamps: number[] = [];
  const resRetry = await callAiUpstream({
    env: { GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456' },
    model: 'gemini-4-hydrogen',
    stream: false,
    requestId: 'req_retry_backoff',
    geminiPayload: { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] },
    fetchImpl: async () => {
      callTimestamps.push(Date.now());
      if (callTimestamps.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 });
      }
      if (callTimestamps.length === 2) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
      }
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Recovered!' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
    logger: silentLogger,
  });

  assert.equal(resRetry.ok, true);
  assert.equal(callTimestamps.length, 3);
  const gap1 = callTimestamps[1] - callTimestamps[0];
  const gap2 = callTimestamps[2] - callTimestamps[1];
  assert.ok(gap1 >= 900, `Expected first retry wait ~1000ms, got ${gap1}ms`);
  assert.ok(gap2 >= 2800, `Expected second retry wait ~3000ms, got ${gap2}ms`);

  // Verify handleCommonsMentorQuestion falls back to GEMINI_FALLBACK_MODEL when primary returns 500 x3
  const origFetch = globalThis.fetch;
  const origError = console.error;
  const origWarn = console.warn;
  const seenModels: string[] = [];
  const loggedServerErrors: string[] = [];
  console.error = (...args: unknown[]) => loggedServerErrors.push(args.map(String).join(' '));
  console.warn = () => {};

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seenModels.push(url);
    if (url.includes('/gemini-primary-test:')) {
      return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 500 });
    }
    if (url.includes('/gemini-fallback-flash-test:')) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Answer from fallback Flash model.' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 503 });
  }) as typeof fetch;

  try {
    const cmRes = await handleCommonsMentorQuestion(
      new Request('https://boardly.cfd/api/ai/commons-mentor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'What is Newton first law?', subject: 'Physics' }),
      }),
      {
        GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
        GEMINI_MODEL: 'gemini-primary-test',
        GEMINI_FALLBACK_MODEL: 'gemini-fallback-flash-test',
      }
    );
    assert.equal(cmRes.status, 200);
    const body = (await cmRes.json()) as Record<string, unknown>;
    assert.equal(body.answer, 'Answer from fallback Flash model.');
    assert.equal(body.model, 'gemini-fallback-flash-test');
    assert.equal(
      seenModels.filter((u) => u.includes('/gemini-primary-test:')).length,
      3,
      'Expected 1 initial + 2 retries on primary model'
    );
    assert.ok(seenModels.some((u) => u.includes('/gemini-fallback-flash-test:')));
    assert.ok(loggedServerErrors.some((l) => l.includes('high demand')));

    // Verify all models failing returns "AI Mentor is busy, please retry"
    seenModels.length = 0;
    const cmFailRes = await handleCommonsMentorQuestion(
      new Request('https://boardly.cfd/api/ai/commons-mentor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'What is inertia?', subject: 'Physics' }),
      }),
      {
        GEMINI_API_KEY: 'AIzaTestKeyForUnitTestsOnly123456',
        GEMINI_MODEL: 'gemini-primary-test',
        GEMINI_FALLBACK_MODEL: 'gemini-primary-test',
      }
    );
    assert.equal(cmFailRes.status, 502);
    const failBody = (await cmFailRes.json()) as Record<string, unknown>;
    assert.equal(failBody.error, 'AI Mentor is busy, please retry');
  } finally {
    globalThis.fetch = origFetch;
    console.error = origError;
    console.warn = origWarn;
  }
});





test('Quick budgets preserve complete math and mentor-specific interactive data', () => {
  const tail = 'Detailed terminology and alternative reasoning. '.repeat(25);
  const formula = String.raw`$$T = 2\pi \sqrt{\frac{L}{g}}$$`;
  const longFormula = '$$x = ' + 'a + '.repeat(90) + '2$$';
  const reply = compactQuickMentorReply({
    type: 'doubt', answer: formula + ' ' + tail, steps: ['Try ' + formula + ' ' + tail, tail],
    note: tail, spoken: tail,
  }, 0);
  assert.ok(reply.answer.includes(formula));
  assert.equal(reply.steps.length, 1);
  assert.ok(reply.steps[0].includes(formula));
  assert.equal(reply.note, undefined);
  assert.equal(compactQuickMentorReply({
    type: 'doubt', answer: longFormula + ' ' + tail, steps: [],
  }, 0).answer, longFormula + '…', 'do not split a standalone display equation');
  const quiz = { type: 'mcq', topic: 'Physics', questions: Array.from({ length: 5 }, () => ({
    q: 'What is force?', options: ['mass', 'acceleration', 'weight', 'interaction'], answer: 3, why: tail,
  })) };
  assert.equal(compactQuickMentorReply(quiz, 0).questions.length, 3);
  assert.deepEqual(compactQuickMentorReply(quiz, 0).questions[0].options, quiz.questions[0].options);
  assert.equal(compactQuickMentorReply(quiz, 0).questions[0].answer, 3);
  assert.equal(compactQuickMentorReply(quiz, 1), quiz);
  const validDiagram = { pointList: [{ name: 'A', x: 100, y: 200 }] };
  const visual = compactQuickMentorReply({
    type: 'visual', diagram: validDiagram, answer: formula, steps: Array(6).fill(tail),
  }, 0);
  assert.equal(visual.steps.length, 3);
  assert.equal(visual.diagram, validDiagram);
});

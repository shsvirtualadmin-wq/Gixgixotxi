import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callAiUpstream,
  FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  isLocationNotSupportedError,
  validateSafeProxyBaseUrl,
} from './aiGateway.js';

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

test('1. Short question succeeds directly via pinned proxy when configured', async () => {
  const seenUrls: string[] = [];
  const seenSecrets: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    seenUrls.push(String(input));
    const hdrs = (init?.headers || {}) as Record<string, string>;
    seenSecrets.push(hdrs['x-ai-proxy-secret'] || '');
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Force equals mass times acceleration: $F = ma$.' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'test-key',
      GEMINI_PROXY_BASE_URL: 'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy',
      AI_PROXY_SECRET: 'shared-secret',
    },
    model: 'gemini-2.5-flash',
    stream: false,
    requestId: 'req_short',
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(res.ok, true);
  assert.equal(res.route, 'pinned-proxy');
  assert.equal(seenUrls.length, 1);
  assert.ok(seenUrls[0].startsWith('https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy/v1beta/models/gemini-2.5-flash:generateContent'));
  assert.equal(seenSecrets[0], 'shared-secret');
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
    'Explain why the time period of a simple pendulum depends on length and gravitational acceleration rather than bob mass, including small-angle approximation sin(theta) ≈ theta and energy conservation.';

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'test-key',
      GEMINI_BACKUP_PROXY_URL: 'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy',
      AI_PROXY_SECRET: 'backup-secret',
    },
    model: 'gemini-2.5-flash',
    stream: false,
    requestId: 'req_long',
    cfColo: 'KHI',
    geminiPayload: {
      contents: [{ role: 'user', parts: [{ text: longQuestion }] }],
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

test('3. "Visual animation of pendulum" (streaming SSE) falls back to OpenRouter on HTTP 400 location error and returns valid Gemini SSE stream', async () => {
  const calls: string[] = [];
  const pendulumJson = JSON.stringify({
    type: 'visual',
    diagram: { width: 800, height: 600, points: { pivot: [400, 100], bob: [510, 420] }, elements: [] },
    answer: 'A simple pendulum oscillates under gravity with restoring torque.',
    spoken: 'A simple pendulum swings back and forth under gravity.',
  });

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('generativelanguage.googleapis.com')) {
      return new Response(LOCATION_400_BODY, {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: pendulumJson } }],
        usage: { prompt_tokens: 120, completion_tokens: 240, total_tokens: 360 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await callAiUpstream({
    env: {
      GEMINI_API_KEY: 'test-key',
      OPENROUTER_API_KEY: 'or-test-key',
      OPENROUTER_MODEL: 'google/gemini-2.5-flash',
    },
    model: 'gemini-2.5-flash',
    stream: true,
    requestId: 'req_pendulum',
    cfColo: 'HKG',
    geminiPayload: {
      systemInstruction: { parts: [{ text: 'Return valid JSON.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Visual animation of pendulum' }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1200 },
    },
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[1].startsWith('https://openrouter.ai/api/v1/chat/completions'));
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'openrouter');
  assert.equal(res.recoveredFromLocationError, true);
  assert.ok(res.response);
  const sseText = await res.response.text();
  assert.ok(sseText.startsWith('data: '));
  assert.ok(sseText.includes('pendulum'));
});

test('4. Forced failure (HTTP 400 location blocked with no backup) logs real error for admins and exposes friendly user message constant', async () => {
  const loggedErrors: string[] = [];
  const captureLogger = {
    info: () => {},
    warn: () => {},
    error: (...args: unknown[]) => loggedErrors.push(args.map(String).join(' ')),
  };

  const mockFetch: typeof fetch = async () =>
    new Response(LOCATION_400_BODY, {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

  const res = await callAiUpstream({
    env: { GEMINI_API_KEY: 'test-key' },
    model: 'gemini-2.5-flash',
    stream: false,
    requestId: 'req_forced_fail',
    cfColo: 'SIN',
    geminiPayload: {
      contents: [{ role: 'user', parts: [{ text: 'Forced failure check' }] }],
    },
    fetchImpl: mockFetch,
    logger: captureLogger,
  });

  assert.equal(res.ok, false);
  assert.equal(res.locationBlocked, true);
  assert.equal(isLocationNotSupportedError(400, LOCATION_400_BODY), true);
  assert.equal(FRIENDLY_AI_UNAVAILABLE_MESSAGE, 'AI is temporarily unavailable, try again');
  assert.ok(loggedErrors.some((line) => line.includes('User location is not supported')));
});

test('Proxy URL validator enforces external HTTPS and blocks SSRF private/loopback targets', () => {
  assert.equal(
    validateSafeProxyBaseUrl('https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy/'),
    'https://us-central1-boardly.cloudfunctions.net/geminiRegionProxy'
  );
  assert.equal(validateSafeProxyBaseUrl('http://us-central1-boardly.cloudfunctions.net/proxy'), '');
  assert.equal(validateSafeProxyBaseUrl('https://127.0.0.1/proxy'), '');
  assert.equal(validateSafeProxyBaseUrl('https://169.254.169.254/latest/meta-data'), '');
  assert.equal(validateSafeProxyBaseUrl('https://localhost:3000'), '');
});

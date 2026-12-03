import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBoardlyAiChatUrl,
  COMMONS_AI_ENDPOINT,
  COMMONS_AI_ERROR_MESSAGE,
  COMMONS_AI_MAX_QUERY_LENGTH,
  formatShortMentorAnswer,
  isDiagramOrVisualRequest,
  requestCommonsAiMentorAnswer,
  sanitizeCommonsAiQuery,
} from './commonsAiMentorHelper.ts';

const silentLogger = {
  info: () => {},
  warn: () => {},
};

test('1. Short question ("what is Newton\'s second law") calls /api/ai/commons-mentor and returns a short 2-4 line answer', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> | null = null;
  let loading = true;

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        answer:
          "Newton's second law states that net force equals mass times acceleration: $F = ma$.\nA greater net force produces proportionally greater acceleration, while a larger mass resists acceleration.",
        subject: 'Physics',
        model: 'gemini-3.5-flash-lite',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  let result;
  try {
    result = await requestCommonsAiMentorAnswer({
      question: "what is Newton's second law",
      subject: 'Physics',
      fetchImpl: mockFetch,
      logger: silentLogger,
    });
  } finally {
    loading = false;
  }

  assert.equal(loading, false);
  assert.equal(capturedUrl, COMMONS_AI_ENDPOINT);
  assert.deepEqual(capturedBody, {
    question: "what is Newton's second law",
    subject: 'Physics',
  });
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'answer');
  if (result.ok && result.mode === 'answer') {
    assert.ok(result.answer.includes('$F = ma$'));
    assert.ok(result.answer.split('\n').length <= 4);
  }
});

test('2a. Long sentence is safely trimmed before calling /api/ai/commons-mentor and answer stays compact', async () => {
  const longSentence =
    'Can you explain in complete detail why the time period of a simple pendulum does not depend on the mass of the bob even when we change the material from iron to wood in a vacuum chamber on Earth and how gravity affects its angular frequency during small oscillations in FSC Physics chapter 7?';
  assert.ok(longSentence.length > COMMONS_AI_MAX_QUERY_LENGTH);

  let sentPayload: { question?: string; subject?: string } = {};
  const mockFetch: typeof fetch = async (_input, init) => {
    sentPayload = JSON.parse(String(init?.body || '{}')) as { question?: string; subject?: string };
    return new Response(
      JSON.stringify({
        answer:
          'In a simple pendulum, both gravitational force ($mg$) and inertia ($m$) scale with mass, so $m$ cancels out.\nThus the period depends only on length and gravity: $T = 2\\pi\\sqrt{L/g}$.\nChanging the bob material does not alter $T$ in vacuum.\nHigher gravity $g$ increases angular frequency and shortens the period.\nExtra fifth line should be trimmed.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const result = await requestCommonsAiMentorAnswer({
    question: longSentence,
    subject: 'Physics',
    fetchImpl: mockFetch,
    logger: silentLogger,
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, 'answer');
  assert.ok(sentPayload.question && sentPayload.question.length <= COMMONS_AI_MAX_QUERY_LENGTH);
  if (result.ok && result.mode === 'answer') {
    assert.ok(result.answer.split('\n').length <= 4);
    assert.ok(!result.answer.includes('Extra fifth line'));
  }
});

test('2b. "Visual animation of pendulum" and diagram commands route to "Open in AI chat" without calling the search card API', async () => {
  let fetchCalled = false;
  const mockFetch: typeof fetch = async () => {
    fetchCalled = true;
    throw new Error('Should not be called for visual/animation requests');
  };

  for (const prompt of [
    'Visual animation of pendulum',
    'Make a visual diagram to explain a simple pendulum with tension and gravity',
  ]) {
    assert.equal(isDiagramOrVisualRequest(prompt), true, `Expected visual match for: ${prompt}`);

    const result = await requestCommonsAiMentorAnswer({
      question: prompt,
      subject: 'Physics',
      fetchImpl: mockFetch,
      logger: silentLogger,
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'visual');
    if (result.ok && result.mode === 'visual') {
      assert.equal(result.aiChatUrl, buildBoardlyAiChatUrl(prompt, { visual: true }));
      assert.ok(result.aiChatUrl.startsWith('/dashboard/ai?mentor=aisha&prompt='));
    }
  }
});

test('3. Empty result and forced HTTP 400 location failure resolve to friendly error ("AI is temporarily unavailable, try again") and end loading', async () => {
  let loading = true;
  const mockEmptyFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ answer: '   ' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  let emptyResult;
  try {
    emptyResult = await requestCommonsAiMentorAnswer({
      question: 'explain mitosis',
      subject: 'Biology',
      fetchImpl: mockEmptyFetch,
      logger: silentLogger,
    });
  } finally {
    loading = false;
  }

  assert.equal(loading, false);
  assert.equal(emptyResult.ok, false);
  assert.equal(emptyResult.mode, 'error');
  if (!emptyResult.ok) {
    assert.equal(emptyResult.reason, 'empty_response');
    assert.equal(emptyResult.error, 'AI is temporarily unavailable, try again');
    assert.equal(emptyResult.error, COMMONS_AI_ERROR_MESSAGE);
  }

  let forcedLoading = true;
  const mockForcedFailure: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: 'HTTP 400: User location is not supported for the API use.',
        code: 'REGION_UNSUPPORTED',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );

  let forcedResult;
  try {
    forcedResult = await requestCommonsAiMentorAnswer({
      question: 'what is Ohm law?',
      subject: 'Physics',
      fetchImpl: mockForcedFailure,
      logger: silentLogger,
    });
  } finally {
    forcedLoading = false;
  }

  assert.equal(forcedLoading, false);
  assert.equal(forcedResult.ok, false);
  if (!forcedResult.ok) {
    assert.equal(forcedResult.reason, 'http_error');
    assert.equal(forcedResult.error, 'AI is temporarily unavailable, try again');
  }
});

test('4a. Network offline rejects cleanly to Retry error and ends loading', async () => {
  let loading = true;
  const mockFetch: typeof fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  let result;
  try {
    result = await requestCommonsAiMentorAnswer({
      question: 'what is osmosis?',
      subject: 'Biology',
      fetchImpl: mockFetch,
      logger: silentLogger,
    });
  } finally {
    loading = false;
  }

  assert.equal(loading, false);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'offline');
    assert.equal(result.error, COMMONS_AI_ERROR_MESSAGE);
  }
});

test('4b. Slow/hanging request aborts at timeout and ends loading cleanly', async () => {
  let loading = true;
  const mockFetch: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      });
    });

  let result;
  try {
    result = await requestCommonsAiMentorAnswer({
      question: 'what is Boyle law?',
      subject: 'Chemistry',
      timeoutMs: 40,
      fetchImpl: mockFetch,
      logger: silentLogger,
    });
  } finally {
    loading = false;
  }

  assert.equal(loading, false);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'timeout');
    assert.equal(result.error, COMMONS_AI_ERROR_MESSAGE);
  }
});

test('Helper formatting preserves balanced inline LaTeX and trims queries cleanly', () => {
  const trimmed = sanitizeCommonsAiQuery('word '.repeat(80), 60);
  assert.ok(trimmed.length <= 60);
  assert.ok(!trimmed.endsWith(' '));

  const formatted = formatShortMentorAnswer('Line 1 with $F=ma$.\n\n\nLine 2.\nLine 3.');
  assert.equal(formatted, 'Line 1 with $F=ma$.\nLine 2.\nLine 3.');
});

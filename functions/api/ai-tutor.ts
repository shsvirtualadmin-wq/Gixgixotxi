import {
  buildAiFailurePayload,
  callAiUpstream,
  classifyAiError,
  FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  hasAnyAiProviderKey,
  resolveConfiguredAiModel,
  resolveConfiguredFallbackModels,
  sanitizeAiErrorDetail,
} from './aiGateway.js';

interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
  GEMINI_PROXY_BASE_URL?: string;
  GEMINI_BACKUP_PROXY_URL?: string;
  AI_PROXY_SECRET?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
}

interface ChatMessage {
  role: 'user' | 'model' | 'assistant';
  content: string;
}

interface RequestBody {
  message: string;
  history?: ChatMessage[];
  uid?: string;
}

const SYSTEM_PROMPT = `You are Boardy, the AI Tutor for Boardly (boardly.cfd), Pakistan's premier entrance test-prep platform for university entrance exams (FAST-NUCES, NUST NET, GIKI, LUMS, NED, MDCAT, ECAT, COMSATS, PIEAS).
Tone: Patient, encouraging, concise, highly focused on entrance test speed tricks, shortcuts, and avoiding common traps.
Math Formatting:
- Always use standard LaTeX math formatting.
- Use $...$ for inline math (e.g. $f(x) = x^2$, $\\theta = 45^\\circ$).
- Use $$...$$ for display equations (e.g. $$\\int x dx = \\frac{x^2}{2} + C$$).
- Always explain tricky steps and clarify negative marking risks (such as FAST-NUCES -0.25 penalty for wrong answers).
Keep explanations structured with numbered steps or bullet points.`;

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };

  try {
    const body = (await context.request.json()) as RequestBody;
    const userMessage = body.message?.trim();

    if (!userMessage) {
      return new Response(
        JSON.stringify(
          buildAiFailurePayload({
            stage: 'bad_request',
            code: 'EMPTY_MESSAGE',
            detail: 'Message cannot be empty.',
            friendlyMessage: 'Message cannot be empty',
            env: context.env,
          })
        ),
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }

    if (!hasAnyAiProviderKey(context.env)) {
      const classified = classifyAiError({ missingKey: true, env: context.env });
      console.error(
        `[AI Tutor] stage=${classified.stage} code=${classified.code} detail=${classified.detail}`
      );
      return new Response(
        JSON.stringify(
          buildAiFailurePayload({
            stage: classified.stage,
            code: classified.code,
            detail: classified.detail,
            env: context.env,
          })
        ),
        { status: 503, headers: corsHeaders }
      );
    }

    const contents = [];
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
    for (const h of history) {
      const text = String(h?.content || '').trim();
      if (!text) continue;
      contents.push({
        role: h.role === 'assistant' || h.role === 'model' ? 'model' : 'user',
        parts: [{ text }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: userMessage }],
    });
    while (contents.length > 0 && contents[0].role !== 'user') {
      contents.shift();
    }

    const modelsToTry = resolveConfiguredFallbackModels(context.env);
    const primaryModel = modelsToTry[0] || resolveConfiguredAiModel(context.env);
    const cfColo = String((context.request as Request & { cf?: { colo?: string } })?.cf?.colo || '');

    let lastStage = 'upstream_error';
    let lastCode = 'UPSTREAM_UNAVAILABLE';
    let lastDetail = '';
    let lastStatus = 502;
    let lastModel = primaryModel;

    for (const model of modelsToTry) {
      lastModel = model;
      const upstream = await callAiUpstream({
        env: context.env,
        model,
        stream: false,
        timeoutMs: 20_000,
        requestId: `tutor_${Date.now().toString(36)}`,
        cfColo,
        geminiPayload: {
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 1200,
          },
        },
      });

      if (upstream.ok && upstream.response) {
        const data = (await upstream.response.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const replyText =
          data.candidates?.[0]?.content?.parts
            ?.filter((p) => p && typeof p.text === 'string')
            .map((p) => p.text)
            .join('')
            .trim() || '';

        if (replyText) {
          return new Response(
            JSON.stringify({
              reply: replyText,
              model: upstream.model || model,
              timestamp: new Date().toISOString(),
            }),
            { status: 200, headers: corsHeaders }
          );
        }

        lastStage = 'upstream_error';
        lastCode = 'EMPTY_ANSWER';
        lastStatus = 502;
        lastDetail = `Model ${model} returned an empty response.`;
        console.error(`[AI Tutor] stage=upstream_error code=EMPTY_ANSWER model=${model} detail=${lastDetail}`);
        continue;
      }

      lastStage = upstream.stage || 'upstream_error';
      lastCode = upstream.code || 'UPSTREAM_UNAVAILABLE';
      lastStatus = upstream.status || 502;
      lastDetail = sanitizeAiErrorDetail(upstream.detail || upstream.upstreamMessage || '', context.env);
      if (
        lastStage === 'missing_key' ||
        lastStage === 'auth' ||
        lastStage === 'region_blocked' ||
        lastStage === 'bad_request'
      ) {
        break;
      }
    }

    const statusOut =
      lastStage === 'missing_key' || lastStage === 'region_blocked'
        ? 503
        : lastStage === 'timeout'
          ? 504
          : lastStage === 'quota'
            ? 429
            : lastStage === 'bad_request'
              ? 400
              : 502;

    console.error(
      `[AI Tutor] upstream failed stage=${lastStage} code=${lastCode} model=${lastModel} colo=${cfColo || 'unknown'} status=${lastStatus} detail=${lastDetail}`
    );
    return new Response(
      JSON.stringify(
        buildAiFailurePayload({
          stage: lastStage,
          code: lastCode,
          detail: lastDetail,
          friendlyMessage: FRIENDLY_AI_UNAVAILABLE_MESSAGE,
          env: context.env,
        })
      ),
      { status: statusOut, headers: corsHeaders }
    );
  } catch (err: unknown) {
    const detail = sanitizeAiErrorDetail(
      err instanceof Error ? err.message : String(err),
      context.env
    );
    console.error(`[AI Tutor] exception stage=upstream_error detail=${detail}`);
    return new Response(
      JSON.stringify(
        buildAiFailurePayload({
          stage: 'upstream_error',
          code: 'AI_INTERNAL_ERROR',
          detail,
          env: context.env,
        })
      ),
      {
        status: 502,
        headers: corsHeaders,
      }
    );
  }
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

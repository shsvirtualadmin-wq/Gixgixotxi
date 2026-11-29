import {
  callAiUpstream,
  FRIENDLY_AI_UNAVAILABLE_MESSAGE,
  hasAnyAiProviderKey,
} from './aiGateway.js';

interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  GEMINI_MODEL?: string;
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
      return new Response(JSON.stringify({ error: 'Message cannot be empty' }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    if (!hasAnyAiProviderKey(context.env)) {
      console.error('[AI Tutor] No server AI provider key/proxy configured.');
      return new Response(
        JSON.stringify({ error: FRIENDLY_AI_UNAVAILABLE_MESSAGE, code: 'AI_UNAVAILABLE' }),
        { status: 503, headers: corsHeaders }
      );
    }

    const contents = [];
    const history = body.history ?? [];
    for (const h of history) {
      contents.push({
        role: h.role === 'assistant' || h.role === 'model' ? 'model' : 'user',
        parts: [{ text: h.content }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: userMessage }],
    });

    const primaryModel = String(context.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const upstream = await callAiUpstream({
      env: context.env,
      model: primaryModel,
      stream: false,
      timeoutMs: 12_000,
      requestId: `tutor_${Date.now().toString(36)}`,
      cfColo: String((context.request as Request & { cf?: { colo?: string } })?.cf?.colo || ''),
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
            timestamp: new Date().toISOString(),
          }),
          { status: 200, headers: corsHeaders }
        );
      }
    }

    console.error(
      `[AI Tutor] upstream failed status=${upstream.status} locationBlocked=${upstream.locationBlocked} msg=${String(upstream.upstreamMessage || '').slice(0, 200)}`
    );
    return new Response(
      JSON.stringify({
        error: FRIENDLY_AI_UNAVAILABLE_MESSAGE,
        code: upstream.locationBlocked ? 'REGION_UNSUPPORTED' : 'UPSTREAM_UNAVAILABLE',
      }),
      { status: upstream.locationBlocked ? 503 : 502, headers: corsHeaders }
    );
  } catch (err: unknown) {
    console.error('[AI Tutor] exception:', err instanceof Error ? err.message : String(err));
    return new Response(JSON.stringify({ error: FRIENDLY_AI_UNAVAILABLE_MESSAGE }), {
      status: 502,
      headers: corsHeaders,
    });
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

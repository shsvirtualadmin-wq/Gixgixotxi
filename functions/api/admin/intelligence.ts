import { requireAdmin } from '../../_utils/adminRoleGate';
import { assistants, intelligencePolicy, isAssistantId } from '../../../src/lib/boardlyIntelligence/assistants';

type Env = NonNullable<Parameters<typeof requireAdmin>[0]['env']>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const gate = await requireAdmin({ request, env });
  if (!gate.ok) return gate.blockedResponse ?? json({ error: 'Forbidden' }, 403);
  const enabled = env.BOARDLY_INTELLIGENCE_ENABLED === 'true';
  if (request.method === 'GET') {
    return json({ policy: intelligencePolicy, enabled, assistants: Object.entries(assistants).map(([id, {name, specialty}]) => ({id, name, specialty})) });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!enabled) return json({ error: 'Intelligence testing is disabled' }, 503);
  const endpoint = env.BOARDLY_INFERENCE_URL;
  const secret = env.BOARDLY_INFERENCE_SECRET;
  const model = env.BOARDLY_INFERENCE_MODEL;
  if (!endpoint || !secret || !model) return json({ error: 'Self-hosted inference is not configured' }, 503);
  let url: URL;
  try { url = new URL(endpoint); } catch { return json({ error: 'Invalid inference configuration' }, 503); }
  if (url.protocol !== 'https:' || url.username || url.password) return json({ error: 'Secure inference endpoint required' }, 503);
  const raw = await request.text();
  if (raw.length > 16000) return json({ error: 'Request too large' }, 413);
  let body: { assistant?: unknown; message?: unknown };
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!body || !isAssistantId(body.assistant) || typeof body.message !== 'string' || !body.message.trim() || body.message.length > 8000) return json({ error: 'Invalid assistant or message' }, 400);
  try {
    const response = await fetch(url.toString(), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify({ model, stream: false, max_tokens: 1024, messages: [
        { role: 'system', content: assistants[body.assistant].instruction + ' You are in admin-only testing. You have no external action tools. Do not claim to perform actions.' },
        { role: 'user', content: body.message },
      ] }),
    });
    if (!response.ok) return json({ error: 'Inference unavailable' }, 502);
    const result = await response.json() as { choices?: { message?: { content?: unknown } }[] };
    const answer = result.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) return json({ error: 'Invalid inference response' }, 502);
    return json({ assistant: body.assistant, answer });
  } catch { return json({ error: 'Inference unavailable or timed out' }, 502); }
}

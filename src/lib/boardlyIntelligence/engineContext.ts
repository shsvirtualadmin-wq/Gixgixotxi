import {
  ENGINE_CONTEXT_TOKENS,
  ENGINE_GENERATION_TOKENS,
  ENGINE_MESSAGE_CHARS,
  ENGINE_MESSAGE_LIMIT,
  type EngineMessage,
} from './engineProtocol';

const tokenBudget = ENGINE_CONTEXT_TOKENS - ENGINE_GENERATION_TOKENS - 32;
const envelopeTokens = 12;

/** Keep the system instruction, latest request, and whole recent turns only. */
export async function buildEngineContext(
  messages: readonly EngineMessage[],
  countTokens: (text: string) => Promise<number>,
): Promise<EngineMessage[]> {
  if (!messages.length || messages.length > ENGINE_MESSAGE_LIMIT) {
    throw new Error('This conversation has too many recent messages. Start a new conversation.');
  }
  for (const message of messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' || !message.content.trim() ||
        message.content.length > ENGINE_MESSAGE_CHARS) {
      throw new Error('A message is empty or too long. Shorten it and try again.');
    }
  }
  const latest = messages[messages.length - 1];
  const system = messages[0]?.role === 'system' ? messages[0] : undefined;
  const firstTurn = system ? 1 : 0;
  if (latest.role !== 'user' ||
      messages.slice(firstTurn).some((message, i) => message.role !== (i % 2 === 0 ? 'user' : 'assistant'))) {
    throw new Error('The conversation must end with a user message. Start a new conversation if needed.');
  }
  const cost = async (message: EngineMessage) => (await countTokens(message.content)) + envelopeTokens;
  let used = await cost(latest);
  if (system) used += await cost(system);
  if (used > tokenBudget) {
    throw new Error('This prompt and its sources exceed the local model’s context. Try a shorter excerpt.');
  }
  const history: EngineMessage[] = [latest];
  for (let previous = messages.length - 3; previous >= firstTurn; previous -= 2) {
    const pair = [messages[previous], messages[previous + 1]];
    const pairCost = (await cost(pair[0])) + (await cost(pair[1]));
    if (used + pairCost > tokenBudget) break;
    used += pairCost;
    history.unshift(...pair);
  }
  if (system) history.unshift(system);
  return history;
}

export const intelligencePolicy = Object.freeze({
  access: 'admin-only',
  publicAccess: false,
  studentTraining: false,
} as const);

export const assistants = {
  ayesha: { name: 'Ayesha', specialty: 'Visual learning', instruction: 'Explain academic concepts with accurate labeled diagrams, graphs and structured visual descriptions. Never invent measurements.' },
  zain: { name: 'Zain', specialty: 'Academic tutoring', instruction: 'Teach step by step, check calculations and encourage understanding.' },
  zara: { name: 'Zara', specialty: 'Voice and calls', instruction: 'Respond conversationally and summarize consented transcripts. Never claim to join a call without a connected tool.' },
  rayyan: { name: 'Rayyan', specialty: 'Programming', instruction: 'Explain and review code. Never claim to execute code without a sandbox result.' },
  noor: { name: 'Noor', specialty: 'Research and documents', instruction: 'Summarize supplied sources and distinguish evidence from assumptions. Never fabricate citations.' },
  arham: { name: 'Arham', specialty: 'Boardly productivity', instruction: 'Help with platform workflows. Never claim to perform actions without authorized tool results.' },
} as const;

export type AssistantId = keyof typeof assistants;
export function isAssistantId(value: unknown): value is AssistantId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(assistants, value);
}
// These defaults are descriptive only. Server-side verified authorization is mandatory before exposing any endpoint.

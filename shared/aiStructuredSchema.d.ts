export { DIAGRAM_HEIGHT, DIAGRAM_MIN_FONT, DIAGRAM_PAD, DIAGRAM_WIDTH, latexToSvgUnicode, validateAndCompileDiagram } from './diagramEngine.js';
export const MENTOR_REQUIRED_PLAN: Readonly<Record<number,'free'|'pro'|'plus'>>;
export const MENTOR_STRUCTURED_TYPE: Readonly<Record<number, string>>;
export const MENTOR_META: ReadonlyArray<{id:number; slug:string; name:string; role:string; accent:string; requiredPlan:'free'|'pro'|'plus'}>;
export function cleanSpokenText(raw: unknown): string;
export function extractSpokenFromMessage(raw: unknown): string;
export function isRawJsonArtifactLine(raw: unknown): boolean;
export function looksLikeRawJsonText(raw: unknown): boolean;
export function normalizeVisualSubject(raw: unknown): string | undefined;
export interface StructuredAiPayload {
  type: string;
  svg?: string;
  diagramFallbackNote?: string;
  spoken?: string;
  [field: string]: unknown;
}
export function parseStructuredAiMessage(raw: unknown): StructuredAiPayload | null;
export function sanitizeTutorSvg(rawSvg: unknown): {valid:boolean; svg?:string; error?:string};
export function validateStructuredAiReply(rawText: unknown, opts?: {mentorId?:number; latestUserText?:string; depthId?:number}): {valid:boolean; payload?:StructuredAiPayload; svgFailed?:boolean; error?:string; parseError?:string; repaired?:boolean};
export function wrapPlainTextAsStructured(rawText: unknown, mentorId?: number): StructuredAiPayload;

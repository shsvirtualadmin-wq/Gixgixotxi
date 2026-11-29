export const DIAGRAM_WIDTH: number;
export const DIAGRAM_HEIGHT: number;
export const DIAGRAM_PAD: number;
export const DIAGRAM_MIN_FONT: number;
export const DIAGRAM_MAX_FONT: number;

export interface DiagramLabelRect {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
}

export interface CompiledDiagramResult {
  valid: boolean;
  svg?: string;
  error?: string;
  warnings: string[];
  reanchoredCount: number;
  clampedCount: number;
  labelRects?: DiagramLabelRect[];
  resolvedPoints?: Record<string, { x: number; y: number }>;
}

export function latexToSvgUnicode(raw: unknown): string;
export function validateAndCompileDiagram(rawDiagram: unknown): CompiledDiagramResult;

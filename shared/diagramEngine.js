/**
 * Boardly AI — Unified Anchored-Point SVG Diagram Engine
 *
 * Guarantees for EVERY subject (Physics, Chemistry, Biology, Math, Circuits, Graphs, Flowcharts):
 * 1. Single 800x600 coordinate system (preserveAspectRatio="xMidYMid meet"), zero CSS/SVG transforms.
 * 2. Anchored geometry: all shapes, arrows, arcs, curves, and labels resolve from ONE shared `points` map.
 * 3. LaTeX -> Unicode math text conversion (zero raw backslashes or `$` inside SVG `<text>`).
 * 4. Strict 5-layer draw order: background/axes -> structure -> shapes -> arrows/leaders -> labels on top.
 * 5. Automatic collinear arrow-vs-rod de-overlapping & shape-border trimming for arrows/bonds.
 * 6. Iterative label collision resolution against other labels, line/arrow segments, and shapes,
 *    strictly clamped inside the padded 800x600 viewBox.
 * 7. Mobile-safe minimum font size (34 SVG units in 800x600 -> >= 12.15px at 360px phone width).
 * 8. Validation safety net: clamps minor overflows, detects & re-anchors detached outlier shapes,
 *    and cleanly fails badly broken payloads so the UI shows a "Regenerate diagram" fallback.
 */

export const DIAGRAM_WIDTH = 800;
export const DIAGRAM_HEIGHT = 600;
export const DIAGRAM_PAD = 28;
export const DIAGRAM_MIN_FONT = 34; // 34 * (286 / 800) = 12.16px on a 360px phone screen
export const DIAGRAM_MAX_FONT = 44;

const SUPERSCRIPT_MAP = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const SUBSCRIPT_MAP = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

function toSuperscript(str) {
  let out = '';
  for (const ch of String(str)) {
    out += SUPERSCRIPT_MAP[ch] || ch;
  }
  return out;
}

function toSubscript(str) {
  let out = '';
  for (const ch of String(str)) {
    out += SUBSCRIPT_MAP[ch] || ch;
  }
  return out;
}

function formatChemFormula(inner) {
  return String(inner || '')
    .replace(/([A-Za-z)\]])(\d+)/g, (_, prefix, digits) => prefix + toSubscript(digits))
    .replace(/\^\{?([0-9+-]+)\}?/g, (_, sup) => toSuperscript(sup));
}

const LATEX_REPLACEMENTS = [
  [/\\rightleftharpoons\b/g, '⇌'],
  [/\\leftrightarrow\b/g, '↔'],
  [/\\Rightarrow\b/g, '⇒'],
  [/\\Leftarrow\b/g, '⇐'],
  [/\\rightarrow\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\to\b/g, '→'],
  [/\\degree\b/g, '°'],
  [/\^\\circ\b/g, '°'],
  [/\^\{\\circ\}/g, '°'],
  [/\\circ\b/g, '°'],
  [/\\theta\b/g, 'θ'],
  [/\\Theta\b/g, 'Θ'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\Gamma\b/g, 'Γ'],
  [/\\delta\b/g, 'δ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\varepsilon\b/g, 'ε'],
  [/\\epsilon\b/g, 'ε'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\ohm\b/g, 'Ω'],
  [/\\pi\b/g, 'π'],
  [/\\Pi\b/g, 'Π'],
  [/\\mu\b/g, 'μ'],
  [/\\lambda\b/g, 'λ'],
  [/\\Lambda\b/g, 'Λ'],
  [/\\varphi\b/g, 'φ'],
  [/\\phi\b/g, 'φ'],
  [/\\Phi\b/g, 'Φ'],
  [/\\psi\b/g, 'ψ'],
  [/\\sigma\b/g, 'σ'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\tau\b/g, 'τ'],
  [/\\rho\b/g, 'ρ'],
  [/\\eta\b/g, 'η'],
  [/\\nu\b/g, 'ν'],
  [/\\kappa\b/g, 'κ'],
  [/\\sin\b/g, 'sin'],
  [/\\cos\b/g, 'cos'],
  [/\\tan\b/g, 'tan'],
  [/\\cot\b/g, 'cot'],
  [/\\sec\b/g, 'sec'],
  [/\\csc\b/g, 'csc'],
  [/\\log\b/g, 'log'],
  [/\\ln\b/g, 'ln'],
  [/\\lim\b/g, 'lim'],
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\pm\b/g, '±'],
  [/\\mp\b/g, '∓'],
  [/\\approx\b/g, '≈'],
  [/\\neq\b/g, '≠'],
  [/\\ne\b/g, '≠'],
  [/\\leq\b/g, '≤'],
  [/\\le\b/g, '≤'],
  [/\\geq\b/g, '≥'],
  [/\\ge\b/g, '≥'],
  [/\\infty\b/g, '∞'],
  [/\\angle\b/g, '∠'],
  [/\\perp\b/g, '⊥'],
  [/\\parallel\b/g, '∥'],
  [/\\propto\b/g, '∝'],
  [/\\quad\b/g, ' '],
  [/\\qquad\b/g, ' '],
  [/\\,/g, ' '],
  [/\\;/g, ' '],
  [/\\:/g, ' '],
  [/\\!/g, ''],
  [/\\left/g, ''],
  [/\\right/g, ''],
];

/**
 * Converts common LaTeX math/chemistry notation to clean Unicode for SVG <text>.
 * Strips leftover backslashes, braces, and `$` delimiters.
 */
export function latexToSvgUnicode(raw) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).trim();
  if (!s) return '';

  // Remove math delimiters
  s = s.replace(/\$\$/g, '').replace(/\$/g, '');
  s = s.replace(/\\\(|\\\)|\\\[|\\\]/g, '');

  // Expand \ce{...}
  s = s.replace(/\\ce\{([^{}]+)\}/g, (_, inner) => formatChemFormula(inner));

  // Expand \frac{a}{b} -> a/b
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a, b) => `${a.trim()}/${b.trim()}`);
  }

  // Expand \sqrt{x} -> √(x) or √x
  s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_, inner) => {
    const t = inner.trim();
    return t.length <= 2 ? `√${t}` : `√(${t})`;
  });
  s = s.replace(/\\sqrt\b/g, '√');

  // Unwrap formatting macros \text{...}, \mathrm{...}, \mathbf{...}, \vec{...}, \hat{...}
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|vec|hat|bar|overline)\{([^{}]+)\}/g, '$1');
  }

  // Replace standard LaTeX symbols & functions
  for (const [re, rep] of LATEX_REPLACEMENTS) {
    s = s.replace(re, rep);
  }

  // Ensure readable spacing between trig functions and Greek symbols (e.g., sinθ -> sin θ)
  s = s.replace(/\b(sin|cos|tan|cot|sec|csc)([θαβγφω])/g, '$1 $2');

  // Superscripts: ^{...} then single-char ^x
  s = s.replace(/\^\{([^{}]+)\}/g, (_, inner) => toSuperscript(inner));
  s = s.replace(/\^([0-9+\-ni])/g, (_, ch) => toSuperscript(ch));

  // Subscripts: _{...} then single-char _x
  s = s.replace(/_\{([^{}]+)\}/g, (_, inner) => toSubscript(inner));
  s = s.replace(/_([0-9+\-aehijklmnoprstuvx])/g, (_, ch) => toSubscript(ch));

  // Strip any leftover unknown \command backslashes and braces
  s = s.replace(/\\([a-zA-Z]+)/g, '$1');
  s = s.replace(/[\\{}]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const NAMED_PALETTE = {
  ink: 'var(--ink)',
  text: 'var(--ink)',
  black: 'var(--ink)',
  muted: 'var(--mut)',
  mut: 'var(--mut)',
  gray: 'var(--mut)',
  grey: 'var(--mut)',
  card: 'var(--card)',
  red: '#d71921',
  blue: '#2f6bff',
  teal: '#0891b2',
  cyan: '#0891b2',
  green: '#16a34a',
  amber: '#f59e0b',
  orange: '#ea580c',
  purple: '#7c3aed',
  violet: '#7c3aed',
  pink: '#db2777',
};

function resolveColor(raw, fallback = 'var(--ink)') {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const c = raw.trim();
  const lower = c.toLowerCase();
  if (NAMED_PALETTE[lower]) return NAMED_PALETTE[lower];
  if (/^#[0-9a-f]{3,8}$/i.test(c)) return c;
  if (/^var\(--(?:ink|mut|card|line|ac|red|bg)\)$/i.test(c)) return c;
  if (/^rgba?\(\s*[\d.,\s%]+\s*\)$/i.test(c)) return c;
  return fallback;
}

function resolveFill(rawFill, strokeColor) {
  if (!rawFill || rawFill === 'none' || rawFill === 'transparent') return 'none';
  const lower = String(rawFill).trim().toLowerCase();
  if (lower === 'card') return 'var(--card)';
  if (lower === 'solid') return strokeColor;
  if (lower === 'tint' || lower === 'soft') {
    if (strokeColor.startsWith('#') && (strokeColor.length === 7 || strokeColor.length === 4)) {
      const hex =
        strokeColor.length === 4
          ? `#${strokeColor[1]}${strokeColor[1]}${strokeColor[2]}${strokeColor[2]}${strokeColor[3]}${strokeColor[3]}`
          : strokeColor;
      return `${hex}22`;
    }
    return 'rgba(128,128,128,0.12)';
  }
  return resolveColor(rawFill, 'none');
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function segmentIntersectsRect(x1, y1, x2, y2, rx, ry, rw, rh) {
  const minX = rx;
  const maxX = rx + rw;
  const minY = ry;
  const maxY = ry + rh;

  // Quick AABB reject
  if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX) return false;
  if (Math.max(y1, y2) < minY || Math.min(y1, y2) > maxY) return false;

  // Liang-Barsky clipping
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function estimateTextWidth(text, fontSize) {
  let units = 0;
  for (const ch of String(text || '')) {
    if (ch === ' ') units += 0.3;
    else if (/[ilI1.,:;|!']/.test(ch)) units += 0.34;
    else if (/[mwMWΩΔΘΦΣ]/.test(ch)) units += 0.78;
    else if (/[A-Z]/.test(ch)) units += 0.64;
    else units += 0.56;
  }
  return Math.max(fontSize * 0.8, units * fontSize);
}

function wrapLabelLines(text, maxWidth, fontSize, maxLines = 2) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (estimateTextWidth(clean, fontSize) <= maxWidth || maxLines <= 1) {
    return [clean];
  }
  const words = clean.split(/\s+/);
  if (words.length <= 1) return [clean];
  const lines = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (!cur || estimateTextWidth(next, fontSize) <= maxWidth) {
      cur = next;
    } else {
      lines.push(cur);
      cur = word;
      if (lines.length === maxLines - 1) {
        // Put remainder on last line
        const idx = words.indexOf(word);
        const rest = words.slice(idx).join(' ');
        lines.push(rest);
        cur = '';
        break;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

function parsePointTuple(raw) {
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  }
  return null;
}

function buildRotatedRectCorners(cx, cy, w, h, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = w / 2;
  const hh = h / 2;
  const local = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  return local.map(([lx, ly]) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  }));
}

function buildRotatedEllipsePath(cx, cy, rx, ry, angleDeg, segments = 32) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const lx = rx * Math.cos(t);
    const ly = ry * Math.sin(t);
    pts.push({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });
  }
  const d =
    pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ') + ' Z';
  return { d, pts };
}

/**
 * Catmull-Rom spline through exact points -> smooth cubic Bezier path in flat 800x600 space.
 */
function buildCatmullRomPath(pts) {
  if (pts.length < 2) return '';
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildArrowHeadPolygon(tipX, tipY, fromX, fromY, size = 14) {
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return '';
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const baseX = tipX - ux * size;
  const baseY = tipY - uy * size;
  const halfW = size * 0.44;
  const p1x = baseX + px * halfW;
  const p1y = baseY + py * halfW;
  const p2x = baseX - px * halfW;
  const p2y = baseY - py * halfW;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
}

/**
 * Ray-vs-shape boundary distance along unit direction (ux, uy) from the shape center.
 */
function boundaryDistanceForShape(shape, ux, uy) {
  if (!shape) return 0;
  if (shape.kind === 'circle') {
    return shape.r + 4;
  }
  if (shape.kind === 'ellipse') {
    const rad = ((shape.angle || 0) * Math.PI) / 180;
    const cos = Math.cos(-rad);
    const sin = Math.sin(-rad);
    const lx = ux * cos - uy * sin;
    const ly = ux * sin + uy * cos;
    const denom = Math.hypot(lx / Math.max(1, shape.rx), ly / Math.max(1, shape.ry));
    return denom > 1e-5 ? 1 / denom + 4 : 0;
  }
  if (shape.kind === 'rect') {
    const rad = ((shape.angle || 0) * Math.PI) / 180;
    const cos = Math.cos(-rad);
    const sin = Math.sin(-rad);
    const lx = Math.abs(ux * cos - uy * sin);
    const ly = Math.abs(ux * sin + uy * cos);
    const tx = lx > 1e-5 ? shape.w / 2 / lx : Infinity;
    const ty = ly > 1e-5 ? shape.h / 2 / ly : Infinity;
    const d = Math.min(tx, ty);
    return Number.isFinite(d) ? d + 4 : 0;
  }
  return 0;
}

/**
 * Build a schematic zigzag resistor path between p1 and p2 in flat 800x600 space.
 */
function buildResistorPath(p1, p2, teeth = 6, amp = 13) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 20) return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const lead = Math.min(len * 0.22, 26);
  const body = Math.max(16, len - lead * 2);
  const step = body / teeth;

  const pts = [
    p1,
    { x: p1.x + ux * lead, y: p1.y + uy * lead },
  ];
  for (let i = 0; i < teeth; i++) {
    const t = lead + step * (i + 0.5);
    const sign = i % 2 === 0 ? 1 : -1;
    pts.push({
      x: p1.x + ux * t + px * amp * sign,
      y: p1.y + uy * t + py * amp * sign,
    });
  }
  pts.push({ x: p1.x + ux * (len - lead), y: p1.y + uy * (len - lead) });
  pts.push(p2);
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

/**
 * Build schematic battery plates centered between p1 (positive) and p2 (negative).
 */
function buildBatteryElements(p1, p2, color, strokeWidth) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 16) return '';
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  const gap = Math.min(12, len * 0.16);
  const posX = midX - ux * gap;
  const posY = midY - uy * gap;
  const negX = midX + ux * gap;
  const negY = midY + uy * gap;
  const longHalf = 26;
  const shortHalf = 14;
  return [
    `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${posX.toFixed(1)}" y2="${posY.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`,
    `<line x1="${(posX - px * longHalf).toFixed(1)}" y1="${(posY - py * longHalf).toFixed(1)}" x2="${(posX + px * longHalf).toFixed(1)}" y2="${(posY + py * longHalf).toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth + 0.5}" stroke-linecap="round"/>`,
    `<line x1="${(negX - px * shortHalf).toFixed(1)}" y1="${(negY - py * shortHalf).toFixed(1)}" x2="${(negX + px * shortHalf).toFixed(1)}" y2="${(negY + py * shortHalf).toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth + 2.5}" stroke-linecap="round"/>`,
    `<line x1="${negX.toFixed(1)}" y1="${negY.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`,
  ].join('');
}

/**
 * Validates, repairs (clamping + outlier re-anchoring), resolves collisions, and compiles
 * a structured anchored-point diagram JSON object into a single flat 800x600 SVG.
 *
 * @param {object} rawDiagram
 * @returns {{
 *   valid: boolean,
 *   svg?: string,
 *   error?: string,
 *   warnings: string[],
 *   reanchoredCount: number,
 *   clampedCount: number,
 *   labelRects?: Array<{ text: string, x: number, y: number, w: number, h: number, fontSize: number }>,
 *   resolvedPoints?: Record<string, { x: number, y: number }>
 * }}
 */
export function validateAndCompileDiagram(rawDiagram) {
  const warnings = [];
  let clampedCount = 0;
  let reanchoredCount = 0;

  if (!rawDiagram || typeof rawDiagram !== 'object') {
    return { valid: false, error: 'Missing diagram object.', warnings, reanchoredCount, clampedCount };
  }

  const rawElements = Array.isArray(rawDiagram.elements) ? rawDiagram.elements : [];
  if (rawElements.length < 2) {
    return {
      valid: false,
      error: 'Diagram must contain at least 2 elements.',
      warnings,
      reanchoredCount,
      clampedCount,
    };
  }

  // Optional source scale normalization if AI declared a different source canvas (e.g. 400x300)
  const declaredW = Number(rawDiagram.width);
  const declaredH = Number(rawDiagram.height);
  const useScale =
    Number.isFinite(declaredW) &&
    Number.isFinite(declaredH) &&
    declaredW >= 100 &&
    declaredH >= 100 &&
    (Math.abs(declaredW - DIAGRAM_WIDTH) > 40 || Math.abs(declaredH - DIAGRAM_HEIGHT) > 40);
  const scaleX = useScale ? DIAGRAM_WIDTH / declaredW : 1;
  const scaleY = useScale ? DIAGRAM_HEIGHT / declaredH : 1;
  const uniformScale = Math.min(scaleX, scaleY);
  const offsetX = useScale ? (DIAGRAM_WIDTH - declaredW * uniformScale) / 2 : 0;
  const offsetY = useScale ? (DIAGRAM_HEIGHT - declaredH * uniformScale) / 2 : 0;

  const transformCoord = (x, y) => ({
    x: useScale ? x * uniformScale + offsetX : x,
    y: useScale ? y * uniformScale + offsetY : y,
  });

  // 1. Parse and validate the shared `points` dictionary (and schema-friendly `pointList` array)
  const rawPoints = {};
  if (rawDiagram.points && typeof rawDiagram.points === 'object' && !Array.isArray(rawDiagram.points)) {
    Object.assign(rawPoints, rawDiagram.points);
  }
  const arraySources = [
    Array.isArray(rawDiagram.pointList) ? rawDiagram.pointList : [],
    Array.isArray(rawDiagram.points) ? rawDiagram.points : [],
  ];
  for (const list of arraySources) {
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const name = String(entry.name || entry.id || entry.key || '').trim();
      if (!name) continue;
      const pt = parsePointTuple(entry.coords ?? entry.pos ?? entry);
      if (pt) {
        rawPoints[name] = [pt.x, pt.y];
      }
    }
  }

  const resolvedPoints = {};
  let totalPoints = 0;
  let severeOutOfBoundsPoints = 0;

  for (const [key, val] of Object.entries(rawPoints)) {
    const pt = parsePointTuple(val);
    if (!pt) {
      severeOutOfBoundsPoints += 1;
      warnings.push(`Invalid coordinate for point "${key}".`);
      continue;
    }
    totalPoints += 1;
    const scaled = transformCoord(pt.x, pt.y);
    if (
      scaled.x < -300 ||
      scaled.x > DIAGRAM_WIDTH + 300 ||
      scaled.y < -300 ||
      scaled.y > DIAGRAM_HEIGHT + 300
    ) {
      severeOutOfBoundsPoints += 1;
      warnings.push(`Point "${key}" is severely outside the 800x600 canvas.`);
      continue;
    }
    const cx = clamp(scaled.x, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD);
    const cy = clamp(scaled.y, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD);
    if (cx !== scaled.x || cy !== scaled.y) {
      clampedCount += 1;
      warnings.push(`Clamped point "${key}" inside canvas bounds.`);
    }
    resolvedPoints[key] = { x: cx, y: cy };
  }

  if (totalPoints > 0 && severeOutOfBoundsPoints > Math.max(1, totalPoints * 0.45)) {
    return {
      valid: false,
      error: 'Too many diagram points are far outside the 800x600 canvas.',
      warnings,
      reanchoredCount,
      clampedCount,
    };
  }

  let severeElementErrors = 0;
  const resolvePointRef = (ref, allowOffsetObj = null) => {
    let base = null;
    if (typeof ref === 'string' && resolvedPoints[ref]) {
      base = { ...resolvedPoints[ref], refName: ref };
    } else {
      const tuple = parsePointTuple(ref);
      if (tuple) {
        const scaled = transformCoord(tuple.x, tuple.y);
        if (
          scaled.x < -300 ||
          scaled.x > DIAGRAM_WIDTH + 300 ||
          scaled.y < -300 ||
          scaled.y > DIAGRAM_HEIGHT + 300
        ) {
          severeElementErrors += 1;
          return null;
        }
        const cx = clamp(scaled.x, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD);
        const cy = clamp(scaled.y, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD);
        if (cx !== scaled.x || cy !== scaled.y) clampedCount += 1;
        base = { x: cx, y: cy, refName: null };
      }
    }
    if (!base) return null;
    if (allowOffsetObj) {
      const dx = Number(allowOffsetObj.dx || 0) * uniformScale;
      const dy = Number(allowOffsetObj.dy || 0) * uniformScale;
      if (Number.isFinite(dx) && Number.isFinite(dy) && (dx !== 0 || dy !== 0)) {
        const nx = clamp(base.x + dx, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD);
        const ny = clamp(base.y + dy, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD);
        return { x: nx, y: ny, refName: null };
      }
    }
    return base;
  };

  // 2. Parse all elements into normalized geometric records
  const bgItems = [];
  const structItems = [];
  const shapeItems = [];
  const arrowItems = [];
  const calloutItems = [];
  const standaloneLabels = [];
  const arcItems = [];

  // Track shapes anchored to a named point for arrow/bond border trimming
  const shapeAtPoint = new Map();

  for (const el of rawElements.slice(0, 80)) {
    if (!el || typeof el !== 'object') continue;
    const kind = String(el.kind || el.type || '').trim().toLowerCase();
    const color = resolveColor(el.color || el.stroke, 'var(--ink)');
    const strokeWidth = clamp(Number(el.strokeWidth ?? 3) || 3, 1.5, 8);
    const dashed = Boolean(el.dashed);
    const layer = String(el.layer || '').trim().toLowerCase();
    const labelText = latexToSvgUnicode(el.label || el.text || '');

    if (kind === 'line' || kind === 'segment' || kind === 'rod' || kind === 'wire' || kind === 'bond') {
      const p1 = resolvePointRef(el.from);
      const p2 = resolvePointRef(el.to);
      if (!p1 || !p2) {
        severeElementErrors += 1;
        continue;
      }
      const item = {
        kind: 'line',
        p1,
        p2,
        fromRef: p1.refName,
        toRef: p2.refName,
        color,
        strokeWidth,
        dashed,
        double: Boolean(el.double),
        zigzag: Boolean(el.zigzag),
        isBond: kind === 'bond' || Boolean(el.trimToShapes),
        layer: layer || (dashed ? 'background' : 'structure'),
        label: labelText,
      };
      if (item.layer === 'background' || item.layer === 'grid' || item.layer === 'axes') {
        bgItems.push(item);
      } else {
        structItems.push(item);
      }
      continue;
    }

    if (kind === 'resistor' || kind === 'battery' || kind === 'lens' || kind === 'ceiling') {
      if (kind === 'resistor' || kind === 'battery') {
        const p1 = resolvePointRef(el.from);
        const p2 = resolvePointRef(el.to);
        if (!p1 || !p2) {
          severeElementErrors += 1;
          continue;
        }
        structItems.push({
          kind,
          p1,
          p2,
          color,
          strokeWidth,
          label: labelText,
        });
      } else if (kind === 'lens') {
        const center = resolvePointRef(el.at || el.center);
        if (!center) {
          severeElementErrors += 1;
          continue;
        }
        const h = clamp(Number(el.h || el.height || 260) * uniformScale, 80, 480);
        const w = clamp(Number(el.w || el.width || 44) * uniformScale, 18, 90);
        structItems.push({
          kind: 'lens',
          cx: center.x,
          cy: center.y,
          w,
          h,
          concave: Boolean(el.concave),
          color: resolveColor(el.color || el.stroke, '#0891b2'),
          strokeWidth,
          label: labelText,
        });
      } else if (kind === 'ceiling') {
        const center = resolvePointRef(el.at || el.center);
        const p1 = el.from ? resolvePointRef(el.from) : center ? { x: clamp(center.x - 90, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD), y: center.y } : null;
        const p2 = el.to ? resolvePointRef(el.to) : center ? { x: clamp(center.x + 90, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD), y: center.y } : null;
        if (!p1 || !p2) {
          severeElementErrors += 1;
          continue;
        }
        structItems.push({
          kind: 'ceiling',
          p1,
          p2,
          color,
          strokeWidth,
          label: labelText,
        });
      }
      continue;
    }

    if (kind === 'arrow' || kind === 'vector' || kind === 'ray') {
      const p1 = resolvePointRef(el.from);
      if (!p1) {
        severeElementErrors += 1;
        continue;
      }
      let p2 = null;
      if (el.to !== undefined && el.to !== null) {
        const target = resolvePointRef(el.to);
        if (!target) {
          severeElementErrors += 1;
          continue;
        }
        if (Number.isFinite(Number(el.length)) && Number(el.length) > 0) {
          const d = dist(p1, target);
          if (d > 1e-4) {
            const len = Number(el.length) * uniformScale;
            p2 = {
              x: clamp(p1.x + ((target.x - p1.x) / d) * len, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD),
              y: clamp(p1.y + ((target.y - p1.y) / d) * len, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD),
              refName: null,
            };
          }
        } else {
          p2 = target;
        }
      } else if (el.dirFrom !== undefined && Number.isFinite(Number(el.length))) {
        const src = resolvePointRef(el.dirFrom);
        if (src) {
          const d = dist(src, p1);
          if (d > 1e-4) {
            const len = Number(el.length) * uniformScale;
            p2 = {
              x: clamp(p1.x + ((p1.x - src.x) / d) * len, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD),
              y: clamp(p1.y + ((p1.y - src.y) / d) * len, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD),
              refName: null,
            };
          }
        }
      } else if (Number.isFinite(Number(el.dx)) || Number.isFinite(Number(el.dy))) {
        const dx = Number(el.dx || 0) * uniformScale;
        const dy = Number(el.dy || 0) * uniformScale;
        p2 = {
          x: clamp(p1.x + dx, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD),
          y: clamp(p1.y + dy, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD),
          refName: null,
        };
      }
      if (!p2 || dist(p1, p2) < 4) {
        severeElementErrors += 1;
        continue;
      }
      const arrowObj = {
        kind: 'arrow',
        p1,
        p2,
        fromRef: p1.refName,
        toRef: p2.refName,
        color: resolveColor(el.color || el.stroke, '#d71921'),
        strokeWidth,
        dashed,
        doubleHeaded: Boolean(el.doubleHeaded || el.bidirectional),
        isAxis: layer === 'axes' || layer === 'background' || Boolean(el.isAxis),
        label: labelText,
        trimEnds: el.trimEnds !== false && layer !== 'axes',
      };
      if (arrowObj.isAxis) {
        bgItems.push(arrowObj);
      } else {
        arrowItems.push(arrowObj);
      }
      continue;
    }

    if (kind === 'circle' || kind === 'dot' || kind === 'node' || kind === 'atom') {
      const center = resolvePointRef(el.at || el.center || (el.x !== undefined ? [el.x, el.y] : null));
      if (!center) {
        severeElementErrors += 1;
        continue;
      }
      const defaultR = kind === 'dot' ? 7 : 28;
      const r = clamp(Number(el.r ?? defaultR) * uniformScale, 4, 220);
      const fill = resolveFill(
        el.fill !== undefined ? el.fill : kind === 'dot' ? 'solid' : 'tint',
        color
      );
      const shape = {
        kind: 'circle',
        cx: center.x,
        cy: center.y,
        r,
        refName: center.refName,
        color,
        fill,
        strokeWidth,
        dashed,
        label: labelText,
      };
      shapeItems.push(shape);
      if (center.refName && r >= 12) shapeAtPoint.set(center.refName, shape);
      continue;
    }

    if (kind === 'ellipse') {
      const center = resolvePointRef(el.at || el.center);
      if (!center) {
        severeElementErrors += 1;
        continue;
      }
      const rx = clamp(Number(el.rx ?? 70) * uniformScale, 10, 340);
      const ry = clamp(Number(el.ry ?? 45) * uniformScale, 10, 260);
      const angle = Number.isFinite(Number(el.angle)) ? Number(el.angle) : 0;
      const fill = resolveFill(el.fill !== undefined ? el.fill : 'tint', color);
      const shape = {
        kind: 'ellipse',
        cx: center.x,
        cy: center.y,
        rx,
        ry,
        angle,
        refName: center.refName,
        color,
        fill,
        strokeWidth,
        dashed,
        layer: layer || (rx > 150 || ry > 120 ? 'structure' : 'shapes'),
        label: labelText,
      };
      if (shape.layer === 'structure') {
        structItems.push(shape);
      } else {
        shapeItems.push(shape);
        if (center.refName) shapeAtPoint.set(center.refName, shape);
      }
      continue;
    }

    if (kind === 'rect' || kind === 'box' || kind === 'block') {
      let cx;
      let cy;
      let refName = null;
      const w = clamp(Number(el.w ?? el.width ?? 160) * uniformScale, 20, 680);
      const h = clamp(Number(el.h ?? el.height ?? 68) * uniformScale, 20, 480);
      if (el.at || el.center) {
        const pt = resolvePointRef(el.at || el.center);
        if (!pt) {
          severeElementErrors += 1;
          continue;
        }
        cx = pt.x;
        cy = pt.y;
        refName = pt.refName;
      } else if (Number.isFinite(Number(el.x)) && Number.isFinite(Number(el.y))) {
        const tl = transformCoord(Number(el.x), Number(el.y));
        cx = clamp(tl.x + w / 2, DIAGRAM_PAD + w / 2, DIAGRAM_WIDTH - DIAGRAM_PAD - w / 2);
        cy = clamp(tl.y + h / 2, DIAGRAM_PAD + h / 2, DIAGRAM_HEIGHT - DIAGRAM_PAD - h / 2);
      } else {
        severeElementErrors += 1;
        continue;
      }
      const rx = clamp(Number(el.rx ?? 12) * uniformScale, 0, Math.min(w, h) / 2);
      const angle = Number.isFinite(Number(el.angle)) ? Number(el.angle) : 0;
      const fill = resolveFill(el.fill !== undefined ? el.fill : 'card', color);
      const shape = {
        kind: 'rect',
        cx,
        cy,
        w,
        h,
        rx,
        angle,
        refName,
        color,
        fill,
        strokeWidth,
        dashed,
        layer: layer || (w > 340 && h > 240 ? 'structure' : 'shapes'),
        label: labelText,
      };
      if (shape.layer === 'structure') {
        structItems.push(shape);
      } else {
        shapeItems.push(shape);
        if (refName) shapeAtPoint.set(refName, shape);
      }
      continue;
    }

    if (kind === 'polygon' || kind === 'diamond') {
      let pts = [];
      let refName = null;
      if (kind === 'diamond' && (el.at || el.center)) {
        const c = resolvePointRef(el.at || el.center);
        if (!c) {
          severeElementErrors += 1;
          continue;
        }
        const hw = clamp(Number(el.w ?? 180) * uniformScale, 40, 360) / 2;
        const hh = clamp(Number(el.h ?? 96) * uniformScale, 40, 220) / 2;
        pts = [
          { x: c.x, y: c.y - hh },
          { x: c.x + hw, y: c.y },
          { x: c.x, y: c.y + hh },
          { x: c.x - hw, y: c.y },
        ];
        refName = c.refName;
        if (refName) {
          shapeAtPoint.set(refName, { kind: 'rect', cx: c.x, cy: c.y, w: hw * 1.85, h: hh * 1.85, angle: 0 });
        }
      } else if (Array.isArray(el.points)) {
        pts = el.points.map((p) => resolvePointRef(p)).filter(Boolean);
      }
      if (pts.length < 3) {
        severeElementErrors += 1;
        continue;
      }
      const fill = resolveFill(el.fill !== undefined ? el.fill : 'tint', color);
      const polyObj = {
        kind: 'polygon',
        pts,
        refName,
        color,
        fill,
        strokeWidth,
        dashed,
        label: labelText,
      };
      if (kind === 'diamond' || layer === 'shapes') {
        shapeItems.push(polyObj);
      } else {
        structItems.push(polyObj);
      }
      continue;
    }

    if (kind === 'polyline' || kind === 'curve') {
      const pts = Array.isArray(el.points)
        ? el.points.map((p) => resolvePointRef(p)).filter(Boolean)
        : [];
      if (pts.length < 2) {
        severeElementErrors += 1;
        continue;
      }
      const item = {
        kind,
        pts,
        color,
        strokeWidth,
        dashed,
        arrowEnd: Boolean(el.arrowEnd),
        layer: layer || 'structure',
        label: labelText,
      };
      if (item.layer === 'arrows' || item.arrowEnd) {
        arrowItems.push(item);
      } else {
        structItems.push(item);
      }
      continue;
    }

    if (kind === 'arc') {
      const center = resolvePointRef(el.center || el.at);
      if (!center) {
        severeElementErrors += 1;
        continue;
      }
      const radius = clamp(Number(el.radius ?? el.r ?? 68) * uniformScale, 18, 220);
      let startRad = 0;
      let endRad = Math.PI / 4;
      if (el.from && el.to) {
        const pA = resolvePointRef(el.from);
        const pB = resolvePointRef(el.to);
        if (pA && pB) {
          startRad = Math.atan2(pA.y - center.y, pA.x - center.x);
          endRad = Math.atan2(pB.y - center.y, pB.x - center.x);
          // Choose shortest sweep between rays
          let diff = endRad - startRad;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          endRad = startRad + diff;
        }
      } else if (Number.isFinite(Number(el.startDeg)) && Number.isFinite(Number(el.endDeg))) {
        startRad = (Number(el.startDeg) * Math.PI) / 180;
        endRad = (Number(el.endDeg) * Math.PI) / 180;
      }
      arcItems.push({
        kind: 'arc',
        cx: center.x,
        cy: center.y,
        r: radius,
        startRad,
        endRad,
        color: resolveColor(el.color || el.stroke, '#f59e0b'),
        strokeWidth: clamp(Number(el.strokeWidth ?? 2.5), 1.5, 5),
        dashed,
        label: labelText,
      });
      continue;
    }

    if (kind === 'callout') {
      const target = resolvePointRef(el.target || el.from);
      if (!target || !labelText) {
        severeElementErrors += 1;
        continue;
      }
      const at = el.at ? resolvePointRef(el.at) : null;
      calloutItems.push({
        kind: 'callout',
        target,
        at,
        color: resolveColor(el.color, 'var(--ink)'),
        label: labelText,
      });
      continue;
    }

    if (kind === 'label' || kind === 'text') {
      const pt = resolvePointRef(el.at || (el.x !== undefined ? [el.x, el.y] : null), el);
      if (!pt || !labelText) continue;
      standaloneLabels.push({
        text: labelText,
        x: pt.x,
        y: pt.y,
        color: resolveColor(el.color || el.fill, 'var(--ink)'),
        fontSize: clamp(Number(el.fontSize || DIAGRAM_MIN_FONT), DIAGRAM_MIN_FONT, DIAGRAM_MAX_FONT),
        align: el.align || 'middle',
      });
      continue;
    }
  }

  const totalGeomCount =
    bgItems.length +
    structItems.length +
    shapeItems.length +
    arrowItems.length +
    arcItems.length +
    calloutItems.length;

  if (totalGeomCount < 2 || severeElementErrors > Math.max(3, rawElements.length * 0.5)) {
    return {
      valid: false,
      error: 'Diagram failed geometric validation (too few valid elements or severe coordinate errors).',
      warnings,
      reanchoredCount,
      clampedCount,
    };
  }

  // 3. Outlier detection & automatic re-anchoring for detached shapes
  // Gather all anchor endpoints from structural lines, arrows, polylines, and curves
  const anchorEndpoints = [];
  const collectAnchors = (arr) => {
    for (const item of arr) {
      if (item.p1 && item.p2) {
        anchorEndpoints.push(item.p1, item.p2);
      } else if (Array.isArray(item.pts)) {
        for (const p of item.pts) anchorEndpoints.push(p);
      }
    }
  };
  collectAnchors(structItems);
  collectAnchors(arrowItems);
  collectAnchors(bgItems);

  // Build list of geometric centers for pairwise distance check
  if (shapeItems.length >= 1 && anchorEndpoints.length >= 2) {
    // Identify open endpoints (endpoints with degree 1 that don't already have a shape)
    const openEndpoints = anchorEndpoints.filter((ep) => {
      const touchesOtherShape = shapeItems.some(
        (sh) =>
          sh.kind === 'circle' || sh.kind === 'rect' || sh.kind === 'ellipse'
            ? Math.hypot(sh.cx - ep.x, sh.cy - ep.y) <= (sh.r || Math.max(sh.w || 0, sh.h || 0) / 2) + 20
            : false
      );
      return !touchesOtherShape;
    });

    for (const sh of shapeItems) {
      if (sh.kind !== 'circle' && sh.kind !== 'rect' && sh.kind !== 'ellipse') continue;
      // Compute nearest distance from this shape to any line/arrow segment or other shape
      let minD = Infinity;
      const radius = sh.kind === 'circle' ? sh.r : sh.kind === 'rect' ? Math.hypot(sh.w, sh.h) / 2 : Math.max(sh.rx, sh.ry);

      for (const list of [structItems, arrowItems, bgItems]) {
        for (const item of list) {
          if (item.p1 && item.p2) {
            minD = Math.min(minD, pointToSegmentDist(sh.cx, sh.cy, item.p1.x, item.p1.y, item.p2.x, item.p2.y));
          } else if (Array.isArray(item.pts)) {
            for (let i = 0; i < item.pts.length - 1; i++) {
              minD = Math.min(
                minD,
                pointToSegmentDist(sh.cx, sh.cy, item.pts[i].x, item.pts[i].y, item.pts[i + 1].x, item.pts[i + 1].y)
              );
            }
          } else if (item.kind === 'ellipse' || item.kind === 'rect') {
            minD = Math.min(minD, Math.hypot(sh.cx - item.cx, sh.cy - item.cy));
          }
        }
      }
      for (const other of shapeItems) {
        if (other === sh) continue;
        if (other.cx !== undefined && other.cy !== undefined) {
          minD = Math.min(minD, Math.hypot(sh.cx - other.cx, sh.cy - other.cy));
        }
      }

      // If detached far (> 145px beyond its own radius) from EVERY other element, re-anchor to nearest open endpoint
      if (minD > radius + 145) {
        const candidates = openEndpoints.length > 0 ? openEndpoints : anchorEndpoints;
        let bestEp = null;
        let bestDist = Infinity;
        for (const ep of candidates) {
          const d = Math.hypot(sh.cx - ep.x, sh.cy - ep.y);
          if (d < bestDist) {
            bestDist = d;
            bestEp = ep;
          }
        }
        if (bestEp) {
          sh.cx = bestEp.x;
          sh.cy = bestEp.y;
          reanchoredCount += 1;
          warnings.push(`Re-anchored detached ${sh.kind}${sh.label ? ` "${sh.label}"` : ''} to nearest connected point.`);
        }
      }
    }
  }

  // Compute global diagram centroid (used to bias outward label nudging & arrow offsets)
  const centroidPts = [];
  for (const list of [structItems, shapeItems, arrowItems]) {
    for (const item of list) {
      if (item.p1 && item.p2) {
        centroidPts.push(item.p1, item.p2);
      } else if (item.cx !== undefined && item.cy !== undefined) {
        centroidPts.push({ x: item.cx, y: item.cy });
      } else if (Array.isArray(item.pts)) {
        centroidPts.push(...item.pts);
      }
    }
  }
  const centroid = centroidPts.length
    ? {
        x: centroidPts.reduce((acc, p) => acc + p.x, 0) / centroidPts.length,
        y: centroidPts.reduce((acc, p) => acc + p.y, 0) / centroidPts.length,
      }
    : { x: DIAGRAM_WIDTH / 2, y: DIAGRAM_HEIGHT / 2 };

  // 4. Trim arrows & chemical bonds to shape edges + de-overlap arrows collinear with structural rods
  const structuralSegments = [];
  for (const item of structItems) {
    if (item.kind === 'line' && item.p1 && item.p2) {
      // Trim chemical bonds to atom circle edges
      if (item.isBond) {
        const s1 = item.fromRef ? shapeAtPoint.get(item.fromRef) : null;
        const s2 = item.toRef ? shapeAtPoint.get(item.toRef) : null;
        const d = dist(item.p1, item.p2);
        if (d > 10) {
          const ux = (item.p2.x - item.p1.x) / d;
          const uy = (item.p2.y - item.p1.y) / d;
          const t1 = s1 ? boundaryDistanceForShape(s1, ux, uy) : 0;
          const t2 = s2 ? boundaryDistanceForShape(s2, -ux, -uy) : 0;
          if (t1 + t2 < d - 8) {
            item.drawP1 = { x: item.p1.x + ux * t1, y: item.p1.y + uy * t1 };
            item.drawP2 = { x: item.p2.x - ux * t2, y: item.p2.y - uy * t2 };
          }
        }
      }
      const dp1 = item.drawP1 || item.p1;
      const dp2 = item.drawP2 || item.p2;
      structuralSegments.push({ x1: dp1.x, y1: dp1.y, x2: dp2.x, y2: dp2.y });
    }
  }

  for (const arr of arrowItems) {
    if (arr.kind !== 'arrow') continue;
    let p1 = { ...arr.p1 };
    let p2 = { ...arr.p2 };
    const fullLen = dist(p1, p2);
    if (fullLen < 4) continue;
    const ux = (p2.x - p1.x) / fullLen;
    const uy = (p2.y - p1.y) / fullLen;

    // Trim arrow ends cleanly to anchored shape boundaries (e.g., flowchart boxes, bob circle)
    if (arr.trimEnds) {
      const startShape = arr.fromRef ? shapeAtPoint.get(arr.fromRef) : null;
      const endShape = arr.toRef ? shapeAtPoint.get(arr.toRef) : null;
      const t1 = startShape ? boundaryDistanceForShape(startShape, ux, uy) : 0;
      const t2 = endShape ? boundaryDistanceForShape(endShape, -ux, -uy) : 0;
      if (t1 + t2 < fullLen - 16) {
        p1 = { x: p1.x + ux * t1, y: p1.y + uy * t1 };
        p2 = { x: p2.x - ux * t2, y: p2.y - uy * t2 };
      }
    }

    // Collinear de-overlapping: if an arrow lies directly over a structural line/rod (e.g. Tension T over pendulum rod),
    // shift it parallel by 22px outward so BOTH the rod AND the force vector are 100% visible!
    for (const seg of structuralSegments) {
      const sdx = seg.x2 - seg.x1;
      const sdy = seg.y2 - seg.y1;
      const slen = Math.hypot(sdx, sdy);
      if (slen < 12) continue;
      const sux = sdx / slen;
      const suy = sdy / slen;
      const cosAngle = Math.abs(ux * sux + uy * suy);
      if (cosAngle > 0.97) {
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const dMid = pointToSegmentDist(midX, midY, seg.x1, seg.y1, seg.x2, seg.y2);
        if (dMid < 14) {
          // Perpendicular unit vector biased away from diagram centroid
          let nx = -uy;
          let ny = ux;
          const outDot = (midX + nx * 20 - centroid.x) ** 2 + (midY + ny * 20 - centroid.y) ** 2;
          const inDot = (midX - nx * 20 - centroid.x) ** 2 + (midY - ny * 20 - centroid.y) ** 2;
          if (inDot > outDot) {
            nx = -nx;
            ny = -ny;
          }
          const shift = 22;
          p1 = { x: clamp(p1.x + nx * shift, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD), y: clamp(p1.y + ny * shift, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD) };
          p2 = { x: clamp(p2.x + nx * shift, DIAGRAM_PAD, DIAGRAM_WIDTH - DIAGRAM_PAD), y: clamp(p2.y + ny * shift, DIAGRAM_PAD, DIAGRAM_HEIGHT - DIAGRAM_PAD) };
          break;
        }
      }
    }

    arr.drawP1 = p1;
    arr.drawP2 = p2;
  }

  // 5. Collect ALL obstacle segments (lines, arrows, polylines, curves) for label collision detection
  const obstacleSegments = [];
  const addSeg = (x1, y1, x2, y2) => {
    if (Math.hypot(x2 - x1, y2 - y1) >= 6) obstacleSegments.push({ x1, y1, x2, y2 });
  };
  for (const list of [bgItems, structItems, arrowItems]) {
    for (const item of list) {
      if (item.drawP1 && item.drawP2) {
        addSeg(item.drawP1.x, item.drawP1.y, item.drawP2.x, item.drawP2.y);
      } else if (item.p1 && item.p2) {
        addSeg(item.p1.x, item.p1.y, item.p2.x, item.p2.y);
      } else if (Array.isArray(item.pts)) {
        for (let i = 0; i < item.pts.length - 1; i++) {
          addSeg(item.pts[i].x, item.pts[i].y, item.pts[i + 1].x, item.pts[i + 1].y);
        }
      }
    }
  }

  // 6. Gather ALL labels (locked inside-shape labels + floating labels) and run collision resolution
  const labels = [];

  // Helper: pick an outward normal offset from a segment
  const offsetFromSegment = (p1, p2, offsetDist = 30) => {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const dPlus = Math.hypot(mx + nx * offsetDist - centroid.x, my + ny * offsetDist - centroid.y);
    const dMinus = Math.hypot(mx - nx * offsetDist - centroid.x, my - ny * offsetDist - centroid.y);
    if (dMinus > dPlus) {
      nx = -nx;
      ny = -ny;
    }
    return { x: mx + nx * offsetDist, y: my + ny * offsetDist };
  };

  // Shape labels (locked centered inside boxes/large circles; floating outward for tiny dots)
  for (const sh of shapeItems) {
    if (!sh.label) continue;
    if (sh.kind === 'rect') {
      const fontSize = DIAGRAM_MIN_FONT;
      const lines = wrapLabelLines(sh.label, Math.max(80, sh.w - 18), fontSize, 2);
      const maxW = Math.max(...lines.map((l) => estimateTextWidth(l, fontSize)));
      const totalH = lines.length * (fontSize * 1.14);
      labels.push({
        text: sh.label,
        lines,
        x: sh.cx,
        y: sh.cy,
        w: maxW + 10,
        h: totalH + 6,
        fontSize,
        color: 'var(--ink)',
        locked: true,
        halo: false,
      });
    } else if (sh.kind === 'polygon' && sh.pts.length >= 3) {
      const cx = sh.pts.reduce((a, p) => a + p.x, 0) / sh.pts.length;
      const cy = sh.pts.reduce((a, p) => a + p.y, 0) / sh.pts.length;
      const xs = sh.pts.map((p) => p.x);
      const polyW = Math.max(...xs) - Math.min(...xs);
      const fontSize = DIAGRAM_MIN_FONT;
      const lines = wrapLabelLines(sh.label, Math.max(80, polyW * 0.72), fontSize, 2);
      const maxW = Math.max(...lines.map((l) => estimateTextWidth(l, fontSize)));
      labels.push({
        text: sh.label,
        lines,
        x: cx,
        y: cy,
        w: maxW + 10,
        h: lines.length * (fontSize * 1.14) + 6,
        fontSize,
        color: 'var(--ink)',
        locked: true,
        halo: false,
      });
    } else if (sh.kind === 'circle') {
      const fontSize = DIAGRAM_MIN_FONT;
      const textW = estimateTextWidth(sh.label, fontSize);
      const fitsInside = sh.r >= 24 && textW <= sh.r * 1.75;
      if (fitsInside) {
        labels.push({
          text: sh.label,
          lines: [sh.label],
          x: sh.cx,
          y: sh.cy,
          w: textW + 8,
          h: fontSize + 6,
          fontSize,
          color: sh.fill === sh.color ? '#ffffff' : 'var(--ink)',
          locked: true,
          halo: false,
        });
      } else {
        // Place outward away from centroid
        const vx = sh.cx - centroid.x;
        const vy = sh.cy - centroid.y;
        const vl = Math.hypot(vx, vy) || 1;
        const off = sh.r + 28;
        labels.push({
          text: sh.label,
          lines: [sh.label],
          x: sh.cx + (vx / vl) * off,
          y: sh.cy + (vy / vl) * off,
          w: textW + 12,
          h: fontSize + 8,
          fontSize,
          color: sh.color === 'var(--ink)' ? 'var(--ink)' : sh.color,
          locked: false,
          halo: true,
        });
      }
    } else if (sh.kind === 'ellipse') {
      const fontSize = DIAGRAM_MIN_FONT;
      const textW = estimateTextWidth(sh.label, fontSize);
      const fitsInside = sh.rx >= 45 && textW <= sh.rx * 1.7;
      labels.push({
        text: sh.label,
        lines: [sh.label],
        x: sh.cx,
        y: fitsInside ? sh.cy : sh.cy - sh.ry - 24,
        w: textW + 10,
        h: fontSize + 8,
        fontSize,
        color: 'var(--ink)',
        locked: fitsInside,
        halo: !fitsInside,
      });
    }
  }

  // Structural & background line/curve/resistor/lens labels
  for (const list of [bgItems, structItems]) {
    for (const item of list) {
      if (!item.label) continue;
      const fontSize = DIAGRAM_MIN_FONT;
      const textW = estimateTextWidth(item.label, fontSize);
      let pos = null;
      if (item.p1 && item.p2) {
        pos = item.isAxis
          ? {
              x: item.p2.x + (Math.abs(item.p2.x - item.p1.x) > Math.abs(item.p2.y - item.p1.y) ? -14 : 0),
              y: item.p2.y + (Math.abs(item.p2.x - item.p1.x) > Math.abs(item.p2.y - item.p1.y) ? 34 : -24),
            }
          : offsetFromSegment(item.drawP1 || item.p1, item.drawP2 || item.p2, item.kind === 'resistor' ? 36 : 28);
      } else if (item.kind === 'lens') {
        pos = { x: item.cx, y: item.cy - item.h / 2 - 26 };
      } else if (Array.isArray(item.pts) && item.pts.length >= 2) {
        const mid = item.pts[Math.floor(item.pts.length / 2)];
        const vx = mid.x - centroid.x;
        const vy = mid.y - centroid.y;
        const vl = Math.hypot(vx, vy) || 1;
        pos = { x: mid.x + (vx / vl) * 34, y: mid.y + (vy / vl) * 34 };
      } else if (item.cx !== undefined && item.cy !== undefined) {
        pos = { x: item.cx, y: item.cy - (item.ry || item.h / 2 || 40) - 24 };
      }
      if (pos) {
        labels.push({
          text: item.label,
          lines: [item.label],
          x: pos.x,
          y: pos.y,
          w: textW + 12,
          h: fontSize + 8,
          fontSize,
          color: item.color === 'var(--mut)' ? 'var(--ink)' : item.color,
          locked: false,
          halo: true,
        });
      }
    }
  }

  // Arrow labels (offset outward from arrow shaft)
  for (const arr of arrowItems) {
    if (!arr.label) continue;
    const fontSize = DIAGRAM_MIN_FONT;
    const textW = estimateTextWidth(arr.label, fontSize);
    let pos = null;
    if (arr.drawP1 && arr.drawP2) {
      pos = offsetFromSegment(arr.drawP1, arr.drawP2, 32);
    } else if (Array.isArray(arr.pts) && arr.pts.length >= 2) {
      pos = offsetFromSegment(arr.pts[0], arr.pts[arr.pts.length - 1], 32);
    }
    if (pos) {
      labels.push({
        text: arr.label,
        lines: [arr.label],
        x: pos.x,
        y: pos.y,
        w: textW + 12,
        h: fontSize + 8,
        fontSize,
        color: arr.color,
        locked: false,
        halo: true,
      });
    }
  }

  // Angle arc labels (along arc bisector just outside the arc)
  for (const arc of arcItems) {
    if (!arc.label) continue;
    const midAngle = (arc.startRad + arc.endRad) / 2;
    const fontSize = DIAGRAM_MIN_FONT;
    const textW = estimateTextWidth(arc.label, fontSize);
    const labelDist = arc.r + 28;
    labels.push({
      text: arc.label,
      lines: [arc.label],
      x: arc.cx + Math.cos(midAngle) * labelDist,
      y: arc.cy + Math.sin(midAngle) * labelDist,
      w: textW + 10,
      h: fontSize + 6,
      fontSize,
      color: arc.color,
      locked: false,
      halo: true,
    });
  }

  // Callout labels (leader line from target to label)
  for (const co of calloutItems) {
    const fontSize = DIAGRAM_MIN_FONT;
    const textW = estimateTextWidth(co.label, fontSize);
    const defaultLeft = co.target.x < centroid.x;
    const lx = co.at
      ? co.at.x
      : defaultLeft
      ? clamp(DIAGRAM_PAD + textW / 2 + 6, DIAGRAM_PAD + 40, 210)
      : clamp(DIAGRAM_WIDTH - DIAGRAM_PAD - textW / 2 - 6, 590, DIAGRAM_WIDTH - DIAGRAM_PAD - 40);
    const ly = co.at ? co.at.y : co.target.y;
    const labelObj = {
      text: co.label,
      lines: [co.label],
      x: lx,
      y: ly,
      w: textW + 12,
      h: fontSize + 8,
      fontSize,
      color: co.color,
      locked: false,
      halo: true,
      calloutRef: co,
    };
    labels.push(labelObj);
    co.labelObj = labelObj;
  }

  // Standalone labels
  for (const sl of standaloneLabels) {
    const textW = estimateTextWidth(sl.text, sl.fontSize);
    let cx = sl.x;
    if (sl.align === 'start' || sl.align === 'left') cx = sl.x + textW / 2;
    else if (sl.align === 'end' || sl.align === 'right') cx = sl.x - textW / 2;
    labels.push({
      text: sl.text,
      lines: [sl.text],
      x: cx,
      y: sl.y,
      w: textW + 12,
      h: sl.fontSize + 8,
      fontSize: sl.fontSize,
      color: sl.color,
      locked: false,
      halo: true,
    });
  }

  // Iterative collision resolution:
  // 1) Separate overlapping labels from each other
  // 2) Push floating labels off line/arrow segments
  // 3) Push floating labels off small/medium filled shapes
  // 4) Clamp every label strictly inside [DIAGRAM_PAD .. 800-DIAGRAM_PAD] x [DIAGRAM_PAD .. 600-DIAGRAM_PAD]
  const clampLabel = (lb) => {
    const hw = lb.w / 2;
    const hh = lb.h / 2;
    lb.x = clamp(lb.x, DIAGRAM_PAD + hw, DIAGRAM_WIDTH - DIAGRAM_PAD - hw);
    lb.y = clamp(lb.y, DIAGRAM_PAD + hh, DIAGRAM_HEIGHT - DIAGRAM_PAD - hh);
  };

  for (const lb of labels) {
    if (!lb.locked) clampLabel(lb);
  }

  for (let iter = 0; iter < 42; iter++) {
    let moved = false;

    // A. Label-vs-label overlap repulsion
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        if (a.locked && b.locked) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + 8 - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + 6 - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          moved = true;
          // Push primarily along minimum-penetration axis
          let px = 0;
          let py = 0;
          if (oy <= ox * 1.15) {
            const dir = dy >= 0 ? 1 : -1;
            py = dir * (oy / 2 + 2);
          } else {
            const dir = dx >= 0 ? 1 : -1;
            px = dir * (ox / 2 + 2);
          }
          if (!a.locked && !b.locked) {
            a.x -= px;
            a.y -= py;
            b.x += px;
            b.y += py;
          } else if (!a.locked) {
            a.x -= px * 2;
            a.y -= py * 2;
          } else if (!b.locked) {
            b.x += px * 2;
            b.y += py * 2;
          }
        }
      }
    }

    // B. Floating label vs line/arrow segments
    for (const lb of labels) {
      if (lb.locked) continue;
      const rx = lb.x - lb.w / 2;
      const ry = lb.y - lb.h / 2;
      for (const seg of obstacleSegments) {
        if (!segmentIntersectsRect(seg.x1, seg.y1, seg.x2, seg.y2, rx, ry, lb.w, lb.h)) continue;
        const sdx = seg.x2 - seg.x1;
        const sdy = seg.y2 - seg.y1;
        const slen = Math.hypot(sdx, sdy) || 1;
        // Normal direction pointing toward label center (or away from centroid if on line)
        let nx = -sdy / slen;
        let ny = sdx / slen;
        const cross = (lb.x - seg.x1) * nx + (lb.y - seg.y1) * ny;
        if (Math.abs(cross) < 1) {
          const outPlus = Math.hypot(lb.x + nx * 10 - centroid.x, lb.y + ny * 10 - centroid.y);
          const outMinus = Math.hypot(lb.x - nx * 10 - centroid.x, lb.y - ny * 10 - centroid.y);
          if (outMinus > outPlus) {
            nx = -nx;
            ny = -ny;
          }
        } else if (cross < 0) {
          nx = -nx;
          ny = -ny;
        }
        lb.x += nx * 10;
        lb.y += ny * 10;
        moved = true;
      }

      // C. Floating label vs solid shapes
      for (const sh of shapeItems) {
        if (sh.kind === 'circle' && sh.r <= 65) {
          const dx = lb.x - sh.cx;
          const dy = lb.y - sh.cy;
          const needX = lb.w / 2 + sh.r + 6;
          const needY = lb.h / 2 + sh.r + 6;
          if (Math.abs(dx) < needX && Math.abs(dy) < needY) {
            const len = Math.hypot(dx, dy) || 1;
            lb.x += (dx / len) * 9;
            lb.y += (dy / len) * 9;
            moved = true;
          }
        } else if (sh.kind === 'rect') {
          const dx = lb.x - sh.cx;
          const dy = lb.y - sh.cy;
          const ox = lb.w / 2 + sh.w / 2 + 6 - Math.abs(dx);
          const oy = lb.h / 2 + sh.h / 2 + 6 - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            if (oy < ox) lb.y += (dy >= 0 ? 1 : -1) * (oy * 0.5 + 3);
            else lb.x += (dx >= 0 ? 1 : -1) * (ox * 0.5 + 3);
            moved = true;
          }
        }
      }

      clampLabel(lb);
    }

    if (!moved) break;
  }

  // 7. Render SVG in STRICT 5-LAYER DRAW ORDER (no CSS/SVG transforms anywhere!)
  const layerBg = [];
  const layerStruct = [];
  const layerShapes = [];
  const layerArrows = [];
  const layerLabels = [];

  // Layer 1: Background lines, grids, coordinate axes
  for (const item of bgItems) {
    const dash = item.dashed ? ' stroke-dasharray="10 8"' : '';
    if (item.kind === 'line') {
      layerBg.push(
        `<line x1="${item.p1.x.toFixed(1)}" y1="${item.p1.y.toFixed(1)}" x2="${item.p2.x.toFixed(1)}" y2="${item.p2.y.toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round"${dash}/>`
      );
    } else if (item.kind === 'arrow') {
      const p1 = item.p1;
      const p2 = item.p2;
      const d = dist(p1, p2);
      const ux = (p2.x - p1.x) / (d || 1);
      const uy = (p2.y - p1.y) / (d || 1);
      const shaftEndX = p2.x - ux * 11;
      const shaftEndY = p2.y - uy * 11;
      layerBg.push(
        `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${shaftEndX.toFixed(1)}" y2="${shaftEndY.toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round"${dash}/>`
      );
      const head = buildArrowHeadPolygon(p2.x, p2.y, p1.x, p1.y, 14);
      if (head) layerBg.push(`<polygon points="${head}" fill="${item.color}"/>`);
      if (item.doubleHeaded) {
        const headStart = buildArrowHeadPolygon(p1.x, p1.y, p2.x, p2.y, 14);
        if (headStart) layerBg.push(`<polygon points="${headStart}" fill="${item.color}"/>`);
      }
    }
  }

  // Layer 2: Structural lines, rods, wires, lenses, wedges, cell walls, curves, angle arcs
  for (const item of structItems) {
    const dash = item.dashed ? ' stroke-dasharray="10 8"' : '';
    if (item.kind === 'line') {
      const p1 = item.drawP1 || item.p1;
      const p2 = item.drawP2 || item.p2;
      if (item.zigzag) {
        const dPath = buildResistorPath(p1, p2);
        layerStruct.push(
          `<path d="${dPath}" fill="none" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      } else if (item.double) {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 5;
        const ny = (dx / len) * 5;
        layerStruct.push(
          `<line x1="${(p1.x + nx).toFixed(1)}" y1="${(p1.y + ny).toFixed(1)}" x2="${(p2.x + nx).toFixed(1)}" y2="${(p2.y + ny).toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round"/>`,
          `<line x1="${(p1.x - nx).toFixed(1)}" y1="${(p1.y - ny).toFixed(1)}" x2="${(p2.x - nx).toFixed(1)}" y2="${(p2.y - ny).toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round"/>`
        );
      } else {
        layerStruct.push(
          `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round"${dash}/>`
        );
      }
    } else if (item.kind === 'resistor') {
      const dPath = buildResistorPath(item.p1, item.p2);
      layerStruct.push(
        `<path d="${dPath}" fill="none" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    } else if (item.kind === 'battery') {
      layerStruct.push(buildBatteryElements(item.p1, item.p2, item.color, item.strokeWidth));
    } else if (item.kind === 'ceiling') {
      layerStruct.push(
        `<line x1="${item.p1.x.toFixed(1)}" y1="${item.p1.y.toFixed(1)}" x2="${item.p2.x.toFixed(1)}" y2="${item.p2.y.toFixed(1)}" stroke="${item.color}" stroke-width="${item.strokeWidth + 1}" stroke-linecap="round"/>`
      );
      const count = 8;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const hx = item.p1.x + (item.p2.x - item.p1.x) * t;
        const hy = item.p1.y + (item.p2.y - item.p1.y) * t;
        layerStruct.push(
          `<line x1="${hx.toFixed(1)}" y1="${hy.toFixed(1)}" x2="${(hx + 10).toFixed(1)}" y2="${Math.max(8, hy - 14).toFixed(1)}" stroke="var(--mut)" stroke-width="2" stroke-linecap="round"/>`
        );
      }
    } else if (item.kind === 'lens') {
      const topY = item.cy - item.h / 2;
      const botY = item.cy + item.h / 2;
      const hw = item.w / 2;
      const dPath = item.concave
        ? `M ${(item.cx - hw).toFixed(1)} ${topY.toFixed(1)} Q ${(item.cx - hw * 0.2).toFixed(1)} ${item.cy.toFixed(1)} ${(item.cx - hw).toFixed(1)} ${botY.toFixed(1)} L ${(item.cx + hw).toFixed(1)} ${botY.toFixed(1)} Q ${(item.cx + hw * 0.2).toFixed(1)} ${item.cy.toFixed(1)} ${(item.cx + hw).toFixed(1)} ${topY.toFixed(1)} Z`
        : `M ${item.cx.toFixed(1)} ${topY.toFixed(1)} Q ${(item.cx + hw * 1.45).toFixed(1)} ${item.cy.toFixed(1)} ${item.cx.toFixed(1)} ${botY.toFixed(1)} Q ${(item.cx - hw * 1.45).toFixed(1)} ${item.cy.toFixed(1)} ${item.cx.toFixed(1)} ${topY.toFixed(1)} Z`;
      layerStruct.push(
        `<path d="${dPath}" fill="${resolveFill('tint', item.color)}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linejoin="round"/>`
      );
    } else if (item.kind === 'polygon') {
      const ptsAttr = item.pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      layerStruct.push(
        `<polygon points="${ptsAttr}" fill="${item.fill}" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linejoin="round"${dash}/>`
      );
    } else if (item.kind === 'ellipse') {
      if (Math.abs(item.angle) > 0.5) {
        const { d } = buildRotatedEllipsePath(item.cx, item.cy, item.rx, item.ry, item.angle);
        layerStruct.push(
          `<path d="${d}" fill="${item.fill}" stroke="${item.color}" stroke-width="${item.strokeWidth}"${dash}/>`
        );
      } else {
        layerStruct.push(
          `<ellipse cx="${item.cx.toFixed(1)}" cy="${item.cy.toFixed(1)}" rx="${item.rx.toFixed(1)}" ry="${item.ry.toFixed(1)}" fill="${item.fill}" stroke="${item.color}" stroke-width="${item.strokeWidth}"${dash}/>`
        );
      }
    } else if (item.kind === 'rect') {
      layerStruct.push(
        `<rect x="${(item.cx - item.w / 2).toFixed(1)}" y="${(item.cy - item.h / 2).toFixed(1)}" width="${item.w.toFixed(1)}" height="${item.h.toFixed(1)}" rx="${item.rx.toFixed(1)}" fill="${item.fill}" stroke="${item.color}" stroke-width="${item.strokeWidth}"${dash}/>`
      );
    } else if (item.kind === 'polyline') {
      const ptsAttr = item.pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      layerStruct.push(
        `<polyline points="${ptsAttr}" fill="none" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
      );
    } else if (item.kind === 'curve') {
      const dPath = buildCatmullRomPath(item.pts);
      layerStruct.push(
        `<path d="${dPath}" fill="none" stroke="${item.color}" stroke-width="${item.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
      );
    }
  }

  for (const arc of arcItems) {
    const x1 = arc.cx + Math.cos(arc.startRad) * arc.r;
    const y1 = arc.cy + Math.sin(arc.startRad) * arc.r;
    const x2 = arc.cx + Math.cos(arc.endRad) * arc.r;
    const y2 = arc.cy + Math.sin(arc.endRad) * arc.r;
    const diff = arc.endRad - arc.startRad;
    const largeArc = Math.abs(diff) > Math.PI ? 1 : 0;
    const sweep = diff >= 0 ? 1 : 0;
    const dash = arc.dashed ? ' stroke-dasharray="6 5"' : '';
    layerStruct.push(
      `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${arc.r.toFixed(1)} ${arc.r.toFixed(1)} 0 ${largeArc} ${sweep} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${arc.color}" stroke-width="${arc.strokeWidth}" stroke-linecap="round"${dash}/>`
    );
  }

  // Layer 3: Shapes (bobs, blocks, flowchart boxes, organelles, atoms, plotted points)
  for (const sh of shapeItems) {
    const dash = sh.dashed ? ' stroke-dasharray="8 6"' : '';
    if (sh.kind === 'circle') {
      layerShapes.push(
        `<circle cx="${sh.cx.toFixed(1)}" cy="${sh.cy.toFixed(1)}" r="${sh.r.toFixed(1)}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}"${dash}/>`
      );
    } else if (sh.kind === 'ellipse') {
      if (Math.abs(sh.angle) > 0.5) {
        const { d } = buildRotatedEllipsePath(sh.cx, sh.cy, sh.rx, sh.ry, sh.angle);
        layerShapes.push(
          `<path d="${d}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}"${dash}/>`
        );
      } else {
        layerShapes.push(
          `<ellipse cx="${sh.cx.toFixed(1)}" cy="${sh.cy.toFixed(1)}" rx="${sh.rx.toFixed(1)}" ry="${sh.ry.toFixed(1)}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}"${dash}/>`
        );
      }
    } else if (sh.kind === 'rect') {
      if (Math.abs(sh.angle) > 0.5) {
        const corners = buildRotatedRectCorners(sh.cx, sh.cy, sh.w, sh.h, sh.angle);
        const ptsAttr = corners.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        layerShapes.push(
          `<polygon points="${ptsAttr}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}" stroke-linejoin="round"${dash}/>`
        );
      } else {
        layerShapes.push(
          `<rect x="${(sh.cx - sh.w / 2).toFixed(1)}" y="${(sh.cy - sh.h / 2).toFixed(1)}" width="${sh.w.toFixed(1)}" height="${sh.h.toFixed(1)}" rx="${sh.rx.toFixed(1)}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}"${dash}/>`
        );
      }
    } else if (sh.kind === 'polygon') {
      const ptsAttr = sh.pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      layerShapes.push(
        `<polygon points="${ptsAttr}" fill="${sh.fill}" stroke="${sh.color}" stroke-width="${sh.strokeWidth}" stroke-linejoin="round"${dash}/>`
      );
    }
  }

  // Layer 4: Arrows, rays, flow connectors, and callout leader lines
  for (const arr of arrowItems) {
    const dash = arr.dashed ? ' stroke-dasharray="10 7"' : '';
    if (arr.kind === 'arrow') {
      const p1 = arr.drawP1 || arr.p1;
      const p2 = arr.drawP2 || arr.p2;
      const d = dist(p1, p2);
      if (d < 4) continue;
      const ux = (p2.x - p1.x) / d;
      const uy = (p2.y - p1.y) / d;
      const startX = arr.doubleHeaded ? p1.x + ux * 11 : p1.x;
      const startY = arr.doubleHeaded ? p1.y + uy * 11 : p1.y;
      const endX = p2.x - ux * 11;
      const endY = p2.y - uy * 11;
      layerArrows.push(
        `<line x1="${startX.toFixed(1)}" y1="${startY.toFixed(1)}" x2="${endX.toFixed(1)}" y2="${endY.toFixed(1)}" stroke="${arr.color}" stroke-width="${arr.strokeWidth}" stroke-linecap="round"${dash}/>`
      );
      const head = buildArrowHeadPolygon(p2.x, p2.y, p1.x, p1.y, 15);
      if (head) layerArrows.push(`<polygon points="${head}" fill="${arr.color}"/>`);
      if (arr.doubleHeaded) {
        const headStart = buildArrowHeadPolygon(p1.x, p1.y, p2.x, p2.y, 15);
        if (headStart) layerArrows.push(`<polygon points="${headStart}" fill="${arr.color}"/>`);
      }
    } else if (arr.kind === 'polyline' || arr.kind === 'curve') {
      const dPath =
        arr.kind === 'curve'
          ? buildCatmullRomPath(arr.pts)
          : arr.pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      layerArrows.push(
        `<path d="${dPath}" fill="none" stroke="${arr.color}" stroke-width="${arr.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
      );
      if (arr.arrowEnd && arr.pts.length >= 2) {
        const last = arr.pts[arr.pts.length - 1];
        const prev = arr.pts[arr.pts.length - 2];
        const head = buildArrowHeadPolygon(last.x, last.y, prev.x, prev.y, 14);
        if (head) layerArrows.push(`<polygon points="${head}" fill="${arr.color}"/>`);
      }
    }
  }

  for (const co of calloutItems) {
    if (!co.labelObj) continue;
    const lb = co.labelObj;
    const attachX = lb.x < co.target.x ? lb.x + lb.w / 2 + 2 : lb.x - lb.w / 2 - 2;
    const attachY = lb.y;
    layerArrows.push(
      `<line x1="${co.target.x.toFixed(1)}" y1="${co.target.y.toFixed(1)}" x2="${attachX.toFixed(1)}" y2="${attachY.toFixed(1)}" stroke="var(--mut)" stroke-width="2.2" stroke-linecap="round"/>`,
      `<circle cx="${co.target.x.toFixed(1)}" cy="${co.target.y.toFixed(1)}" r="5" fill="${co.color === 'var(--ink)' ? '#0891b2' : co.color}"/>`
    );
  }

  // Layer 5: All Labels ON TOP (with crisp halo so text never blends into lines/grids)
  const labelRects = [];
  for (const lb of labels) {
    const lines = lb.lines && lb.lines.length ? lb.lines : [lb.text];
    const lineHeight = lb.fontSize * 1.15;
    const startY = lb.y - ((lines.length - 1) * lineHeight) / 2;
    const haloAttrs = lb.halo
      ? ' stroke="var(--card)" stroke-width="8" stroke-linejoin="round" paint-order="stroke"'
      : '';
    if (lines.length === 1) {
      layerLabels.push(
        `<text x="${lb.x.toFixed(1)}" y="${lb.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${lb.fontSize}" font-weight="700" fill="${lb.color}"${haloAttrs}>${escapeXml(lines[0])}</text>`
      );
    } else {
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${lb.x.toFixed(1)}" y="${(startY + idx * lineHeight).toFixed(1)}">${escapeXml(line)}</tspan>`
        )
        .join('');
      layerLabels.push(
        `<text x="${lb.x.toFixed(1)}" y="${startY.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${lb.fontSize}" font-weight="700" fill="${lb.color}"${haloAttrs}>${tspans}</text>`
      );
    }
    labelRects.push({
      text: lb.text,
      x: lb.x - lb.w / 2,
      y: lb.y - lb.h / 2,
      w: lb.w,
      h: lb.h,
      fontSize: lb.fontSize,
    });
  }

  const ariaLabel = escapeXml(latexToSvgUnicode(rawDiagram.ariaLabel || rawDiagram.title || 'Visual tutor diagram'));

  const svg = [
    `<svg class="diagram-svg bai-dg" viewBox="0 0 ${DIAGRAM_WIDTH} ${DIAGRAM_HEIGHT}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${ariaLabel}" xmlns="http://www.w3.org/2000/svg">`,
    layerBg.length ? `<g data-layer="background">${layerBg.join('')}</g>` : '',
    layerStruct.length ? `<g data-layer="structure">${layerStruct.join('')}</g>` : '',
    layerShapes.length ? `<g data-layer="shapes">${layerShapes.join('')}</g>` : '',
    layerArrows.length ? `<g data-layer="arrows">${layerArrows.join('')}</g>` : '',
    layerLabels.length ? `<g data-layer="labels">${layerLabels.join('')}</g>` : '',
    `</svg>`,
  ]
    .filter(Boolean)
    .join('');

  return {
    valid: true,
    svg,
    warnings,
    reanchoredCount,
    clampedCount,
    labelRects,
    resolvedPoints,
  };
}

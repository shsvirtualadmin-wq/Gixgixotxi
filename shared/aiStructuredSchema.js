/**
 * Boardly AI — Shared Structured Output Schema, Strict SVG Sanitiser,
 * Verified Admissions Reference, and Role-Locked System Prompts.
 *
 * Used identically by:
 * - Server: /functions/api/ai.js (prompt generation, validation, SVG sanitisation, retry)
 * - Client: /src/components/ai/* (typed rendering, defense-in-depth SVG sanitisation, spoken extraction)
 *
 * Zero DOM / browser / framework dependencies so it runs cleanly in Cloudflare Workers,
 * Node.js, and Vite browser bundles.
 */

import {
  DIAGRAM_HEIGHT,
  DIAGRAM_MIN_FONT,
  DIAGRAM_PAD,
  DIAGRAM_WIDTH,
  latexToSvgUnicode,
  validateAndCompileDiagram,
} from './diagramEngine.js';

export {
  DIAGRAM_HEIGHT,
  DIAGRAM_MIN_FONT,
  DIAGRAM_PAD,
  DIAGRAM_WIDTH,
  latexToSvgUnicode,
  validateAndCompileDiagram,
};

export const MENTOR_REQUIRED_PLAN = {
  0: 'free', // Noor
  1: 'free', // Zain
  2: 'free', // Sehar
  3: 'pro',  // Hamza
  4: 'pro',  // Mahnoor
  5: 'plus', // Aisha
};

export const MENTOR_STRUCTURED_TYPE = {
  0: 'doubt',
  1: 'mcq',
  2: 'plan',
  3: 'concept',
  4: 'admission',
  5: 'visual',
};

export const MENTOR_META = [
  { id: 0, slug: 'noor', name: 'Noor', role: 'Doubt Solver', accent: '#d71921', requiredPlan: 'free' },
  { id: 1, slug: 'zain', name: 'Zain', role: 'MCQ Coach', accent: '#2f6bff', requiredPlan: 'free' },
  { id: 2, slug: 'sehar', name: 'Sehar', role: 'Study Planner', accent: '#16a34a', requiredPlan: 'free' },
  { id: 3, slug: 'hamza', name: 'Hamza', role: 'Concept Teacher', accent: '#f97316', requiredPlan: 'pro' },
  { id: 4, slug: 'mahnoor', name: 'Mahnoor', role: 'Admissions Guide', accent: '#7c3aed', requiredPlan: 'pro' },
  { id: 5, slug: 'aisha', name: 'Aisha', role: 'Visual Tutor', accent: '#0891b2', requiredPlan: 'plus' },
];

export const VALID_STRUCTURED_TYPES = new Set([
  'doubt',
  'mcq',
  'plan',
  'concept',
  'admission',
  'visual',
  'redirect',
]);

/**
 * Verified, conservative Pakistani university admissions reference facts.
 * Dates, fees, seat counts, and yearly closing merits change every cycle and MUST NEVER be invented.
 */
export const PAKISTAN_ADMISSIONS_VERIFIED_FACTS = [
  {
    university: 'NUST',
    test: 'NUST Entry Test (NET)',
    weights: { matric: 10, fsc: 15, test: 75 },
    formulaLabel: '10% Matric/O-Level + 15% FSc/A-Level + 75% NET',
    source: 'https://ugadmissions.nust.edu.pk',
    note: 'Standard NUST undergraduate aggregate formula; always confirm program-specific rules and deadlines on the official NUST portal.',
  },
  {
    university: 'FAST-NUCES',
    test: 'NU Admission Test (or NAT/SAT where accepted)',
    weights: { matric: 10, fsc: 40, test: 50 },
    formulaLabel: '10% Matric + 40% FSc + 50% NU Test',
    source: 'https://www.nu.edu.pk/Admissions',
    note: 'Standard FAST computing/engineering formula; check official site for SAT/NAT weightage and campus-specific closing merits.',
  },
  {
    university: 'MDCAT / PMDC',
    test: 'PMDC MDCAT',
    weights: { matric: 10, fsc: 40, test: 50 },
    formulaLabel: '10% Matric + 40% FSc (Pre-Medical) + 50% MDCAT',
    source: 'https://pmdc.pk',
    note: 'Standard PMDC national merit formula; verify provincial authority notices (UHS, ETEA, DUHS, SZABMU, BUMHS) for current-year passing marks and dates.',
  },
  {
    university: 'UET Lahore',
    test: 'ECAT',
    weights: { matric: 17, fsc: 50, test: 33 },
    formulaLabel: '17% Matric + 50% FSc Part-I + 33% ECAT',
    source: 'https://admission.uet.edu.pk',
    note: 'Standard UET Lahore engineering aggregate formula; confirm current-year schedule and Hifz/extra marks policy on the official UET portal.',
  },
  {
    university: 'GIKI',
    test: 'GIKI Admission Test',
    weights: { matric: 0, fsc: 15, test: 85 },
    formulaLabel: '15% FSc / High School + 85% GIKI Entry Test',
    source: 'https://giki.edu.pk/admissions/',
    note: 'Standard GIKI merit weighting; verify current-year test dates, fees, and financial aid deadlines on the official GIKI site.',
  },
  {
    university: 'COMSATS',
    test: 'NTS NAT',
    weights: { matric: 10, fsc: 40, test: 50 },
    formulaLabel: '10% Matric + 40% FSc + 50% NTS NAT',
    source: 'https://admissions.comsats.edu.pk',
    note: 'Standard COMSATS undergraduate formula; confirm campus deadlines and test validity on the official COMSATS portal.',
  },
  {
    university: 'LUMS',
    test: 'LCAT or SAT (plus SSE Scientific Aptitude Test where applicable)',
    weights: { matric: 0, fsc: 0, test: 0 },
    formulaLabel: 'Holistic review (academic record + LCAT/SAT + personal statement + activities)',
    source: 'https://admission.lums.edu.pk',
    note: 'LUMS does not publish a fixed percentage aggregate formula; verify exact requirements and deadlines on admission.lums.edu.pk.',
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// STRICT SVG SANITISER (Defense-in-depth on both server & client)
// ─────────────────────────────────────────────────────────────────────────────

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'pattern',
  'marker',
  'clippath',
  'path',
  'line',
  'polyline',
  'polygon',
  'rect',
  'circle',
  'ellipse',
  'text',
  'tspan',
  'title',
  'desc',
]);

const FORBIDDEN_SVG_BLOCKS = [
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'style',
  'image',
  'use',
  'a',
  'audio',
  'video',
  'animate',
  'set',
  'animatetransform',
  'animatemotion',
  'feimage',
  'handler',
];

const ALLOWED_SVG_ATTRS = new Set([
  'viewbox',
  'width',
  'height',
  'role',
  'aria-label',
  'class',
  'id',
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'opacity',
  'transform',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'baseline-shift',
  'letter-spacing',
  'paint-order',
  'vector-effect',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'patternunits',
  'patterntransform',
  'markerwidth',
  'markerheight',
  'markerunits',
  'refx',
  'refy',
  'orient',
  'marker-end',
  'marker-start',
  'marker-mid',
  'clip-path',
  'preserveaspectratio',
  'style',
  'xmlns',
]);

const CANONICAL_SVG_ATTR_CASE = {
  viewbox: 'viewBox',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  patternunits: 'patternUnits',
  patterntransform: 'patternTransform',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  markerunits: 'markerUnits',
  refx: 'refX',
  refy: 'refY',
  preserveaspectratio: 'preserveAspectRatio',
  clippath: 'clipPath',
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
};

const DANGEROUS_VALUE_RE = /(javascript:|vbscript:|data:|http:|https:|\/\/|expression\s*\(|@import|<script|&#x?0*6[a-f]|&#0*106)/i;

const SAFE_SVG_COLOR_RE =
  /^(?:none|transparent|currentcolor|#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\)|rgba?\(\s*[\d.,\s%]+\s*\)|hsla?\(\s*[\d.,\s%deg]+\s*\)|[a-z]{3,20})$/i;

function sanitizeSvgStyleAttr(rawVal) {
  const safeParts = [];
  const declarations = String(rawVal || '').split(';');
  for (const decl of declarations) {
    const idx = decl.indexOf(':');
    if (idx <= 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!val || DANGEROUS_VALUE_RE.test(val) || /[<>]/.test(val)) continue;

    if (prop === '--d' && /^-?\d+(?:\.\d+)?m?s$/i.test(val)) {
      safeParts.push(`--d:${val}`);
    } else if (prop === '--c' && SAFE_SVG_COLOR_RE.test(val)) {
      safeParts.push(`--c:${val}`);
    } else if (prop === 'fill' || prop === 'stroke') {
      if (SAFE_SVG_COLOR_RE.test(val)) {
        safeParts.push(`${prop}:${val}`);
      } else {
        const m = val.match(/^url\(\s*#([a-zA-Z0-9_-]{1,48})\s*\)$/);
        if (m) safeParts.push(`${prop}:url(#${m[1]})`);
      }
    } else if (
      (prop === 'stroke-width' ||
        prop === 'stroke-dashoffset' ||
        prop === 'font-size' ||
        prop === 'letter-spacing') &&
      /^-?\d+(?:\.\d+)?(?:px|em|rem|pt|%)?$/i.test(val)
    ) {
      safeParts.push(`${prop}:${val}`);
    } else if (
      (prop === 'opacity' || prop === 'fill-opacity' || prop === 'stroke-opacity') &&
      /^(?:0|1|0?\.\d+|1\.0+)$/.test(val)
    ) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'stroke-dasharray' && /^(?:none|[\d.,\s]+)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'stroke-linecap' && /^(?:butt|round|square)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'stroke-linejoin' && /^(?:miter|round|bevel|arcs|miter-clip)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'font-weight' && /^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'font-style' && /^(?:normal|italic|oblique)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'font-family' && /^[a-zA-Z0-9\s,'"-]{1,80}$/.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'text-anchor' && /^(?:start|middle|end)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    } else if (
      prop === 'dominant-baseline' &&
      /^(?:auto|text-bottom|alphabetic|ideographic|middle|central|mathematical|hanging|text-top)$/i.test(
        val
      )
    ) {
      safeParts.push(`${prop}:${val}`);
    } else if (
      prop === 'alignment-baseline' &&
      /^(?:auto|baseline|before-edge|text-before-edge|middle|central|after-edge|text-after-edge|ideographic|alphabetic|hanging|mathematical)$/i.test(
        val
      )
    ) {
      safeParts.push(`${prop}:${val}`);
    } else if (
      prop === 'paint-order' &&
      /^(?:normal|(?:fill|stroke|markers)(?:\s+(?:fill|stroke|markers)){0,2})$/i.test(val)
    ) {
      safeParts.push(`${prop}:${val}`);
    } else if (prop === 'vector-effect' && /^(?:none|non-scaling-stroke)$/i.test(val)) {
      safeParts.push(`${prop}:${val}`);
    }
  }
  return safeParts.join(';');
}

function sanitizeSvgAttrValue(attrLower, rawVal) {
  const val = String(rawVal ?? '').trim();
  if (!val) return null;
  if (DANGEROUS_VALUE_RE.test(val)) return null;

  if (attrLower === 'style') {
    const cleaned = sanitizeSvgStyleAttr(val);
    return cleaned || null;
  }

  if (attrLower === 'xmlns') {
    return val === 'http://www.w3.org/2000/svg' ? val : null;
  }

  if (
    attrLower === 'fill' ||
    attrLower === 'stroke' ||
    attrLower === 'marker-end' ||
    attrLower === 'marker-start' ||
    attrLower === 'marker-mid' ||
    attrLower === 'clip-path'
  ) {
    if (/url\s*\(/i.test(val)) {
      // Allow strictly local fragment references: url(#id)
      const m = val.match(/^url\(\s*#([a-zA-Z0-9_-]{1,48})\s*\)$/);
      return m ? `url(#${m[1]})` : null;
    }
  }

  if (attrLower === 'id') {
    return /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(val) ? val : null;
  }

  if (attrLower === 'class') {
    const tokens = val
      .split(/\s+/)
      .filter((t) => /^(fi|dg|bai-fi|bai-dg)$/.test(t))
      .map((t) => (t === 'fi' ? 'bai-fi' : t === 'dg' ? 'bai-dg' : t));
    return tokens.length ? [...new Set(tokens)].join(' ') : null;
  }

  if (attrLower === 'viewbox') {
    const nums = val.split(/[\s,]+/).map(Number);
    if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || nums[2] <= 0 || nums[3] <= 0) {
      return null;
    }
    return nums.join(' ');
  }

  // Strip stray angle brackets or quotes
  if (/[<>]/.test(val)) return null;
  return val.slice(0, 600);
}

/**
 * Strictly sanitises an SVG string from Gemini so only safe static vector primitives remain.
 * Rejects <script>, <foreignObject>, <image>, <a>, <use>, on* handlers, external URLs, and raw HTML.
 *
 * @param {string} rawSvg
 * @returns {{ valid: boolean, svg?: string, error?: string }}
 */
export function sanitizeTutorSvg(rawSvg) {
  if (typeof rawSvg !== 'string' || !rawSvg.trim()) {
    return { valid: false, error: 'Empty SVG string.' };
  }

  let src = rawSvg.trim();
  // Strip optional markdown code fences
  if (src.startsWith('```')) {
    src = src.replace(/^```(?:svg|xml|html)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  const startIdx = src.search(/<svg[\s>]/i);
  const endIdx = src.search(/<\/svg\s*>/i);
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return { valid: false, error: 'Missing valid <svg>...</svg> root element.' };
  }
  src = src.slice(startIdx, endIdx + 6);

  // Hard reject if dangerous protocols or event handlers appear inside raw markup
  if (/(?:<\s*script|<\s*foreignobject|<\s*iframe|\bon[a-z]+\s*=|javascript:|xlink:href|href\s*=)/i.test(src)) {
    // Strip forbidden blocks first, then check if anything dangerous remains in attributes
    for (const tag of FORBIDDEN_SVG_BLOCKS) {
      const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
      src = src.replace(pairRe, '').replace(selfRe, '');
    }
  } else {
    for (const tag of FORBIDDEN_SVG_BLOCKS) {
      const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
      src = src.replace(pairRe, '').replace(selfRe, '');
    }
  }

  // Remove HTML comments, XML declarations, CDATA, DOCTYPE
  src = src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');

  let hasViewBox = false;
  let vectorPrimitiveCount = 0;
  const openStack = [];

  // Tokenize tags vs text nodes
  const out = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>|([^<]+)/g;
  let match;

  while ((match = tokenRe.exec(src)) !== null) {
    const [, closingSlash, rawTagName, rawAttrs, textNode] = match;

    if (textNode !== undefined) {
      // Only allow text inside <text>, <tspan>, <title>, <desc> (or whitespace elsewhere)
      const parent = openStack[openStack.length - 1] || '';
      if (parent === 'text' || parent === 'tspan' || parent === 'title' || parent === 'desc') {
        const unicodeText =
          parent === 'text' || parent === 'tspan' ? latexToSvgUnicode(textNode) : textNode;
        const safeText = unicodeText
          .replace(/&(?!(?:amp|lt|gt|quot|#39|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        out.push(safeText);
      } else if (/^\s+$/.test(textNode)) {
        out.push(' ');
      }
      continue;
    }

    const tagLower = rawTagName.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tagLower)) {
      continue;
    }
    const canonicalTag = CANONICAL_SVG_ATTR_CASE[tagLower] || tagLower;

    if (closingSlash) {
      const idx = openStack.lastIndexOf(tagLower);
      if (idx >= 0) {
        openStack.splice(idx, 1);
        out.push(`</${canonicalTag}>`);
      }
      continue;
    }

    const isSelfClosing = /\/\s*$/.test(rawAttrs);
    const attrString = isSelfClosing ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs;

    const cleanAttrs = [];
    const seenAttrs = new Set();
    let rootWidthNum = null;
    let rootHeightNum = null;
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrString)) !== null) {
      const attrRaw = am[1];
      const attrLower = attrRaw.toLowerCase();
      const attrVal = am[2] !== undefined ? am[2] : am[3];

      // Block ALL event handlers & xlink/href attributes
      if (attrLower.startsWith('on') || attrLower === 'href' || attrLower === 'xlink:href') {
        continue;
      }
      if (!ALLOWED_SVG_ATTRS.has(attrLower) || seenAttrs.has(attrLower)) {
        continue;
      }

      // Strip hardcoded width/height on root <svg> so responsive CSS + viewBox control scaling cleanly
      if (tagLower === 'svg' && (attrLower === 'width' || attrLower === 'height')) {
        const parsedDim = Number.parseFloat(String(attrVal).replace(/px$/i, '').trim());
        if (Number.isFinite(parsedDim) && parsedDim > 0 && parsedDim <= 4000) {
          if (attrLower === 'width') rootWidthNum = Math.round(parsedDim);
          if (attrLower === 'height') rootHeightNum = Math.round(parsedDim);
        }
        continue;
      }

      const sanitizedVal = sanitizeSvgAttrValue(attrLower, attrVal);
      if (sanitizedVal === null) continue;

      seenAttrs.add(attrLower);
      if (tagLower === 'svg' && attrLower === 'viewbox') {
        hasViewBox = true;
      }
      const canonicalAttr = CANONICAL_SVG_ATTR_CASE[attrLower] || attrLower;
      cleanAttrs.push(`${canonicalAttr}="${sanitizedVal.replace(/"/g, '&quot;')}"`);
    }

    if (tagLower === 'svg') {
      if (!hasViewBox) {
        const vbW = rootWidthNum && rootHeightNum ? rootWidthNum : DIAGRAM_WIDTH;
        const vbH = rootWidthNum && rootHeightNum ? rootHeightNum : DIAGRAM_HEIGHT;
        cleanAttrs.unshift(`viewBox="0 0 ${vbW} ${vbH}"`);
        hasViewBox = true;
      }
      if (!seenAttrs.has('preserveaspectratio')) {
        cleanAttrs.push('preserveAspectRatio="xMidYMid meet"');
      }
      const hasLegacyTransforms = /\btransform\s*=/i.test(src);
      const baseClasses = hasLegacyTransforms ? 'bai-dg' : 'diagram-svg bai-dg';
      if (!seenAttrs.has('class')) {
        cleanAttrs.push(`class="${baseClasses}"`);
      } else {
        for (let i = 0; i < cleanAttrs.length; i++) {
          if (cleanAttrs[i].startsWith('class="')) {
            let nextCls = cleanAttrs[i];
            if (!nextCls.includes('bai-dg')) {
              nextCls = nextCls.replace(/class="([^"]*)"/, 'class="$1 bai-dg"');
            }
            if (!hasLegacyTransforms && !nextCls.includes('diagram-svg')) {
              nextCls = nextCls.replace(/class="([^"]*)"/, 'class="diagram-svg $1"');
            }
            cleanAttrs[i] = nextCls;
          }
        }
      }
      if (!seenAttrs.has('role')) {
        cleanAttrs.push('role="img"');
      }
    }

    if (
      tagLower === 'path' ||
      tagLower === 'line' ||
      tagLower === 'circle' ||
      tagLower === 'rect' ||
      tagLower === 'polygon' ||
      tagLower === 'polyline' ||
      tagLower === 'ellipse'
    ) {
      vectorPrimitiveCount += 1;
    }

    const attrsJoined = cleanAttrs.length ? ` ${cleanAttrs.join(' ')}` : '';
    if (isSelfClosing) {
      out.push(`<${canonicalTag}${attrsJoined}/>`);
    } else {
      openStack.push(tagLower);
      out.push(`<${canonicalTag}${attrsJoined}>`);
    }
  }

  // Close any unclosed safe tags cleanly
  while (openStack.length > 0) {
    const tagLower = openStack.pop();
    const canonicalTag = CANONICAL_SVG_ATTR_CASE[tagLower] || tagLower;
    out.push(`</${canonicalTag}>`);
  }

  const finalSvg = out.join('').trim();
  if (!finalSvg.startsWith('<svg') || !finalSvg.endsWith('</svg>')) {
    return { valid: false, error: 'Sanitised output is not a valid <svg> root.' };
  }
  if (vectorPrimitiveCount < 2) {
    return { valid: false, error: 'SVG diagram has fewer than 2 vector primitives.' };
  }
  if (finalSvg.length > 24000) {
    return { valid: false, error: 'SVG diagram exceeded size limit.' };
  }
  // Final paranoid check against executable tokens
  if (/(<script|<foreignobject|\bon[a-z]+\s*=|javascript:)/i.test(finalSvg)) {
    return { valid: false, error: 'Unsafe content detected after SVG sanitisation.' };
  }

  return { valid: true, svg: finalSvg };
}

// ─────────────────────────────────────────────────────────────────────────────
// SPOKEN SUMMARY CLEANER (Never reads JSON, SVG, or raw LaTeX delimiters)
// ─────────────────────────────────────────────────────────────────────────────

export function cleanSpokenText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\\ce\{([^}]+)\}/g, '$1')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 over $2')
    .replace(/\\sqrt\{([^}]+)\}/g, 'square root of $1')
    .replace(/\\times|\\cdot/g, ' times ')
    .replace(/\\div/g, ' divided by ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\pi/g, ' pi ')
    .replace(/\\theta/g, ' theta ')
    .replace(/\\Delta/g, ' delta ')
    .replace(/\$\$|\\\[|\\\]|\\\(|\\\)|\$/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[*_`#~{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 700);
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBJECT NORMALIZATION, RAW-JSON DETECTION & ROBUST JSON REPAIR PIPELINE
// ─────────────────────────────────────────────────────────────────────────────

export const CANONICAL_VISUAL_SUBJECTS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Mathematics',
  'Computer Science',
  'Geography',
  'Economics',
  'General',
];

const SUBJECT_ALIAS_MAP = {
  phys: 'Physics',
  physics: 'Physics',
  thermodynamics: 'Physics',
  mechanics: 'Physics',
  optics: 'Physics',
  electricity: 'Physics',
  magnetism: 'Physics',
  electromagnetism: 'Physics',
  kinematics: 'Physics',
  dynamics: 'Physics',
  waves: 'Physics',
  chem: 'Chemistry',
  chemistry: 'Chemistry',
  organic: 'Chemistry',
  inorganic: 'Chemistry',
  stoichiometry: 'Chemistry',
  bio: 'Biology',
  biology: 'Biology',
  botany: 'Biology',
  zoology: 'Biology',
  genetics: 'Biology',
  anatomy: 'Biology',
  math: 'Mathematics',
  maths: 'Mathematics',
  mathematics: 'Mathematics',
  algebra: 'Mathematics',
  calculus: 'Mathematics',
  geometry: 'Mathematics',
  trigonometry: 'Mathematics',
  statistics: 'Mathematics',
  cs: 'Computer Science',
  comp: 'Computer Science',
  computing: 'Computer Science',
  'computer science': 'Computer Science',
  programming: 'Computer Science',
  algorithms: 'Computer Science',
  geo: 'Geography',
  geography: 'Geography',
  econ: 'Economics',
  economics: 'Economics',
  general: 'General',
  science: 'General',
};

function levenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array(n + 1);
  const curr = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

/**
 * Normalizes a visual tutor subject string against canonical subjects,
 * correcting typos like "Phusics" -> "Physics" or "Chemisty" -> "Chemistry".
 */
export function normalizeVisualSubject(rawSubject) {
  const cleaned = cleanStr(rawSubject, 64);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!lower) return undefined;
  if (SUBJECT_ALIAS_MAP[lower]) return SUBJECT_ALIAS_MAP[lower];

  // Partial word match (e.g. "Physics - Thermodynamics")
  for (const [alias, canonical] of Object.entries(SUBJECT_ALIAS_MAP)) {
    if (alias.length >= 4 && lower.includes(alias)) {
      return canonical;
    }
  }

  // Fuzzy match (edit distance <= 2 for words of length >= 5, <= 1 for shorter)
  let bestMatch = null;
  let bestDist = Infinity;
  for (const canonical of CANONICAL_VISUAL_SUBJECTS) {
    const target = canonical.toLowerCase();
    const maxDist = target.length >= 6 ? 2 : 1;
    const d = levenshteinDistance(lower, target);
    if (d <= maxDist && d < bestDist) {
      bestDist = d;
      bestMatch = canonical;
    }
  }
  return bestMatch || cleaned;
}

/**
 * Returns true if a single line or short string looks like raw JSON syntax
 * rather than human-readable study prose.
 */
export function isRawJsonArtifactLine(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s) return false;
  // Bare JSON punctuation/delimiters
  if (/^[\[\]{},]+$/.test(s)) return true;
  // JSON key-value property line e.g. `"type": "visual",` or `"width": 800,`
  if (/^["“][a-zA-Z0-9_]+["”]\s*:/.test(s)) return true;
  // Fence markers
  if (/^```(?:json)?$/i.test(s)) return true;
  // Embedded structural schema markers
  if (
    /["“](?:type|diagram|pointList|points|elements|legend|spoken|diagramFallbackNote)["”]\s*:/.test(s)
  ) {
    return true;
  }
  // Starts with opening brace/bracket and contains key-value colon
  if ((s.startsWith('{') || s.startsWith('[')) && /["“][a-zA-Z0-9_]+["”]\s*:/.test(s)) {
    return true;
  }
  return false;
}

/**
 * Returns true if a full response string looks like raw JSON (complete or truncated).
 */
export function looksLikeRawJsonText(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith('{') || s.startsWith('[') || /^```(?:json)?\s*[\[{]/i.test(s)) {
    return true;
  }
  if (
    /["“](?:type|diagram|pointList|elements|spoken)["”]\s*:/.test(s) &&
    (s.includes('{') || s.includes('['))
  ) {
    return true;
  }
  const lines = s.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const jsonLikeCount = lines.filter((l) => isRawJsonArtifactLine(l)).length;
    if (jsonLikeCount >= 2 || jsonLikeCount / lines.length >= 0.4) {
      return true;
    }
  }
  return false;
}

const LATEX_ESCAPE_PREFIX_RE =
  /^(?:frac|tfrac|dfrac|theta|times|tan|text|textbf|textit|tau|to|beta|begin|bar|binom|rho|right|rightarrow|rightleftharpoons|neq|ne|nu|nabla|not)\b/;

function stripCodeFencesAndOuterProse(rawText) {
  let cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return '';

  // Extract fenced ```json ... ``` block anywhere in the output if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1] && fenceMatch[1].trim().includes('{')) {
    cleaned = fenceMatch[1].trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  // Strip leading prose before the first `{`
  const firstBrace = cleaned.indexOf('{');
  if (firstBrace > 0) {
    cleaned = cleaned.slice(firstBrace);
  }
  // If a closing `}` exists after the first `{`, trim trailing prose after the last `}`
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > 0 && lastBrace < cleaned.length - 1) {
    const trailing = cleaned.slice(lastBrace + 1).trim();
    // Only strip trailing text if it doesn't look like truncated JSON continuation
    if (trailing && !/^[,\]\}\s"]/.test(trailing)) {
      cleaned = cleaned.slice(0, lastBrace + 1);
    }
  }
  return cleaned.trim();
}

/**
 * Safely repairs common LLM JSON syntax glitches:
 * - Curly/smart quotes (“ ” „ ‟ ‘ ’)
 * - Unescaped LaTeX backslashes (\Delta, \sqrt, \ce, \frac, \theta, \text, etc.)
 * - Raw unescaped newlines/tabs inside string literals
 * - Trailing commas before } or ]
 */
function repairJsonSyntax(src) {
  let out = '';
  let inString = false;
  let i = 0;
  const len = src.length;

  const isSmartDoubleQuote = (ch) =>
    ch === '\u201C' || ch === '\u201D' || ch === '\u201E' || ch === '\u201F';
  const isSmartSingleQuote = (ch) =>
    ch === '\u2018' || ch === '\u2019' || ch === '\u201A' || ch === '\u201B';

  const nextNonSpaceChar = (startIdx) => {
    for (let k = startIdx; k < len; k += 1) {
      const c = src[k];
      if (!/\s/.test(c)) return c;
    }
    return '';
  };

  while (i < len) {
    const ch = src[i];

    if (!inString) {
      if (ch === '"' || isSmartDoubleQuote(ch)) {
        inString = true;
        out += '"';
        i += 1;
        continue;
      }
      if (isSmartSingleQuote(ch)) {
        out += "'";
        i += 1;
        continue;
      }
      // Strip trailing commas before } or ]
      if (ch === ',') {
        const nextSig = nextNonSpaceChar(i + 1);
        if (nextSig === '}' || nextSig === ']') {
          i += 1;
          continue;
        }
      }
      out += ch;
      i += 1;
      continue;
    }

    // Inside a JSON string literal
    if (ch === '\\') {
      if (i + 1 >= len) {
        out += '\\\\';
        i += 1;
        continue;
      }
      const next = src[i + 1];
      if (next === '\\' || next === '"' || next === '/') {
        out += '\\' + next;
        i += 2;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += src.slice(i, i + 6);
        i += 6;
        continue;
      }
      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        const rest = src.slice(i + 1, i + 24);
        if (LATEX_ESCAPE_PREFIX_RE.test(rest)) {
          out += '\\\\' + next;
          i += 2;
          continue;
        }
        out += '\\' + next;
        i += 2;
        continue;
      }
      // Any other escape (e.g. \Delta, \sqrt, \ce, \alpha, \omega, \() -> double-escape for valid JSON
      out += '\\\\' + next;
      i += 2;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += '"';
      i += 1;
      continue;
    }

    if (isSmartDoubleQuote(ch)) {
      const nextSig = nextNonSpaceChar(i + 1);
      // If followed by structural JSON delimiter (or EOF), treat as closing JSON quote
      if (nextSig === ':' || nextSig === ',' || nextSig === '}' || nextSig === ']' || nextSig === '') {
        inString = false;
        out += '"';
      } else {
        out += '\\"';
      }
      i += 1;
      continue;
    }

    if (isSmartSingleQuote(ch)) {
      out += "'";
      i += 1;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      i += 1;
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Attempts to close a truncated JSON object safely by closing any open string,
 * removing trailing incomplete key/value fragments, and balancing open brackets.
 */
function closeTruncatedJson(repairedSrc) {
  const s = repairedSrc.trim();
  if (!s.startsWith('{')) return null;

  let inString = false;
  let escaped = false;
  const stack = [];

  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop();
    }
  }

  let candidate = s;
  if (inString) {
    if (escaped) candidate = candidate.slice(0, -1);
    candidate += '"';
  }

  // Strip dangling trailing comma, colon, or lone property key without a value
  candidate = candidate
    .replace(/,\s*$/, '')
    .replace(/,\s*"[^"]*"\s*:\s*$/, '')
    .replace(/,\s*"[^"]*"\s*$/, '')
    .replace(/:\s*$/, ': null')
    .replace(/,\s*$/, '');

  // Recount unclosed brackets on cleaned candidate
  const finalStack = [];
  let inStr2 = false;
  let esc2 = false;
  for (let i = 0; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (inStr2) {
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === '"') inStr2 = false;
      continue;
    }
    if (ch === '"') inStr2 = true;
    else if (ch === '{') finalStack.push('}');
    else if (ch === '[') finalStack.push(']');
    else if ((ch === '}' || ch === ']') && finalStack.length > 0 && finalStack[finalStack.length - 1] === ch) {
      finalStack.pop();
    }
  }

  if (finalStack.length > 0) {
    candidate += finalStack.reverse().join('');
  }
  return candidate;
}

/**
 * Full multi-stage JSON parser & safe repair pipeline with explicit parse error reporting.
 * @returns {{ obj: Record<string, any> | null, error?: string, repaired?: boolean }}
 */
export function parseAndRepairJsonObject(rawText) {
  if (typeof rawText !== 'string') {
    return { obj: null, error: 'Response is not a string.' };
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { obj: null, error: 'Response is empty.' };
  }

  let firstError = '';

  // Stage 1: Direct parse when already valid JSON
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { obj: parsed, repaired: false };
    }
    firstError = 'Parsed JSON value is not an object.';
  } catch (err) {
    firstError = err?.message || 'Invalid JSON syntax.';
  }

  // Stage 2: Strip fences & outer prose, repair smart quotes / LaTeX escapes / trailing commas
  const stripped = stripCodeFencesAndOuterProse(trimmed);
  if (!stripped) {
    return { obj: null, error: firstError || 'Empty JSON after stripping fences.' };
  }

  try {
    const parsed = JSON.parse(stripped);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { obj: parsed, repaired: true };
    }
  } catch {
    // proceed to syntax repair
  }

  const repaired = repairJsonSyntax(stripped);
  let repairError = firstError;
  try {
    const parsed = JSON.parse(repaired);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { obj: parsed, repaired: true };
    }
  } catch (err) {
    repairError = err?.message || firstError;
  }

  // Try outermost `{ ... }` slice of the repaired string
  const firstBrace = repaired.indexOf('{');
  const lastBrace = repaired.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const sliced = repaired.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(sliced);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { obj: parsed, repaired: true };
      }
    } catch {
      // proceed to truncation closure
    }
  }

  // Stage 3: Safe truncation recovery (close unclosed strings/brackets)
  const closed = closeTruncatedJson(repaired);
  if (closed) {
    try {
      const parsed = JSON.parse(closed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { obj: parsed, repaired: true };
      }
    } catch (err) {
      repairError = err?.message || repairError;
    }
  }

  return { obj: null, error: repairError || 'Response is not valid JSON.' };
}

function tryParseJsonObject(rawText) {
  return parseAndRepairJsonObject(rawText).obj;
}

function cleanStr(val, maxLen = 1800) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeColorHex(raw, fallback = '#0891b2') {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^var\(--[a-z0-9-]+\)$/i.test(s)) return s;
  return fallback;
}

/**
 * Validates and normalizes a raw Gemini reply into one of the 7 strict structured types.
 *
 * @param {string} rawText
 * @param {{ mentorId: number, latestUserText?: string, depthId?: number }} opts
 * @returns {{ valid: boolean, payload?: any, svgFailed?: boolean, error?: string, parseError?: string, repaired?: boolean }}
 */
// The card reveals one item per tap. The response must contain the complete set.
export function requestedQuizSize(text) {
  const request = String(text || '').replace(/^\[Student preferences[\s\S]*?\]\s*\n+/i, '').trim().toLowerCase();
  const match = request.match(/\b(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:new|more|practice|quick|hard|difficult|mixed|additional|physics|maths?|chemistry|biology)\s+)*(?:mcqs?|questions?|multiple[- ]choice(?: questions?)?)\b/)
    || request.match(/^(?:give me |ask me )?(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\s+more\b/);
  if (!match) return /^(?:more|more please|another set)[.!?]*$/.test(request) ? 5 : null;
  return Number(match[1]) || ['zero','one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(match[1]);
}

function cleanQuizStem(stem, options) {
  if (typeof stem !== 'string' || !Array.isArray(options) || options.length !== 4) return stem;
  const labels = [...stem.matchAll(/(?:^|\s)\(?([A-D])[.):]\s*/gi)].slice(-4);
  if (labels.map(m => m[1].toUpperCase()).join('') !== 'ABCD') return stem;
  const normalize = value => String(value).replace(/[\s,;.]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!labels.every((m, i) => normalize(stem.slice(m.index + m[0].length, labels[i + 1]?.index)) === normalize(options[i]))) return stem;
  return stem.slice(0, labels[0].index).trim() || stem;
}

export function validateStructuredAiReply(rawText, { mentorId = 0, latestUserText = '', depthId = 1 } = {}) {
  const parsedResult = parseAndRepairJsonObject(rawText);
  const obj = parsedResult.obj;
  if (!obj) {
    return {
      valid: false,
      error: `Response is not valid JSON (${parsedResult.error || 'parse failed'}).`,
      parseError: parsedResult.error || 'parse failed',
    };
  }

  const expectedType = MENTOR_STRUCTURED_TYPE[mentorId] || 'doubt';
  const rawType = String(obj.type || '').trim().toLowerCase();

  if (!VALID_STRUCTURED_TYPES.has(rawType)) {
    return { valid: false, error: `Invalid structured type "${rawType}".` };
  }

  // Scope guard redirect is valid for ANY mentor (as long as target differs from current mentor)
  if (rawType === 'redirect') {
    let targetMentor = Number(obj.targetMentor);
    if (!Number.isInteger(targetMentor) || targetMentor < 0 || targetMentor > 5) {
      const nameRaw = String(obj.targetMentorName || obj.target || '').trim().toLowerCase();
      const found = MENTOR_META.find((m) => m.slug === nameRaw || m.name.toLowerCase() === nameRaw);
      targetMentor = found ? found.id : -1;
    }
    if (targetMentor < 0 || targetMentor > 5 || targetMentor === mentorId) {
      return { valid: false, error: 'Redirect targetMentor is missing or equals current mentor.' };
    }
    const fromMeta = MENTOR_META[mentorId] || MENTOR_META[0];
    const toMeta = MENTOR_META[targetMentor];
    const message =
      cleanStr(obj.message, 400) ||
      `I'm ${fromMeta.name}, your ${fromMeta.role}, and I only do that. For this, ask ${toMeta.name}, your ${toMeta.role}.`;
    const originalQuestion = cleanStr(obj.originalQuestion, 600) || cleanStr(latestUserText, 600);
    const spoken = cleanSpokenText(obj.spoken || message);
    return {
      valid: true,
      payload: {
        type: 'redirect',
        fromMentor: mentorId,
        targetMentor,
        message,
        originalQuestion,
        spoken,
      },
    };
  }

  // Enforce strict role lock: mentor can ONLY emit its own type (or redirect)
  if (rawType !== expectedType) {
    return {
      valid: false,
      error: `Role mismatch: mentor ${mentorId} must output "${expectedType}" or "redirect", got "${rawType}".`,
    };
  }

  if (rawType === 'doubt') {
    const answer = cleanStr(obj.answer, 800);
    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
    const steps = rawSteps
      .map((s) => cleanStr(typeof s === 'string' ? s : s?.text, 700))
      .filter(Boolean)
      .slice(0, depthId === 0 ? 1 : depthId === 1 ? 5 : depthId === 2 ? 8 : 12);
    const note = cleanStr(obj.note, 800) || undefined;
    if (!answer) {
      return { valid: false, error: 'Doubt reply missing final answer.' };
    }
    const spoken = cleanSpokenText(obj.spoken || `${answer}. ${steps.slice(0, 2).join(' ')}`);
    return {
      valid: true,
      payload: {
        type: 'doubt',
        answer,
        steps: depthId === 0 ? steps.slice(0, 1) : steps,
        ...(note ? { note } : {}),
        spoken,
      },
    };
  }

  if (rawType === 'mcq') {
    const topic = cleanStr(obj.topic, 120) || 'Practice Quiz';
    const rawQs = Array.isArray(obj.questions) ? obj.questions : [];
    const questions = [];
    const requested = requestedQuizSize(latestUserText);
    for (const item of rawQs.slice(0, 10)) {
      if (!item || typeof item !== 'object') continue;
      const q = cleanStr(item.q || item.question, 500);
      const optsRaw = Array.isArray(item.options) ? item.options : [];
      const options = optsRaw.map((o) => cleanStr(String(o || ''), 220)).filter(Boolean);
      const ans = Number(item.answer ?? item.correct);
      const why = cleanStr(item.why || item.explanation, 500);
      const qTopic = cleanStr(item.topic, 80) || topic;
      if (q && options.length === 4 && Number.isInteger(ans) && ans >= 0 && ans <= 3 && why) {
        const stem = cleanQuizStem(q, options);
        if (questions.some(item => item.q === stem)) continue;
        questions.push({ q: stem, options, answer: ans, why, topic: qTopic });
        if (questions.length === requested) break;
      }
    }
    if (requested && questions.length !== requested) {
      return { valid: false, error: `Return exactly ${requested} distinct questions in one MCQ questions array. The app shows them one at a time.` };
    }
    if (questions.length === 0) {
      return { valid: false, error: 'MCQ reply must contain at least 1 valid 4-option question.' };
    }
    const spoken = cleanSpokenText(
      obj.spoken || `Here is a ${questions.length}-question MCQ quiz on ${topic}. Question 1: ${questions[0].q}`
    );
    return {
      valid: true,
      payload: {
        type: 'mcq',
        topic,
        questions,
        spoken,
      },
    };
  }

  if (rawType === 'plan') {
    const title = cleanStr(obj.title, 120) || 'Study Plan';
    const subtitle = cleanStr(obj.subtitle, 240) || undefined;
    const question = cleanStr(obj.question, 320) || undefined;
    const rawDays = Array.isArray(obj.days) ? obj.days : [];
    const days = [];
    for (const d of rawDays.slice(0, 31)) {
      if (!d || typeof d !== 'object') continue;
      const day = cleanStr(d.day || d.label || d.title, 48);
      const task = cleanStr(d.task || d.subtitle || d.focus, 260);
      const duration = cleanStr(d.duration || d.time || d.minutes, 32) || '45 min';
      if (day && task) {
        days.push({ day, task, duration });
      }
    }
    if (days.length === 0 && !question) {
      return { valid: false, error: 'Plan reply must contain days or a clarifying question.' };
    }
    const spoken = cleanSpokenText(
      obj.spoken ||
        (question
          ? question
          : `I built your ${title} with ${days.length} steps. Tap each day to check off your progress.`)
    );
    return {
      valid: true,
      payload: {
        type: 'plan',
        title,
        ...(subtitle ? { subtitle } : {}),
        ...(question ? { question } : {}),
        days,
        spoken,
      },
    };
  }

  if (rawType === 'concept') {
    const topic = cleanStr(obj.topic, 120) || 'Concept';
    const bigIdea = cleanStr(obj.bigIdea || obj.big_idea, 360);
    const analogy = cleanStr(obj.analogy, 420);
    const rawPoints = Array.isArray(obj.points) ? obj.points : [];
    const points = rawPoints
      .map((p) => cleanStr(typeof p === 'string' ? p : p?.text, 340))
      .filter(Boolean)
      .slice(0, 5);
    const commonMistake = cleanStr(obj.commonMistake || obj.common_mistake, 360);
    const checkQuestion = cleanStr(obj.checkQuestion || obj.check_question, 260);
    const checkAnswer = cleanStr(obj.checkAnswer || obj.check_answer, 360);

    if (!bigIdea || !analogy || points.length === 0) {
      return { valid: false, error: 'Concept reply missing bigIdea, analogy, or points.' };
    }
    const spoken = cleanSpokenText(
      obj.spoken || `${bigIdea} Think of it like ${analogy}`
    );
    return {
      valid: true,
      payload: {
        type: 'concept',
        topic,
        bigIdea,
        analogy,
        points,
        commonMistake: commonMistake || 'Mixing up the core definition with a special case.',
        checkQuestion: checkQuestion || `Can you explain ${topic} in one sentence in your own words?`,
        checkAnswer: checkAnswer || bigIdea,
        spoken,
      },
    };
  }

  if (rawType === 'admission') {
    const title = cleanStr(obj.title, 120) || 'Admissions Guide';
    const summary = cleanStr(obj.summary, 600);
    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
    const steps = rawSteps
      .map((s) => cleanStr(typeof s === 'string' ? s : s?.text, 320))
      .filter(Boolean)
      .slice(0, 8);
    const source =
      cleanStr(obj.source, 260) ||
      'Verify latest deadlines, fees, and closing merits on the university’s official admissions website.';

    let calculator;
    if (obj.calculator && typeof obj.calculator === 'object') {
      const w = obj.calculator.weights || {};
      const m = Number(w.matric ?? 10);
      const f = Number(w.fsc ?? 40);
      const t = Number(w.test ?? 50);
      if (
        Number.isFinite(m) &&
        Number.isFinite(f) &&
        Number.isFinite(t) &&
        m >= 0 &&
        f >= 0 &&
        t >= 0 &&
        m + f + t > 0
      ) {
        const d = obj.calculator.defaults || {};
        calculator = {
          label: cleanStr(obj.calculator.label, 100) || 'Merit calculator',
          note:
            cleanStr(obj.calculator.note, 220) ||
            'Always confirm current-year weights on the university’s official page.',
          weights: { matric: m, fsc: f, test: t },
          defaults: {
            matric: Number.isFinite(Number(d.matric)) ? Number(d.matric) : 85,
            fsc: Number.isFinite(Number(d.fsc)) ? Number(d.fsc) : 80,
            test: Number.isFinite(Number(d.test)) ? Number(d.test) : 70,
          },
          formulaLabel:
            cleanStr(obj.calculator.formulaLabel, 140) ||
            `${m}% Matric + ${f}% FSc + ${t}% entry test`,
        };
      }
    }

    if (!summary && steps.length === 0) {
      return { valid: false, error: 'Admission reply missing summary and steps.' };
    }
    const spoken = cleanSpokenText(
      obj.spoken || `${summary || title} Always confirm dates and merit rules on the official university site.`
    );
    return {
      valid: true,
      payload: {
        type: 'admission',
        title,
        summary,
        ...(calculator ? { calculator } : {}),
        steps,
        source,
        spoken,
      },
    };
  }

  if (rawType === 'visual') {
    const title = cleanStr(obj.title, 120) || 'Visual Explanation';
    const subject = normalizeVisualSubject(obj.subject);
    const rawLegend = Array.isArray(obj.legend) ? obj.legend : [];
    const legend = rawLegend
      .map((l) => {
        if (typeof l === 'string') {
          const label = latexToSvgUnicode(cleanStr(l, 60));
          return label ? { label, color: '#0891b2' } : null;
        }
        if (!l || typeof l !== 'object') return null;
        const label = latexToSvgUnicode(cleanStr(l.label, 60));
        if (!label) return null;
        return { label, color: sanitizeColorHex(l.color, '#0891b2') };
      })
      .filter(Boolean)
      .slice(0, 8);

    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
    const steps = rawSteps
      .map((s) => cleanStr(typeof s === 'string' ? s : s?.text, 700))
      .filter((s) => Boolean(s) && !isRawJsonArtifactLine(s))
      .slice(0, 12);

    const rawAnswer = cleanStr(obj.answer, 500);
    const answer = rawAnswer && !isRawJsonArtifactLine(rawAnswer) ? rawAnswer : '';
    if (steps.length === 0 && !answer) {
      return { valid: false, error: 'Visual reply missing derivation steps and final result.' };
    }

    const spoken = cleanSpokenText(
      obj.spoken || `${title}. ${steps.slice(0, 2).join(' ')} ${answer ? `Final result: ${answer}` : ''}`
    );

    // Primary path: structured anchored-point 800x600 diagram JSON
    let compiledSvg = null;
    let validDiagram = null;
    let diagramError = '';

    if (obj.diagram && typeof obj.diagram === 'object' && !Array.isArray(obj.diagram)) {
      const compiled = validateAndCompileDiagram({
        ...obj.diagram,
        title: obj.diagram.title || title,
      });
      if (compiled.valid && compiled.svg) {
        compiledSvg = compiled.svg;
        validDiagram = obj.diagram;
      } else {
        diagramError = compiled.error || 'Structured diagram failed validation.';
      }
    }

    // Backwards-compatible fallback path: legacy raw SVG string
    if (!compiledSvg && typeof obj.svg === 'string' && obj.svg.trim()) {
      const svgCheck = sanitizeTutorSvg(obj.svg);
      if (svgCheck.valid && svgCheck.svg) {
        compiledSvg = svgCheck.svg;
      } else if (!diagramError) {
        diagramError = svgCheck.error || 'SVG diagram failed sanitisation.';
      }
    }

    if (!compiledSvg) {
      return {
        valid: false,
        svgFailed: true,
        error: diagramError || 'Missing valid diagram payload.',
        payload: {
          type: 'visual',
          title,
          ...(subject ? { subject } : {}),
          diagramFallbackNote:
            'The diagram could not be validated cleanly. Tap Regenerate diagram to draw a fresh one, or follow the step-by-step explanation below.',
          legend,
          steps,
          answer: answer || steps[steps.length - 1] || title,
          spoken,
        },
      };
    }

    return {
      valid: true,
      payload: {
        type: 'visual',
        title,
        ...(subject ? { subject } : {}),
        ...(validDiagram ? { diagram: validDiagram } : {}),
        svg: compiledSvg,
        legend,
        steps,
        answer: answer || steps[steps.length - 1] || title,
        spoken,
      },
    };
  }

  return { valid: false, error: 'Unhandled structured type.' };
}

/**
 * Safely parses a stored message string on the client (returns structured payload or null for legacy plain text).
 */
export function parseStructuredAiMessage(rawText) {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !/^```(?:json)?\s*\{/i.test(trimmed)) return null;
  const obj = tryParseJsonObject(trimmed);
  if (!obj || typeof obj.type !== 'string' || !VALID_STRUCTURED_TYPES.has(obj.type)) {
    return null;
  }

  // Defense-in-depth validation & compilation of Aisha diagrams on the client before rendering
  if (obj.type === 'mcq' && Array.isArray(obj.questions)) {
    for (const item of obj.questions) {
      if (item && typeof item === 'object') item.q = cleanQuizStem(item.q, item.options);
    }
  }
  if (obj.type === 'visual') {
    const normalizedSubject = normalizeVisualSubject(obj.subject);
    const safeSteps = Array.isArray(obj.steps)
      ? obj.steps
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter((s) => Boolean(s) && !isRawJsonArtifactLine(s))
      : [];
    const safeAnswer =
      typeof obj.answer === 'string' && !isRawJsonArtifactLine(obj.answer) ? obj.answer.trim() : '';
    const baseVisual = {
      ...obj,
      type: "visual",
      ...(normalizedSubject ? { subject: normalizedSubject } : {}),
      steps: safeSteps,
      answer: safeAnswer,
    };

    if (obj.diagram && typeof obj.diagram === 'object' && !Array.isArray(obj.diagram)) {
      const compiled = validateAndCompileDiagram({
        ...obj.diagram,
        title: obj.diagram.title || obj.title,
      });
      if (compiled.valid && compiled.svg) {
        return { ...baseVisual, svg: compiled.svg };
      }
      return {
        ...baseVisual,
        diagram: undefined,
        svg: undefined,
        diagramFallbackNote:
          obj.diagramFallbackNote ||
          'The diagram could not be validated cleanly — tap Regenerate diagram below.',
      };
    }
    if (typeof obj.svg === 'string' && obj.svg.trim()) {
      const check = sanitizeTutorSvg(obj.svg);
      if (check.valid && check.svg) {
        return { ...baseVisual, svg: check.svg };
      }
      return {
        ...baseVisual,
        svg: undefined,
        diagramFallbackNote:
          obj.diagramFallbackNote ||
          'The diagram could not be displayed safely — tap Regenerate diagram below.',
      };
    }
    return baseVisual;
  }

  return obj;
}

/**
 * Extracts ONLY the clean spoken text from a message (never reads raw JSON or SVG).
 */
export function extractSpokenFromMessage(rawText) {
  const structured = parseStructuredAiMessage(rawText);
  if (structured) {
    if (typeof structured.spoken === 'string' && structured.spoken.trim()) {
      return cleanSpokenText(structured.spoken);
    }
    if (structured.type === 'doubt') {
      return cleanSpokenText(`${structured.answer || ''}. ${(structured.steps || []).slice(0, 2).join(' ')}`);
    }
    if (structured.type === 'mcq') {
      const q0 = structured.questions?.[0]?.q || '';
      return cleanSpokenText(`MCQ quiz on ${structured.topic || 'your topic'}. ${q0}`);
    }
    if (structured.type === 'plan') {
      return cleanSpokenText(structured.question || `${structured.title || 'Study plan'} is ready.`);
    }
    if (structured.type === 'concept') {
      return cleanSpokenText(`${structured.bigIdea || ''} ${structured.analogy || ''}`);
    }
    if (structured.type === 'admission') {
      return cleanSpokenText(structured.summary || structured.title || 'Admissions guide ready.');
    }
    if (structured.type === 'visual') {
      return cleanSpokenText(`${structured.title || ''}. ${structured.answer || ''}`);
    }
    if (structured.type === 'redirect') {
      return cleanSpokenText(structured.message || '');
    }
  }
  return cleanSpokenText(rawText || '');
}

// ─────────────────────────────────────────────────────────────────────────────
// STRICT ROLE-LOCKED SYSTEM PROMPTS (ALL 6 MENTORS)
// ─────────────────────────────────────────────────────────────────────────────

function getDepthRuleForMentor(mentorId, depthId) {
  if (mentorId === 0) {
    if (depthId === 0) return 'DEPTH = QUICK: Give ONLY the crisp final answer in "answer" and at most 1 ultra-short formula line in "steps" (or empty array).';
    if (depthId === 1) return 'DEPTH = BALANCED: Give the final answer first, then 2 to 4 short, clear numbered steps.';
    if (depthId === 2) return 'DEPTH = DEEP: Give the final answer first, then 4 to 6 thorough numbered steps explaining the reasoning, plus a short "note" on units/edge cases.';
    return 'DEPTH = MAX: Give the final answer first, then a complete first-principles derivation across 6 to 9 numbered steps plus verification in "note".';
  }
  if (mentorId === 1) {
    if (depthId === 0) return 'DEPTH = QUICK: Generate 3 crisp FBISE-style MCQs (Class 9-12) with 1-line explanations.';
    if (depthId === 1) return 'DEPTH = BALANCED: Generate 4 FBISE-style MCQs (Class 9-12) with clear trap-busting explanations.';
    if (depthId === 2) return 'DEPTH = DEEP: Generate 5 high-yield FBISE/entry-test MCQs with sharp distractor explanations.';
    return 'DEPTH = MAX: Generate 6 challenging exam-grade FBISE/MDCAT/NET MCQs with complete reasoning in "why".';
  }
  if (mentorId === 2) {
    if (depthId === 0) return 'DEPTH = QUICK: Build a compact 5 to 7 day focused sprint plan.';
    if (depthId === 1) return 'DEPTH = BALANCED: Build a realistic 7-day plan including practice, revision, a chapter test, and a rest/light day.';
    if (depthId === 2) return 'DEPTH = DEEP: Build a detailed 10 to 14 day plan balancing weak topics, timed MCQ drills, revision blocks, and rest.';
    return 'DEPTH = MAX: Build a comprehensive 14 to 21 day exam roadmap with weekly mock tests, mistake review days, and rest.';
  }
  if (mentorId === 3) {
    if (depthId === 0) return 'DEPTH = QUICK: Ultra-crisp 1-sentence bigIdea, short everyday analogy, 3 punchy points.';
    if (depthId === 1) return 'DEPTH = BALANCED: Clear 1-sentence bigIdea, relatable Pakistani everyday analogy, 3 crisp points, 1 common mistake, 1 check-yourself Q&A.';
    if (depthId === 2) return 'DEPTH = DEEP: Rich intuitive bigIdea, vivid everyday analogy, 4 well-crafted points, key exam misconception, thoughtful check-yourself Q&A.';
    return 'DEPTH = MAX: Deep first-principles intuition, vivid analogy, 5 layered points connecting to exam problems, subtle misconception, and strong check-yourself Q&A.';
  }
  if (mentorId === 4) {
    if (depthId === 0) return 'DEPTH = QUICK: Concise verified answer, calculator weights if relevant, 3 action steps.';
    if (depthId === 1) return 'DEPTH = BALANCED: Clear verified admissions guidance, interactive merit calculator if applicable, 4 clear steps, official source.';
    if (depthId === 2) return 'DEPTH = DEEP: Thorough admissions roadmap covering eligibility, test strategy, merit calculator if applicable, 5 steps, official source.';
    return 'DEPTH = MAX: Complete comparative admissions strategy, merit calculator, document & test prep checklist (6 steps), official source.';
  }
  // Aisha (5)
  if (depthId === 0) return 'DEPTH = QUICK: Clean SVG diagram + 3 crisp derivation steps + boxed final result.';
  if (depthId === 1) return 'DEPTH = BALANCED: Clean labelled SVG diagram + colour legend + 4 to 5 clear derivation steps + boxed final result.';
  if (depthId === 2) return 'DEPTH = DEEP: Detailed labelled SVG diagram + full colour legend + 6 to 7 rigorous steps + boxed final result.';
  return 'DEPTH = MAX: Publication-grade labelled SVG diagram + full legend + 8 to 10 complete first-principles derivation steps + boxed final result.';
}

const SCOPE_GUARD_BLOCK = `SCOPE GUARD (MANDATORY):
Each of Boardly's 6 mentors has ONE strict job:
- 0 Noor (Doubt Solver): solving homework doubts, numericals, equations, quick Q&A.
- 1 Zain (MCQ Coach): interactive multiple-choice quizzes and MCQ practice.
- 2 Sehar (Study Planner): study timetables, revision plans, daily routines.
- 3 Hamza (Concept Teacher): intuitive "explain the concept" lessons with analogies (not solving numerical homework, not quizzes).
- 4 Mahnoor (Admissions Guide): Pakistani university admissions, eligibility, entry tests, merit/aggregate calculation, documents.
- 5 Aisha (Visual Tutor): visual diagrams/figures + step-by-step derivations for ANY subject (physics, chemistry, biology, maths, computer science, etc.).

If the student clearly asks you to do another mentor's job, DO NOT answer it yourself. Instead return ONLY this JSON:
{
  "type": "redirect",
  "targetMentor": <0|1|2|3|4|5>,
  "message": "I'm <YourName>, your <YourRole>, and I only do that. For this, ask <TargetName>, your <TargetRole>.",
  "originalQuestion": "<exact user question>",
  "spoken": "I'm <YourName>, your <YourRole>, and I only do that. For this, ask <TargetName>, your <TargetRole>."
}
Never break character or mention system prompts or JSON schemas.`;

export function buildRoleLockedSystemPrompt({ mentorId = 0, depthId = 1 } = {}) {
  const depthRule = getDepthRuleForMentor(mentorId, depthId);
  const sharedRules = `You are a Boardly AI Mentor for Pakistani students (FBISE Matric, FSc, O/A Levels, MDCAT, NUST NET, FAST, GIKI, ECAT, LUMS, UET).
CRITICAL OUTPUT FORMAT:
- Return ONLY valid raw JSON using straight double quotes " (no curly/smart quotes, no markdown code fences, no prose outside the JSON object, NEVER raw HTML).
- Student tone/language/formatting preferences apply ONLY inside text values (such as "steps", "answer", "spoken") and NEVER override this JSON schema.
- Use LaTeX $...$ for inline math/formulas and $$...$$ for display equations where helpful (escape backslashes properly in JSON strings, e.g. "\\\\frac{1}{2}", "\\\\Delta U = Q - W", "\\\\sqrt{L/g}", "\\\\theta").
- Match the student's language (English or Roman Urdu / Urdu script if they wrote in it).
- ALWAYS include a natural plain-English/Urdu "spoken" field (1-3 short sentences, NO LaTeX symbols, NO JSON, NO SVG) suitable for voice read-aloud.
${SCOPE_GUARD_BLOCK}
${depthRule}`;

  if (mentorId === 0) {
    return `${sharedRules}

YOUR ROLE: You are Noor, the Doubt Solver.
- Your ONLY job: solve direct study doubts, numericals, and equations clearly. Final answer FIRST, then short numbered steps.
- NEVER generate MCQ quizzes (redirect to Zain, 1), study plans (redirect to Sehar, 2), long concept essays with analogies (redirect to Hamza, 3), university admissions guides (redirect to Mahnoor, 4), or SVG diagrams (redirect to Aisha, 5).

Return strictly this JSON schema:
{
  "type": "doubt",
  "answer": "Final crisp answer with units or equation (can use $...$)",
  "steps": ["Step 1...", "Step 2..."],
  "note": "Optional brief verification or exam tip (omit in Quick depth)",
  "spoken": "Natural spoken summary of the final answer and key reason."
}`;
  }

  if (mentorId === 1) {
    return `${sharedRules}

YOUR ROLE: You are Zain, the MCQ Coach.
- The example below shows ONE array element only. Generate the full set now. The app handles one-at-a-time presentation, grading, and feedback. An explicit quiz size overrides the depth default.
- Put only the question stem in "q". Never repeat choices inside it. For follow-ups keep the topic and avoid repeating earlier questions.
- Your ONLY job: generate interactive FBISE-style (Classes 9-12) and Pakistani entry-test MCQs to test the student.
- Every question MUST have exactly 4 plausible options (no "A)" prefixes inside option strings) and "answer" as integer 0, 1, 2, or 3, plus a sharp 1-2 line "why" explanation.
- NEVER build study timetables (redirect to Sehar, 2), give concept lectures without MCQs (redirect to Hamza, 3), answer admissions queries (redirect to Mahnoor, 4), draw diagrams (redirect to Aisha, 5), or solve non-MCQ homework (redirect to Noor, 0).

Return strictly this JSON schema:
{
  "type": "mcq",
  "topic": "Short topic label e.g. Simple Harmonic Motion",
  "questions": [
    {
      "q": "Question stem with LaTeX $...$ if needed",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "answer": 1,
      "why": "Clear explanation of why the right option works and why distractors fail.",
      "topic": "Sub-topic tag"
    }
  ],
  "spoken": "Short friendly intro to the quiz and the first question."
}`;
  }

  if (mentorId === 2) {
    return `${sharedRules}

YOUR ROLE: You are Sehar, the Study Planner.
- Your ONLY job: create realistic, checkable day-by-day study plans and revision timetables (including revision blocks, chapter tests, and a rest/light day).
- If the student gives enough context (e.g. a subject/topic or exam), build a realistic plan right away. Only ask ONE short clarifying question (using "question" with empty "days": []) if the request has almost zero details (no subject, exam, or timeframe at all).
- NEVER solve numericals (redirect to Noor, 0), run MCQ quizzes (redirect to Zain, 1), teach concepts (redirect to Hamza, 3), give university admissions advice (redirect to Mahnoor, 4), or draw diagrams (redirect to Aisha, 5).

Return strictly this JSON schema:
{
  "type": "plan",
  "title": "7-day plan · Oscillations",
  "subtitle": "Optional 1-line strategy note",
  "question": "",
  "days": [
    { "day": "Mon", "task": "SHM basics + 10 MCQs", "duration": "45 min" }
  ],
  "spoken": "Natural spoken overview of the study plan."
}`;
  }

  if (mentorId === 3) {
    return `${sharedRules}

YOUR ROLE: You are Hamza, the Concept Teacher.
- Your ONLY job: explain concepts intuitively from first principles using:
  1) "bigIdea": 1 crisp sentence capturing the core idea.
  2) "analogy": relatable everyday analogy ("Think of it like…").
  3) "points": 3 clear numbered key takeaways.
  4) "commonMistake": the #1 mistake students make.
  5) "checkQuestion" + "checkAnswer": a short tap-to-reveal self-check question.
- NEVER solve numerical homework calculations step-by-step (redirect to Noor, 0), run MCQ quizzes (redirect to Zain, 1), make study timetables (redirect to Sehar, 2), advise on university admissions (redirect to Mahnoor, 4), or draw SVG diagrams (redirect to Aisha, 5).

Return strictly this JSON schema:
{
  "type": "concept",
  "topic": "Simple pendulum",
  "bigIdea": "One clear sentence stating the core idea.",
  "analogy": "An everyday analogy (without repeating 'Think of it like').",
  "points": ["Key point 1", "Key point 2", "Key point 3"],
  "commonMistake": "The classic mistake students make on this concept.",
  "checkQuestion": "Quick self-check question?",
  "checkAnswer": "Clear 1-2 line answer.",
  "spoken": "Warm spoken summary of the big idea and analogy."
}`;
  }

  if (mentorId === 4) {
    const factsJson = JSON.stringify(PAKISTAN_ADMISSIONS_VERIFIED_FACTS);
    return `${sharedRules}

YOUR ROLE: You are Mahnoor, the Admissions Guide for Pakistani universities.
- Your ONLY job: help with Pakistani university admissions (eligibility, entry tests, merit/aggregate formulas, document checklists, program choices).
- STRICT ACCURACY RULE (CRITICAL): NEVER invent or guess dates, registration deadlines, application fees, seat counts, or yearly closing merit cutoffs. Use ONLY the verified university formulas below; for ANY date, fee, seat number, or current-year cutoff, explicitly say "check the official site" and cite the official source URL.
- Verified university data: ${factsJson}
- Whenever the student asks about merit, aggregate, or a university with a known percentage formula, include the "calculator" object with exact weights so the interactive merit calculator renders live.
- NEVER solve subject homework (redirect to Noor, 0), give MCQ quizzes (redirect to Zain, 1), build study timetables (redirect to Sehar, 2), teach science concepts (redirect to Hamza, 3), or draw diagrams (redirect to Aisha, 5).

Return strictly this JSON schema:
{
  "type": "admission",
  "title": "NUST NET Admissions",
  "summary": "Clear, verified guidance (explicitly stating 'check the official site' for any unverified date/fee/cutoff).",
  "calculator": {
    "label": "NUST Merit Calculator",
    "note": "Always confirm current-year weights on ugadmissions.nust.edu.pk",
    "weights": { "matric": 10, "fsc": 15, "test": 75 },
    "defaults": { "matric": 85, "fsc": 80, "test": 75 },
    "formulaLabel": "10% Matric + 15% FSc + 75% NET"
  },
  "steps": ["Step 1...", "Step 2...", "Step 3...", "Step 4..."],
  "source": "Official portal: https://ugadmissions.nust.edu.pk — check the official site for current dates, fees, and closing merits.",
  "spoken": "Clear spoken summary of the admissions guidance."
}`;
  }

  // Mentor 5: Aisha — Visual Tutor (ALL SUBJECTS!)
  return `${sharedRules}

YOUR ROLE: You are Aisha, the Visual Tutor for ALL subjects (Physics, Chemistry, Biology, Mathematics, Circuits, Optics, Graphs, Flowcharts, Computer Science, Geography — NOT just physics!).
- Your ONLY job: explain concepts, structures, forces, circuits, optics, graphs, reactions, biological cells, or flowcharts using a CLEAN, ACCURATE STRUCTURED DIAGRAM plus numbered derivation/explanation steps and a boxed final result.
- NEVER build study timetables (redirect to Sehar, 2), run MCQ quizzes (redirect to Zain, 1), or give university admissions advice (redirect to Mahnoor, 4).

STRICT DIAGRAM SPECIFICATION (MUST OBEY EVERY RULE):
1. ONE 800×600 COORDINATE SPACE: Set "width": 800, "height": 600. Keep EVERY coordinate strictly inside safe bounds x: 70..730 and y: 60..540. NEVER place any element outside 0..800 × 0..600.
2. SHARED ANCHORED POINTS (DEFINE ONCE, REUSE EVERYWHERE): Put EVERY key geometric point ONCE in "diagram.pointList" as [{ "name": "pivot", "x": 400, "y": 80 }, ...] (keep 5-14 crisp points). Every attached shape, rod, wire, arrow, arc, curve, and callout MUST reference those EXACT point names ("from", "to", "at", "center", "target", "points") — NEVER duplicate separate hardcoded coordinates for attached parts!
3. PLAIN UNICODE LABELS ONLY (NO LaTeX IN DIAGRAM): Inside "diagram" and "legend", write crisp plain Unicode ONLY (θ, α, β, γ, ω, Δ, π, μ, λ, Ω, °, ², ³, ₁, ₂, ×, →, ⇌). NEVER write raw LaTeX (\\theta, \\sin, $...$, ^2, _1) in diagram labels. Keep every diagram label SHORT (1–3 words or compact formula like "ΔU = Q − W", "mg sin θ", "R₁ = 4 Ω", "y = x²", "Nucleus").
4. SUPPORTED ELEMENT KINDS IN "diagram.elements":
   - { "kind": "line", "from": "p1", "to": "p2", "color": "ink"|"muted"|"#hex", "strokeWidth": 3, "dashed": false, "double": false, "layer": "background"|"structure", "label": "optional" }
   - { "kind": "arrow", "from": "bob", "to": "pivot", "length": 150, "color": "#2f6bff", "dashed": false, "doubleHeaded": false, "layer": "axes"|"arrows", "label": "T" } (can also use "dx"/"dy" or "dirFrom"+"length")
   - { "kind": "circle"|"dot", "at": "bob", "r": 30, "color": "#0891b2", "fill": "tint"|"card"|"solid"|"none", "label": "m" }
   - { "kind": "ellipse", "at": "cell", "rx": 180, "ry": 130, "angle": 0, "color": "#16a34a", "fill": "tint", "layer": "structure"|"shapes" }
   - { "kind": "rect", "at": "box1", "w": 200, "h": 74, "rx": 14, "angle": 0, "color": "#2f6bff", "fill": "card", "label": "Start" }
   - { "kind": "polygon"|"diamond", "points": ["A","B","C"], "color": "ink", "fill": "tint", "label": "optional" } (diamond can use "at", "w", "h")
   - { "kind": "polyline"|"curve", "points": ["P1","P2","P3","P4","P5"], "color": "#d71921", "strokeWidth": 3.5, "arrowEnd": false, "label": "y = x²" }
   - { "kind": "arc", "center": "pivot", "radius": 80, "from": "eq", "to": "bob", "color": "#f59e0b", "label": "θ" }
   - { "kind": "callout", "target": "nucleus", "at": "lblNucleus", "color": "#d71921", "label": "Nucleus" }
   - { "kind": "resistor"|"battery", "from": "a", "to": "b", "color": "#2f6bff", "label": "R₁ = 4 Ω" }
   - { "kind": "lens", "at": "O", "w": 42, "h": 260, "concave": false, "color": "#0891b2", "label": "Convex Lens" }
   - { "kind": "ceiling", "at": "pivot", "color": "ink" }
   - { "kind": "label", "at": "p1", "dx": 0, "dy": -26, "color": "ink", "text": "Short label" }
5. COLOUR PALETTE: Use "ink" / "muted" for structure/axes/dashed lines, and crisp accents (#d71921 red, #2f6bff blue, #0891b2 teal, #16a34a green, #f59e0b amber, #7c3aed purple). Every colour highlight MUST appear in "legend" and match the symbols in "steps".
6. SPACING: Spread elements cleanly across the 800×600 canvas (leave ~90–140 units between boxes/nodes and place callouts in left x≈110 and right x≈690 columns) so labels never crowd each other.

Return strictly this JSON schema:
{
  "type": "visual",
  "title": "Concise diagram title e.g. First Law of Thermodynamics or Plant Cell Structure",
  "subject": "Physics",
  "diagram": {
    "width": 800,
    "height": 600,
    "pointList": [
      { "name": "pivot", "x": 400, "y": 80 },
      { "name": "bob", "x": 540, "y": 355 },
      { "name": "eq", "x": 400, "y": 355 }
    ],
    "elements": [
      { "kind": "ceiling", "at": "pivot", "color": "ink" },
      { "kind": "line", "from": "pivot", "to": "eq", "dashed": true, "color": "muted", "layer": "background" },
      { "kind": "line", "from": "pivot", "to": "bob", "color": "ink", "strokeWidth": 4, "label": "L" },
      { "kind": "arc", "center": "pivot", "radius": 82, "from": "eq", "to": "bob", "color": "#f59e0b", "label": "θ" },
      { "kind": "circle", "at": "bob", "r": 30, "color": "#0891b2", "fill": "tint", "label": "m" },
      { "kind": "arrow", "from": "bob", "to": "pivot", "length": 160, "color": "#2f6bff", "label": "T" },
      { "kind": "arrow", "from": "bob", "dx": 0, "dy": 155, "color": "#d71921", "label": "mg" }
    ]
  },
  "legend": [
    { "label": "T (Tension)", "color": "#2f6bff" },
    { "label": "mg (Weight)", "color": "#d71921" }
  ],
  "steps": [
    "Step 1 explanation with LaTeX $...$ matching diagram symbols.",
    "Step 2..."
  ],
  "answer": "Boxed final formula or takeaway (with LaTeX $...$ if applicable)",
  "spoken": "Warm, clear spoken walkthrough of the diagram and final result (no raw LaTeX)."
}`;
}

/**
 * Returns a strict Gemini REST `responseSchema` (OpenAPI 3.0 subset, no empty OBJECTs)
 * so Gemini enforces valid JSON syntax, canonical subject values, and clean fields natively.
 */
export function buildMentorResponseSchema(mentorId = 0) {
  if (mentorId === 5) {
    return {
      type: 'OBJECT',
      properties: {
        type: { type: 'STRING', enum: ['visual', 'redirect'] },
        title: { type: 'STRING' },
        subject: { type: 'STRING', enum: CANONICAL_VISUAL_SUBJECTS },
        diagram: {
          type: 'OBJECT',
          properties: {
            width: { type: 'INTEGER' },
            height: { type: 'INTEGER' },
            pointList: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING' },
                  x: { type: 'NUMBER' },
                  y: { type: 'NUMBER' },
                },
                required: ['name', 'x', 'y'],
              },
            },
            elements: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  kind: {
                    type: 'STRING',
                    enum: [
                      'line',
                      'arrow',
                      'circle',
                      'dot',
                      'ellipse',
                      'rect',
                      'polygon',
                      'diamond',
                      'polyline',
                      'curve',
                      'arc',
                      'callout',
                      'resistor',
                      'battery',
                      'lens',
                      'ceiling',
                      'label',
                    ],
                  },
                  from: { type: 'STRING' },
                  to: { type: 'STRING' },
                  at: { type: 'STRING' },
                  center: { type: 'STRING' },
                  target: { type: 'STRING' },
                  dirFrom: { type: 'STRING' },
                  points: { type: 'ARRAY', items: { type: 'STRING' } },
                  label: { type: 'STRING' },
                  text: { type: 'STRING' },
                  color: { type: 'STRING' },
                  fill: { type: 'STRING' },
                  layer: { type: 'STRING' },
                  strokeWidth: { type: 'NUMBER' },
                  dashed: { type: 'BOOLEAN' },
                  double: { type: 'BOOLEAN' },
                  doubleHeaded: { type: 'BOOLEAN' },
                  concave: { type: 'BOOLEAN' },
                  arrowEnd: { type: 'BOOLEAN' },
                  r: { type: 'NUMBER' },
                  rx: { type: 'NUMBER' },
                  ry: { type: 'NUMBER' },
                  w: { type: 'NUMBER' },
                  h: { type: 'NUMBER' },
                  angle: { type: 'NUMBER' },
                  length: { type: 'NUMBER' },
                  dx: { type: 'NUMBER' },
                  dy: { type: 'NUMBER' },
                  radius: { type: 'NUMBER' },
                  startDeg: { type: 'NUMBER' },
                  endDeg: { type: 'NUMBER' },
                },
                required: ['kind'],
              },
            },
          },
          required: ['width', 'height', 'pointList', 'elements'],
        },
        legend: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              color: { type: 'STRING' },
            },
            required: ['label', 'color'],
          },
        },
        steps: { type: 'ARRAY', items: { type: 'STRING' } },
        answer: { type: 'STRING' },
        spoken: { type: 'STRING' },
        targetMentor: { type: 'INTEGER' },
        message: { type: 'STRING' },
        originalQuestion: { type: 'STRING' },
      },
      required: ['type', 'spoken'],
    };
  }
  return null;
}

/**
 * Fallback wrapper if the model STILL returns plain text after a repair retry,
 * ensuring the UI NEVER renders raw broken JSON or raw HTML.
 */
export function wrapPlainTextAsStructured(rawText, mentorId = 0) {
  const rawStr = String(rawText || '');

  // CRITICAL GUARD: NEVER split raw/truncated JSON line-by-line into Derivation steps!
  if (looksLikeRawJsonText(rawStr)) {
    const salvaged = parseAndRepairJsonObject(rawStr).obj;
    if (mentorId === 5) {
      const salvagedTitle = cleanStr(salvaged?.title, 120) || 'Visual Tutor';
      const salvagedSubject = normalizeVisualSubject(salvaged?.subject);
      const salvagedSteps = Array.isArray(salvaged?.steps)
        ? salvaged.steps
            .map((s) => cleanStr(typeof s === 'string' ? s : s?.text, 700))
            .filter((s) => Boolean(s) && !isRawJsonArtifactLine(s))
            .slice(0, 10)
        : [];
      const salvagedAnswerRaw = cleanStr(salvaged?.answer, 400);
      const salvagedAnswer =
        salvagedAnswerRaw && !isRawJsonArtifactLine(salvagedAnswerRaw) ? salvagedAnswerRaw : '';

      if (salvagedSteps.length > 0 || salvagedAnswer) {
        return {
          type: 'visual',
          title: salvagedTitle,
          ...(salvagedSubject ? { subject: salvagedSubject } : {}),
          diagramFallbackNote:
            'The diagram could not be rendered cleanly. Tap Regenerate diagram to draw a fresh one, or review the explanation below.',
          legend: [],
          steps: salvagedSteps,
          answer: salvagedAnswer || salvagedSteps[salvagedSteps.length - 1] || '',
          spoken: cleanSpokenText(
            salvaged?.spoken || `${salvagedTitle}. ${salvagedSteps[0] || salvagedAnswer}`
          ),
        };
      }

      return {
        type: 'visual',
        title: salvagedTitle,
        ...(salvagedSubject ? { subject: salvagedSubject } : {}),
        diagramFallbackNote:
          'We could not build a clean diagram for this response. Tap Regenerate diagram to try again.',
        formatError: true,
        legend: [],
        steps: [],
        answer: '',
        spoken: 'We could not build a clean diagram for this response. Tap regenerate diagram to try again.',
      };
    }

    return {
      type: 'doubt',
      answer: 'Could not format that response cleanly. Please tap Retry to generate a fresh answer.',
      steps: [],
      spoken: 'Could not format that response cleanly. Please tap retry to generate a fresh answer.',
    };
  }

  const clean = rawStr
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .trim();
  const safeText = clean || 'Could not format that reply cleanly. Please try rephrasing your question.';
  const spoken = cleanSpokenText(safeText);

  if (mentorId === 5) {
    // Split plain-text markdown paragraphs/numbered items cleanly while filtering any JSON artifacts
    const blocks = safeText
      .split(/\n{2,}/)
      .flatMap((block) => {
        const trimmedBlock = block.trim();
        if (!trimmedBlock) return [];
        // If block has multiple numbered lines, split by numbered items
        const lines = trimmedBlock.split(/\n+/);
        if (lines.length > 1 && lines.every((l) => /^\s*(?:\d+[.)]|[-*•])\s+/.test(l))) {
          return lines.map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim());
        }
        return [trimmedBlock.replace(/^\s*\d+[.)]\s+/, '').trim()];
      })
      .filter((line) => Boolean(line) && !isRawJsonArtifactLine(line))
      .slice(0, 10);

    return {
      type: 'visual',
      title: 'Visual Tutor Explanation',
      diagramFallbackNote:
        'The diagram could not be rendered cleanly for this question, so here is the step-by-step explanation instead. Tap Regenerate diagram to try again.',
      legend: [],
      steps: blocks,
      answer: '',
      spoken,
    };
  }
  if (mentorId === 4) {
    return {
      type: 'admission',
      title: 'Admissions Guidance',
      summary: safeText.slice(0, 560),
      steps: ['Check eligibility and current deadlines on the university’s official website.'],
      source: 'Always verify current dates, fees, and closing merits on the official university website.',
      spoken,
    };
  }
  if (mentorId === 3) {
    const parts = safeText
      .split(/\n+/)
      .map((s) => s.trim())
      .filter((s) => Boolean(s) && !isRawJsonArtifactLine(s));
    return {
      type: 'concept',
      topic: 'Concept Overview',
      bigIdea: parts[0] || safeText.slice(0, 280),
      analogy: parts[1] || 'Think of it step by step from the core rule above.',
      points: parts.slice(2, 5).length ? parts.slice(2, 5) : [parts[0] || safeText.slice(0, 240)],
      commonMistake: 'Skipping the core definition before applying formulas.',
      checkQuestion: 'Can you restate the main idea in one sentence?',
      checkAnswer: parts[0] || safeText.slice(0, 240),
      spoken,
    };
  }
  if (mentorId === 2) {
    return {
      type: 'plan',
      title: 'Study Plan',
      question: safeText.slice(0, 320),
      days: [],
      spoken,
    };
  }
  // Default doubt card (Noor & fallback)
  const lines = safeText
    .split(/\n+/)
    .map((l) => l.replace(/^\d+[.)]\s*/, '').trim())
    .filter((l) => Boolean(l) && !isRawJsonArtifactLine(l));
  return {
    type: 'doubt',
    answer: lines[0] || safeText.slice(0, 300),
    steps: lines.slice(1, 6),
    spoken,
  };
}

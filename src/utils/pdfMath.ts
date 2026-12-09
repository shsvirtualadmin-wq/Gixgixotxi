const GREEK_AND_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  sum: '∑',
  prod: '∏',
  int: '∫',
  oint: '∮',
  cdots: '⋯',
  ldots: '…',
  dots: '…',
  times: '×',
  cdot: '·',
  pm: '±',
  mp: '∓',
  leq: '≤',
  geq: '≥',
  le: '≤',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  sim: '∼',
  equiv: '≡',
  propto: '∝',
  infty: '∞',
  div: '÷',
  sin: 'sin', cos: 'cos', tan: 'tan', csc: 'csc', sec: 'sec', cot: 'cot',
  arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
  ln: 'ln', log: 'log', exp: 'exp', lim: 'lim', max: 'max', min: 'min',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  implies: '⇒',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  iff: '⇔',
  Leftrightarrow: '⇔',
  partial: '∂',
  nabla: '∇',
  forall: '∀',
  exists: '∃',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  perp: '⊥',
  parallel: '∥',
  angle: '∠',
  degree: '°',
  circ: '°',
  pmod: 'mod ',
  bmod: 'mod ',
  quad: '  ',
  qquad: '   ',
};

const SUPERSCRIPTS: Record<string, string> = {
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
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  d: 'ᵈ',
  e: 'ᵉ',
  f: 'ᶠ',
  g: 'ᵍ',
  h: 'ʰ',
  i: 'ⁱ',
  j: 'ʲ',
  k: 'ᵏ',
  l: 'ˡ',
  m: 'ᵐ',
  n: 'ⁿ',
  o: 'ᵒ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  t: 'ᵗ',
  u: 'ᵘ',
  v: 'ᵛ',
  w: 'ʷ',
  x: 'ˣ',
  y: 'ʸ',
  z: 'ᶻ',
};

const SUBSCRIPTS: Record<string, string> = {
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

function convertScript(text: string, table: Record<string, string>, fallbackPrefix: string): string {
  const cleaned = text.trim();
  if (!cleaned) return '';
  const chars = [...cleaned];
  if (chars.every((ch) => Boolean(table[ch]))) {
    return chars.map((ch) => table[ch]).join('');
  }
  return `${fallbackPrefix}(${cleaned})`;
}

/** Parse balanced LaTeX groups before flattening them into printable inline math. */
export function latexToReadablePdfMath(rawLatex: string): string {
  const input = String(rawLatex || '')
    .replace(/(?<!\\)\$\$([\s\S]+?)\$\$/g, '$1')
    .replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, '$1');
  let i = 0;
  const grouping = (part: string) =>
    /^[\p{L}\p{N}⁰-⁹₀-₉]+$/u.test(part) ? part : `(${part})`;
  const styles = new Set(['text', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'ce', 'boldsymbol', 'mathbb']);
  const spacers = new Set(['left', 'right', 'bigl', 'bigr', 'Bigl', 'Bigr']);
  const skipSpace = () => { while (/\s/.test(input[i] ?? '')) i++; };

  function atom(depth: number): string {
    if (depth > 64 || i >= input.length) return input[i++] ?? '';
    const char = input[i++];
    if (char === '{') return parse('}', depth + 1);
    if (char === '^' || char === '_') {
      if (!/[\p{L}\p{N}{+\-\\]/u.test(input[i] ?? '')) return char;
      return convertScript(atom(depth + 1), char === '^' ? SUPERSCRIPTS : SUBSCRIPTS, char);
    }
    if (char !== '\\') return char;
    const command = /^[A-Za-z]+/.exec(input.slice(i))?.[0];
    if (!command) {
      const escaped = input[i++] ?? '';
      return /[ ,;:]/.test(escaped) ? ' ' : escaped === '!' || escaped === '(' || escaped === ')' || escaped === '[' || escaped === ']' ? '' : escaped;
    }
    i += command.length;
    if (spacers.has(command)) return '';
    if (command === 'sqrt') {
      skipSpace();
      const degree = input[i] === '[' ? (i++, convertScript(parse(']', depth + 1), SUPERSCRIPTS, '^')) : '';
      skipSpace();
      return `${degree}√(${atom(depth + 1)})`;
    }
    if (['frac', 'dfrac', 'tfrac', 'binom'].includes(command)) {
      skipSpace();
      const n = atom(depth + 1).trim();
      skipSpace();
      const d = atom(depth + 1).trim();
      if (!n || !d) return [command, n, d].filter(Boolean).join(' ');
      return command === 'binom' ? `C(${n}, ${d})` : `${grouping(n)}/${grouping(d)}`;
    }
    if (styles.has(command) || ['overline', 'vec', 'hat'].includes(command)) {
      skipSpace();
      const value = atom(depth + 1);
      return value + (({ overline: '̄', vec: '⃗', hat: '̂' } as Record<string, string>)[command] ?? '');
    }
    // Keep unsupported macros explicit rather than silently mistranscribing them.
    return GREEK_AND_SYMBOLS[command] ?? '\\' + command;
  }

  function parse(until = '', depth = 0): string {
    let out = '';
    while (i < input.length && (!until || input[i] !== until)) out += atom(depth);
    if (until && input[i] === until) i++;
    return out;
  }
  return parse().replace(/\s+/g, ' ').trim();
}

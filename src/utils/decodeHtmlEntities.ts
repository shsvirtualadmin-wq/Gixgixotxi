const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Safely decodes common named and numeric HTML entities to plain text
 * without using DOM innerHTML parsing.
 */
export function decodeHtmlEntities(input: string): string {
  const raw = String(input ?? '');
  if (!raw || !raw.includes('&')) return raw;

  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (match, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        const cp = parseInt(body.slice(2), 16);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
          try {
            return String.fromCodePoint(cp);
          } catch {
            return match;
          }
        }
        return match;
      }

      if (body.startsWith('#')) {
        const cp = parseInt(body.slice(1), 10);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
          try {
            return String.fromCodePoint(cp);
          } catch {
            return match;
          }
        }
        return match;
      }

      return NAMED_HTML_ENTITIES[body.toLowerCase()] ?? match;
    }
  );
}

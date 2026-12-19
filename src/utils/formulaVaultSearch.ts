import type { NormalizedFormulaRecord } from './formulaVaultDisplay';

export type FormulaSearchEntry = {
  record: NormalizedFormulaRecord;
  name: string;
  chapter: string;
  content: string;
};

const searchable = (value: string) => value.normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '')
  .replace(/(?<=\p{L})['’‘](?=\p{L})/gu, '')
  .replace(/[‐‑–—]/g, ' ').replace(/−/g, '-');

export const formulaSearchTokens = (query: string) =>
  searchable(query).trim().split(/\s+/).filter(Boolean);

export function formulaDisplayTitle(
  title: string | null | undefined,
  chapter: string,
  topic: string,
  subtopic: string,
  number: number
) {
  const clean = String(title || '').trim();
  if (clean && !/^(?:formula|equation)\s*(?:#|no\.?\s*)?\d*$/i.test(clean)) return clean;
  const context = [subtopic, topic, chapter].map((text) => text.trim()).find((text) =>
    text && !/^(?:general|formulas?|untitled|chapter(?:\s*\d+)?)$/i.test(text)
  );
  return context ? `${context} · Formula ${number}` : `Formula ${number}`;
}

export function createFormulaSearchIndex(records: readonly NormalizedFormulaRecord[]): FormulaSearchEntry[] {
  return records.map((record) => {
    const name = searchable(record.title);
    const chapter = searchable([record.subject, record.chapter, record.topic, record.subtopic].join(' '));
    return {
      record, name, chapter,
      content: [name, chapter, searchable([record.note, record.plain_text, record.formula_latex, ...record.tags].join(' '))].join(' '),
    };
  });
}

export function matchingFormulas(
  index: readonly FormulaSearchEntry[],
  tokens: readonly string[],
  options: { scope?: ReadonlySet<string>; saved?: ReadonlySet<string> } = {}
): NormalizedFormulaRecord[] {
  return index
    .filter(({ record, content }) =>
      (!options.scope || options.scope.has(record.id)) &&
      (!options.saved || options.saved.has(record.id)) &&
      tokens.every((token) => content.includes(token)))
    .map((entry, order) => ({
      record: entry.record, order,
      rank: tokens.length === 0 ? 0 : tokens.reduce((sum, token) =>
        sum + (entry.name.includes(token) ? 4 : entry.chapter.includes(token) ? 2 : 1), 0),
    }))
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .map(({ record }) => record);
}

export function groupFormulaChapters(records: readonly NormalizedFormulaRecord[]) {
  const groups = new Map<string, { key: string; subject: string; chapter: string; records: NormalizedFormulaRecord[] }>();
  for (const record of records) {
    const { subject, chapter } = record;
    const key = JSON.stringify([record.category_id || subject, record.chapter_id || chapter]);
    const group = groups.get(key);
    if (group) group.records.push(record);
    else groups.set(key, { key, subject, chapter, records: [record] });
  }
  return [...groups.values()];
}

/** Hide repeated imported records without rewriting IDs, formulas, or saved links. */
export function distinctFormulaCards(
  records: readonly NormalizedFormulaRecord[],
  saved: ReadonlySet<string>,
): NormalizedFormulaRecord[] {
  const groups = new Map<string, NormalizedFormulaRecord>();
  for (const row of records) {
    const originalTitle = (row.raw.title ?? '').trim();
    const title = /^(?:formula|equation)\s*(?:#|no\.?\s*)?\d*$/i.test(originalTitle) ? '' : originalTitle;
    const key = JSON.stringify([
      row.category_id || row.subject, row.chapter_id || row.chapter,
      row.topic, row.subtopic, title, row.formula_latex.trim(),
      row.note.trim(), row.plain_text.trim(), [...row.tags].sort(),
    ]);
    const previous = groups.get(key);
    if (!previous || (!saved.has(previous.id) && saved.has(row.id))) groups.set(key, row);
  }
  return [...groups.values()];
}

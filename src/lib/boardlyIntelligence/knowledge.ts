import { selectApprovedKnowledgeEvidence } from './learningKnowledge';

/**
 * Reviewed built-in help from Boardly's own router. No private corpus,
 * personal data, remote requests or changes to model weights.
 * Versions live in Git and can be rolled back with the app.
 */
export const BOARDLY_HELP_VERSION = '2026-12-09.1';
const entries = [
  { keywords: ['practice', 'mcq', 'question', 'bank', 'nust', 'test'], title: 'Practice', path: '/dashboard/practice', note: 'Choose a question bank and practice format from the Practice page. Review results afterward under History.' },
  { keywords: ['history', 'result', 'score', 'attempt', 'progress'], title: 'Test history', path: '/dashboard/history', note: 'Open History to review the attempts recorded for the current account. Do not estimate a personal score without data.' },
  { keywords: ['formulas', 'formula', 'vault', 'bookmark'], title: 'Formula Vault', path: '/dashboard/formulas', note: 'The Formula Vault is the dashboard’s formula library. It has subject browsing and bookmarking when supported by the current account.' },
  { keywords: ['notifications', 'notification', 'inbox', 'announcement'], title: 'Notifications', path: '/dashboard/notifications', note: 'The inbox has search, an unread filter, and a separate area for pinned notices.' },
  { keywords: ['commons', 'notes', 'community', 'crew'], title: 'Commons', path: '/dashboard/commons', note: 'Commons is for browsing community study posts and notes. Boardly permissions still govern any actions.' },
  { keywords: ['pricing', 'plans', 'plan', 'membership', 'billing'], title: 'Plans and billing', path: '/dashboard/plans', note: 'Open Plans and billing to see current offers. Do not quote a cached price or purchase anything.' },
  { keywords: ['streak', 'streaks', 'daily', 'habit'], title: 'Streaks', path: '/dashboard/streaks', note: 'Streaks shows daily consistency. A private assistant cannot read an account’s streak count in this pilot.' },
] as const;

export function searchBoardlyHelp(query: string) {
  const words = new Set(query.normalize('NFKC').toLowerCase().match(/[a-z]+/g) ?? []);
  if (!words.size) return [...entries];
  return entries.map((entry, order) => ({
    entry, order, score: entry.keywords.filter(word => words.has(word)).length,
  })).filter(match => match.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order).map(({ entry }) => entry);
}

export function retrieveBoardlyHelp(query: string): string {
  if (!/[a-z]/i.test(query.normalize('NFKC'))) return '';
  const results = searchBoardlyHelp(query).slice(0, 3);
  if (results.length === 0) return '';
  return `Boardly's reviewed built-in help, version ${BOARDLY_HELP_VERSION} (route guidance only; no account access):\n${results.map(entry => `- ${entry.title} (${entry.path}): ${entry.note}`).join('\n')}`;
}

export type ApprovedReference = { id: string; title: string; text: string; source: string; version: number; state: 'approved' };

export function retrieveApprovedReferences(query: string, references: readonly ApprovedReference[]): string {
  return selectApprovedKnowledgeEvidence(references, query)
    .map(entry => `Approved reference: ${entry.title} (version ${entry.version}; source ${entry.source}): ${entry.text}`)
    .join('\n').slice(0, 1250);
}

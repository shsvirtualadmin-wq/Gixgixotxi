import { buildPaperDraws, nativeMixedPracticeCount, namedPaperFilter, type UniversityPaper, type PaperBankSubject } from '@/constants/universityTracks';
import { requireCompletePractice } from '../utils/practiceSampler';
import { executeCombinedPractice } from '../utils/combinedPractice';
import { fetchMcqs, fetchUniversityTopics } from '@/services/universityMcqService';

export async function drawUniversityPaper(
  universityId: string,
  paper: UniversityPaper | null,
  filters: { subject?: string; topic?: string; cap?: number; includeAnswers?: boolean; allowNativeMixed?: boolean; inventory?: readonly PaperBankSubject[] } = {},
) {
  // The setup already fetched and validated its inventory. Avoid a second
  // round trip when the student taps Start; callers without a setup still
  // fetch a fresh snapshot. Each actual draw checks storage availability.
  const snapshot = filters.inventory ? undefined : await fetchUniversityTopics(universityId);
  if (snapshot?.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
  const inventory = filters.inventory ?? snapshot?.subjects ?? [];
  const mixed = filters.allowNativeMixed && !paper && !namedPaperFilter(filters.subject) && !namedPaperFilter(filters.topic);
  const draws = mixed
    ? [{ bankId: universityId, limit: nativeMixedPracticeCount(inventory, filters.cap) }]
    : buildPaperDraws(paper, inventory, filters).map(d => ({ ...d, bankId: universityId }));
  const rows = await executeCombinedPractice(draws, async ({ subject, topic, limit }) => {
    const result = await fetchMcqs({
      university_id: universityId, subject, topic, limit,
      sampling: 'fresh', include_answers: filters.includeAnswers,
    });
    if (result.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
    return result.mcqs;
  }, true);
  return requireCompletePractice(rows, draws.reduce((n,d)=>n+d.limit,0));
}

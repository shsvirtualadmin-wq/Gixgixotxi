import { buildPaperDraws, nativeMixedPracticeCount, namedPaperFilter, type UniversityPaper } from '@/constants/universityTracks';
import { executeCombinedPractice } from '../utils/combinedPractice';
import { fetchMcqs, fetchUniversityTopics } from '@/services/universityMcqService';

export async function drawUniversityPaper(
  universityId: string,
  paper: UniversityPaper | null,
  filters: { subject?: string; topic?: string; cap?: number; includeAnswers?: boolean; allowNativeMixed?: boolean } = {},
) {
  const snapshot = await fetchUniversityTopics(universityId);
  if (snapshot.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
  const inventory = snapshot.subjects;
  const mixed = filters.allowNativeMixed && !paper && !namedPaperFilter(filters.subject) && !namedPaperFilter(filters.topic);
  const draws = mixed
    ? [{ bankId: universityId, limit: nativeMixedPracticeCount(inventory, filters.cap) }]
    : buildPaperDraws(paper, inventory, filters).map(d => ({ ...d, bankId: universityId }));
  return executeCombinedPractice(draws, async ({ subject, topic, limit }) => {
    const result = await fetchMcqs({
      university_id: universityId, subject, topic, limit,
      sampling: 'fresh', include_answers: filters.includeAnswers,
    });
    if (result.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
    return result.mcqs;
  }, true);
}

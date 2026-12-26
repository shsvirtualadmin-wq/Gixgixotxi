import { buildPaperDraws, executePaperDraws, nativeMixedPracticeCount, executeNativeMixedPractice, namedPaperFilter, type UniversityPaper } from '@/constants/universityTracks';
import { fetchMcqs, fetchUniversityTopics } from '@/services/universityMcqService';

export async function drawUniversityPaper(
  universityId: string,
  paper: UniversityPaper | null,
  filters: { subject?: string; topic?: string; cap?: number; includeAnswers?: boolean; allowNativeMixed?: boolean } = {},
) {
  const snapshot = await fetchUniversityTopics(universityId);
  if (snapshot.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
  const inventory = snapshot.subjects;
  if (filters.allowNativeMixed && !paper && !namedPaperFilter(filters.subject) && !namedPaperFilter(filters.topic)) {
    return executeNativeMixedPractice(universityId, nativeMixedPracticeCount(inventory, filters.cap), async limit => {
      const result = await fetchMcqs({ university_id: universityId, limit, sampling: 'fresh', include_answers: filters.includeAnswers });
      if (result.storageComplete === false) throw new Error('A question store is unavailable. Please try again.');
      return result.mcqs;
    });
  }
  const draws = buildPaperDraws(paper, inventory, filters);
  return executePaperDraws(universityId, draws, async ({ subject, topic, limit }) =>
    (await fetchMcqs({
      university_id: universityId,
      subject,
      topic,
      limit,
      sampling: 'fresh',
      include_answers: filters.includeAnswers,
    })).mcqs
  );
}

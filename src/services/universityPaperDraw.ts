import { buildPaperDraws, executePaperDraws, type UniversityPaper } from '@/constants/universityTracks';
import { fetchMcqs, fetchUniversityTopics } from '@/services/universityMcqService';

export async function drawUniversityPaper(
  universityId: string,
  paper: UniversityPaper | null,
  filters: { subject?: string; topic?: string; cap?: number; includeAnswers?: boolean } = {},
) {
  const inventory = (await fetchUniversityTopics(universityId)).subjects;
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

import {
  universityQuestionForRunner,
  type RunningUniversityQuestion,
} from './universityRunnerResume';

// Keep the questions only. Grading always goes through the normal verification service.
export async function mockBooklet(
  uid: string | undefined,
  bank: string,
  pattern: string,
  slot: string,
  draw: () => Promise<RunningUniversityQuestion[]>,
) {
  if (!slot || !uid) return draw();
  const key = 'mock:v1:' + JSON.stringify([uid, bank, pattern, slot]);
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (
      Array.isArray(cached) &&
      cached.length &&
      cached.every((q) => q?.university_id === bank && q.id && q.question)
    )
      return cached.map(universityQuestionForRunner);
  } catch {
    // Invalid or unavailable session cache: draw a fresh valid booklet.
  }
  const list = (await draw()).map(universityQuestionForRunner);
  if (list.length) {
    try {
      sessionStorage.setItem(key, JSON.stringify(list));
    } catch {
      throw new Error(
        'Booklet storage is full. Select Fresh questions to continue.',
      );
    }
  }
  return list;
}

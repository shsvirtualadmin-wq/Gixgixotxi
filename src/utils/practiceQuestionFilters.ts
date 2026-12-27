export interface PracticeQuestionFilters {
  university?: string|null;
  subject?: string|null;
  chapter?: string|null;
  chapters?: string[];
  difficulty?: string|null;
}
const unrestricted = (value?: string|null) => !value || ['all','all subjects','all topics','any','general','mixed','standard sprint'].includes(value.trim().toLowerCase());

/** Build independent exact-topic queries from the persisted session config. */
export function practiceQuestionQueries(attempt: PracticeQuestionFilters, needed: number, subjectName: (s: string)=>string, chapterName:(s:string)=>string): URLSearchParams[] {
  const qs=new URLSearchParams({sampling:'fresh',limit:String(Math.min(200,Math.max(needed*2,50)))});
  if (attempt.university && !unrestricted(attempt.university)) qs.set('university',attempt.university);
  if (attempt.subject && !unrestricted(attempt.subject)) qs.set('subject',subjectName(attempt.subject));
  if (attempt.difficulty && !unrestricted(attempt.difficulty)) qs.set('difficulty',attempt.difficulty);
  const values=attempt.chapters?.length ? attempt.chapters : (attempt.chapter && attempt.chapter !== 'general' ? [attempt.chapter] : []);
  const chapters=[...new Set(values.filter(v=>typeof v==='string'&&!['','all','all topics','any'].includes(v.trim().toLowerCase())))];
  if (chapters.length>needed) throw new Error('Select fewer chapters or more questions.');
  return (chapters.length?chapters:['']).map(chapter=>{
    const scoped=new URLSearchParams(qs);
    if(chapter)scoped.set('topic',chapterName(chapter));
    return scoped;
  });
}

/** Round-robin the distinct pools rather than taking only the largest chapter. */
export function drawDistinctPools<T extends {id: string}>(pools: ReadonlyArray<ReadonlyArray<T>>, needed:number): T[] {
  const result=new Map<string,T>();
  for(let pos=0;result.size<needed&&pools.some(pool=>pos<pool.length);pos++){
    for(const pool of pools){
      const row=pool[pos];
      if(row?.id&&result.size<needed)result.set(String(row.id),row);
    }
  }
  return [...result.values()];
}

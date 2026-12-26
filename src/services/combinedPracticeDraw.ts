import { executeCombinedPractice, planCombinedPractice, loadPracticePool, type PracticeSource } from '../utils/combinedPractice';
import { fetchMcqs, fetchUniversityTopics } from './universityMcqService';
import type { D1UniversityRow } from '../constants/d1Universities';
import type { PaperBankSubject } from '../constants/universityTracks';

const inventoryCache = new Map<string,{until:number;promise:ReturnType<typeof fetchUniversityTopics>}>();
function cachedInventory(id:string) {
  const cached=inventoryCache.get(id);
  if(cached&&cached.until>Date.now())return cached.promise;
  const promise=fetchUniversityTopics(id).then(result=>{
    if(result.storageComplete===false)throw new Error('Question inventory unavailable.');
    return result;
  });
  inventoryCache.set(id,{until:Date.now()+60_000,promise});
  promise.catch(()=>{if(inventoryCache.get(id)?.promise===promise)inventoryCache.delete(id);});
  return promise;
}
export function fetchCombinedPracticePool(bank:D1UniversityRow,inventory:PaperBankSubject[],banks:readonly D1UniversityRow[]) {
  return loadPracticePool(bank,inventory,banks,cachedInventory);
}
export function drawCombinedPractice(sources:readonly PracticeSource[],filters:{subject?:string;topic?:string;cap?:number;includeAnswers?:boolean}={}) {
  return executeCombinedPractice(planCombinedPractice(sources,filters),async draw=>{
    const result=await fetchMcqs({university_id:draw.bankId,subject:draw.subject,topic:draw.topic,limit:draw.limit,sampling:'fresh',include_answers:filters.includeAnswers,
      exact_chapter:!!draw.subject&&!!draw.topic&&['general','mixed'].includes(draw.topic.toLowerCase())});
    if(result.storageComplete===false)throw new Error('Question store unavailable. Please try again.');
    return result.mcqs;
  });
}

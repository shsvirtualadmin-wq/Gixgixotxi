import { useAuth } from '@/contexts/AuthContext';
import { recordCompletedPracticeForStreak } from '@/services/streakEngine';
import { trackStreakBatch } from '@/services/boardlyStreakService';
import { findUniversityCriteria } from '@/constants/universityCriteria';
import { UET_ECAT_SCORING } from '@/constants/ecatScoring';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, Flag, Lightbulb } from 'lucide-react';
import { MathText } from '@/components/ui/MathText';
import { LineLoader } from '@/components/ui/LineLoader';
import { fetchChapterStudyPage, reportChapterStudyQuestion, startTopicMasteryPractice } from '@/services/universityMcqService';
import { STUDY_PAGE_SIZE, studyAnswerLetter, type ChapterStudyScope, type ChapterStudyPageData } from '@/utils/chapterStudy';
import type { D1McqRow } from '@/constants/d1Universities';
import './chapterStudy.css';
import { TopicMasteryGate } from './TopicMasteryGate';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

function StudyQuestion({ question, number, revealed, toggle }: {
  question: D1McqRow; number: number; revealed: boolean; toggle: () => void;
}) {
  const [report, setReport] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const correct = studyAnswerLetter(question);
  const options = [question.option_a, question.option_b, question.option_c, question.option_d];
  const explanation = typeof question.explanation === 'string' ? question.explanation.trim() : '';
  const handleReport = async () => {
    if (report === 'sending' || report === 'sent') return;
    setReport('sending');
    try { await reportChapterStudyQuestion(question); setReport('sent'); }
    catch { setReport('failed'); }
  };
  return (
    <article className="chapter-study-question" aria-label={`Question ${number}`}>
      <button className="chapter-study-question-title" type="button" onClick={toggle}
        aria-expanded={revealed} aria-controls={`study-answer-${number}`}>
        <span className="chapter-study-number">{number}</span>
        <span className="chapter-study-question-text" dir="ltr"><MathText text={question.question} /></span>
        <ChevronDown size={20} aria-hidden="true" />
      </button>
      <div className="chapter-study-content">
        <div className="chapter-study-options" dir="ltr">
          {options.map((option, index) => (
            <div key={LETTERS[index]} className={`chapter-study-option${revealed && correct === LETTERS[index] ? ' is-correct' : ''}`}>
              <span className="chapter-study-letter">{LETTERS[index]}</span>
              <span className="chapter-study-option-text"><MathText text={option} /></span>
              {revealed && correct === LETTERS[index] && <span className="chapter-study-correct-label">Correct answer</span>}
            </div>
          ))}
        </div>
        <div id={`study-answer-${number}`} hidden={!revealed}>
          {revealed && (
            <div className="chapter-study-working">
              <h3><Lightbulb size={18} aria-hidden="true" /> Working</h3>
              {!correct && <p className="chapter-study-muted">The correct answer has not been set.</p>}
              {explanation ? <div dir="ltr"><MathText text={explanation} block /></div>
                : <p className="chapter-study-muted">A worked explanation has not been added for this question yet.</p>}
            </div>
          )}
        </div>
        <div className="chapter-study-question-footer">
          {!revealed && <button type="button" className="chapter-study-text-action" onClick={toggle}>Show answer</button>}
          <button type="button" disabled={report === 'sending' || report === 'sent'}
            className="chapter-study-text-action chapter-study-report" onClick={handleReport}
            aria-label={`Report a problem with question ${number}`}>
            <Flag size={15} aria-hidden="true" />
            {report === 'sent' ? 'Reported' : report === 'sending' ? 'Sending…' : report === 'failed' ? 'Retry report' : 'Report a problem'}
          </button>
          {report === 'failed' && <span role="status" className="chapter-study-muted">Could not send the report.</span>}
        </div>
      </div>
    </article>
  );
}

function ChapterReader({ scope, name, back }: { scope: ChapterStudyScope; name: string; back: string }) {
  const { universityId, subject, topic, linkedMastery } = scope;
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ChapterStudyPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allAnswers, setAllAnswers] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [knownCount, setKnownCount] = useState<number | null>(null);
  const listTop = useRef<HTMLHeadingElement>(null);
  const countRef = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(null);
    fetchChapterStudyPage({ universityId, subject, topic, linkedMastery }, offset, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const changed = countRef.current !== null && countRef.current !== data.total;
      countRef.current = data.total;
      setKnownCount(data.total);
      // An import/delete may shift the offset while reading. Return to page one
      // rather than silently skipping an updated question.
      if (offset > 0 && (changed || offset >= data.total)) { setOffset(0); return; }
      setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Unable to load this chapter. Please try again.');
    });
    return () => controller.abort();
  }, [universityId, subject, topic, linkedMastery, offset, retry]);

  const goToPage = (next: number) => {
    setResult(null);
    setError(null);
    setOffset(next);
    listTop.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const toggleAll = () => {
    setAllAnswers(value => !value);
    setOverrides({});
  };
  const toggleAnswer = (id: string) =>
    setOverrides(prev => ({ ...prev, [id]: !(prev[id] ?? allAnswers) }));

  const ready = result?.offset === offset && !error;
  const total = result?.total ?? knownCount;
  const page = Math.floor(offset / STUDY_PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil((total ?? 0) / STUDY_PAGE_SIZE));

  return (
    <main className="chapter-study">
      <Link to={back} className="chapter-study-back"><ChevronLeft size={18} aria-hidden="true" /> Back to topics</Link>
      <header className="chapter-study-header">
        <span className="chapter-study-kicker"><BookOpen size={16} aria-hidden="true" /> Study Mode · {name}</span>
        <p className="chapter-study-muted">{scope.subject}</p>
        <h1>{scope.topic}</h1>
        <p className="chapter-study-muted" role="status">
          {total === null ? 'Checking chapter questions…' : `${total.toLocaleString()} questions in this chapter.`}
        </p>
        <p className="chapter-study-muted">Read the MCQs, reveal answers and review the working. No timer or test attempt.</p>
      </header>

      <section className="chapter-study-reader" aria-busy={!ready && !error} aria-label="Chapter question bank">
        <div className="chapter-study-toolbar">
          <h2 ref={listTop} className="chapter-study-list-heading">Question bank</h2>
          <button type="button" className="chapter-study-text-action chapter-study-show-all"
            disabled={!total} onClick={toggleAll}>{allAnswers ? 'Hide all answers' : 'Show all answers'}</button>
        </div>
        {error ? (
          <div className="chapter-study-status" role="alert">
            <p>{error}</p><button className="chapter-study-button" type="button" onClick={() => {setError(null); setRetry(x => x+1);}}>Try again</button>
          </div>
        ) : !ready ? (
          <div className="chapter-study-status"><LineLoader variant="section" context="universities" /><p role="status">Loading questions…</p></div>
        ) : result.total === 0 ? (
          <div className="chapter-study-status"><p>No questions have been added to this chapter yet.</p><Link to={back}>Choose another chapter</Link></div>
        ) : (
          <>
            <div className="chapter-study-range" role="status">
              Questions {offset + 1}–{offset + result.mcqs.length} of {result.total.toLocaleString()}
            </div>
            {result.mcqs.map((question, index) => (
              <StudyQuestion key={question.id} question={question} number={offset + index + 1}
                revealed={overrides[question.id] ?? allAnswers} toggle={() => toggleAnswer(question.id)} />
            ))}
            {pages > 1 && (
              <nav className="chapter-study-pagination" aria-label="Chapter pages">
                <button className="chapter-study-button" type="button" disabled={offset === 0} onClick={() => goToPage(offset-STUDY_PAGE_SIZE)}><ChevronLeft size={16} aria-hidden="true" /> Previous</button>
                <label className="chapter-study-page-select">
                  <span className="sr-only">Go to page</span>
                  <select aria-label="Go to page" value={page} onChange={e => goToPage((Number(e.target.value)-1)*STUDY_PAGE_SIZE)}>
                    {Array.from({length: pages}, (_, i) => <option key={i+1} value={i+1}>{i+1} of {pages}</option>)}
                  </select>
                </label>
                <button className="chapter-study-button" type="button" disabled={offset + STUDY_PAGE_SIZE >= result.total} onClick={() => goToPage(offset+STUDY_PAGE_SIZE)}>Next <ChevronRight size={16} aria-hidden="true" /></button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}

function ChapterStudyContent() {
  const [params] = useSearchParams();
  const scope = { universityId: params.get('bank')?.trim() || '', subject: params.get('subject')?.trim() || '', topic: params.get('topic')?.trim() || '', linkedMastery: params.get('from') === 'mastery' || params.get('linkedMastery') === '1' };
  const name = params.get('name')?.trim() || 'University bank';
  const linkedFrom = params.get('linkedFrom')?.trim();
  const backParams = new URLSearchParams({ university: linkedFrom || scope.universityId, practiceMode: 'quick', browse: '1', studySubject: scope.subject });
  for (const key of ['paper', 'topicScope']) {
    const value = params.get(key);
    if (value) backParams.set(key, value);
  }
  const back = params.get('from') === 'mastery'
    ? '/dashboard/topic-mastery?' + new URLSearchParams({ bank: scope.universityId, subject: scope.subject }).toString()
    : '/dashboard/practice?' + backParams.toString();
  if (!scope.universityId || !scope.subject || !scope.topic) {
    return <main className="chapter-study"><h1>Study Mode</h1><p>Select a university and chapter first.</p><Link className="chapter-study-back" to="/dashboard/practice?practiceMode=quick&browse=1">Browse topics</Link></main>;
  }
  return params.get('from') === 'mastery' && params.get('mode') === 'practice'
    ? <ChapterPractice key={JSON.stringify(scope)} scope={scope} name={name} back={back}/>
    : <ChapterReader key={JSON.stringify(scope)} scope={scope} name={name} back={back} />;
}

function ChapterPractice({scope,name,back}:{scope:ChapterStudyScope;name:string;back:string}){
  const [result,setResult]=useState<ChapterStudyPageData|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [index,setIndex]=useState(0);
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [finished,setFinished]=useState(false);
  const inFlight=useRef(false);
  const launchId=useRef('');
  const completed=useRef(false);
  const pendingLaunch=useRef('');
  const {user}=useAuth();
  const start=async()=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');
    try{
      if (!pendingLaunch.current) pendingLaunch.current=crypto.randomUUID();
      const page=await startTopicMasteryPractice({...scope, attemptId:pendingLaunch.current});
      if(!page.mcqs.length){setError('No questions are available for this chapter.');return;}
      launchId.current=pendingLaunch.current;pendingLaunch.current='';completed.current=false;setResult(page);setAnswers({});setIndex(0);setFinished(false);
    }catch(err){
      // A changed-set conflict cannot replay the exact original result. The
      // explicit next click can start a fresh test; timeouts retain the same ID.
      if (err instanceof Error && 'status' in err && err.status===409) pendingLaunch.current='';
      setError(err instanceof Error?err.message:'Could not start practice.');
    }
    finally{inFlight.current=false;setBusy(false);}
  };
  const q=result?.mcqs[index];
  const correct=q?studyAnswerLetter(q):null;
  const isEcat = findUniversityCriteria(scope.universityId)?.id === 'ECAT';
  const marksPerCorrect = isEcat ? UET_ECAT_SCORING.correctMarks : 1;
  const score=result?.mcqs.reduce((n,row)=>n+(answers[row.id]===studyAnswerLetter(row)?1:0),0)||0;
  return <main className="chapter-study mastery-page">
    <Link to={back} className="chapter-study-back">Back to Topic Mastery</Link>
    <header className="chapter-study-header">
      <span className="mastery-badge">CHAPTER PRACTICE</span><p className="chapter-study-muted">{name} · {scope.subject}</p>
      <h1>{scope.topic}</h1><p className="chapter-study-muted">Up to 24 questions. A practice set uses one of your daily tests (Pro: 60/day, Max: 120/day).</p>
    </header>
    {error&&<p role="alert" className="chapter-study-working">{error}</p>}
    {!result?<section className="mastery-card">
      <h2>Ready to practise?</h2><p>Choose the best answer. See the correct answer and working immediately after each selection.</p>
      <button className="mastery-primary" disabled={busy} onClick={()=>void start()}>{busy?'Preparing…':'Start practice'}</button>
    </section>:finished?<section className="mastery-card">
      <h2>Practice complete</h2><p>{score} of {result.mcqs.length} correct{isEcat ? ` · ${score * marksPerCorrect}/${result.mcqs.length * marksPerCorrect} marks` : ''}</p>
      <div className="mastery-actions"><Link className="mastery-secondary" to={back}>Choose another chapter</Link><button className="mastery-primary" disabled={busy} onClick={()=>void start()}>{busy?'Preparing…':'New practice set'}</button></div>
    </section>:q&&<section className="chapter-study-reader">
      <div className="chapter-study-toolbar"><strong>Question {index+1} of {result.mcqs.length}</strong><span role="status">{score} correct</span></div>
      <article className="chapter-study-question">
        <div className="chapter-study-question-title"><MathText text={q.question}/></div>
        <div className="chapter-study-options">
          {[q.option_a,q.option_b,q.option_c,q.option_d].map((option,i)=><button key={LETTERS[i]} type="button"
            className={'chapter-study-option mastery-answer'+(answers[q.id]&&correct===LETTERS[i]?' is-correct':'')}
            disabled={Boolean(answers[q.id])} onClick={()=>{if (correct && q.id) void trackStreakBatch('mcq',[q.id]).catch(()=>{});setAnswers(prev=>({...prev,[q.id]:LETTERS[i]}));}}>
            <span className="chapter-study-letter">{LETTERS[i]}</span><MathText text={option}/>
            {answers[q.id]&&correct===LETTERS[i]&&<span className="chapter-study-correct-label">Correct answer</span>}
          </button>)}
        </div>
        {answers[q.id]&&<div className="chapter-study-working" role="status"><h3><Lightbulb size={18}/>{!correct?'Answer not set':answers[q.id]===correct?'Correct':'Not quite'}</h3>
          {q.explanation?<MathText text={q.explanation} block/>:<p>No worked explanation has been added yet.</p>}</div>}
      </article>
      <div className="chapter-study-pagination"><button className="mastery-primary" disabled={!answers[q.id]} onClick={()=>{if (index+1!==result.mcqs.length) {setIndex(i=>i+1);return;} if (!completed.current) {completed.current=true;recordCompletedPracticeForStreak(user?.uid,{attemptId:launchId.current,mcqsSolved:result.mcqs.filter(row=>Boolean(answers[row.id])).length});}setFinished(true);}}>{index+1===result.mcqs.length?'Finish':'Next question'}</button></div>
    </section>}
  </main>;
}

export function ChapterStudyPage(){return <TopicMasteryGate><ChapterStudyContent/></TopicMasteryGate>;}

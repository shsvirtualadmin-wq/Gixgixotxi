import { memo } from 'react';
import { ArrowRight, BookOpenCheck } from 'lucide-react';
import type { D1WeakChapterItem } from '@/services/universityMcqService';
import { getNextStudyAction } from './nextStudyAction';
import './dashboardNextPractice.css';

interface DashboardCoPilotProps {
  weakChapters: readonly D1WeakChapterItem[];
  questionsSolved: number;
  onPractice: () => void;
  onPracticeTopic: (topic: D1WeakChapterItem) => void;
}

export const DashboardCoPilot = memo(function DashboardCoPilot({
  weakChapters,
  questionsSolved,
  onPractice,
  onPracticeTopic,
}: DashboardCoPilotProps) {
  const action = getNextStudyAction(weakChapters, questionsSolved);
  const target = action.kind === 'topic' ? action.topic : null;
  const title = target?.topic || 'Continue practice';
  const summary = target
    ? `${target.subject} · ${target.accuracy}% across ${target.answered} answers`
    : action.kind === 'practice' && action.first
      ? 'Pick an exam or topic for your first practice set.'
      : 'Choose a focused set or a full university mock.';
  return (
    <section className="db-c db-next-practice" aria-labelledby="db-next-practice-title">
      <div className="db-next-practice-marker" aria-hidden="true"><BookOpenCheck size={21} /></div>
      <div className="db-next-practice-copy">
        <span>{target ? 'Recommended next' : 'Up next'}</span>
        <h2 id="db-next-practice-title">{title}</h2>
        <p>{summary}</p>
      </div>
      <button type="button" className="db-next-practice-button"
        onClick={() => target ? onPracticeTopic(target) : onPractice()}>
        {target ? 'Practice this topic' : 'Open practice'} <ArrowRight aria-hidden="true" size={17} />
      </button>
    </section>
  );
});

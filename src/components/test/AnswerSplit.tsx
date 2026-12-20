interface AnswerSplitProps {
  correct: number;
  wrong: number;
  correctLabel: string;
  wrongLabel: string;
  format: (value: number) => string;
}

// Score may include penalties. Compare graded answers only.
export function AnswerSplit({ correct, wrong, correctLabel, wrongLabel, format }: AnswerSplitProps) {
  if (correct + wrong <= 0) return null;
  return (
    <div className="answer-split">
      <div className="answer-split-track" aria-hidden="true">
        {correct > 0 && <i style={{ flex: correct, background: 'var(--success)' }} />}
        {wrong > 0 && <i style={{ flex: wrong, background: 'var(--danger)' }} />}
      </div>
      <div className="answer-split-labels">
        <span>{correctLabel} <b>{format(correct)}</b></span>
        <span>{wrongLabel} <b>{format(wrong)}</b></span>
      </div>
    </div>
  );
}

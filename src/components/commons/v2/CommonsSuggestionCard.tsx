import React from 'react';
import { AI_MENTOR_IDEAS, type MentorSuggestionIdea } from './commonsTheme';

interface CommonsSuggestionCardProps {
  variantIndex: 0 | 1;
  onTryIdea: (idea: MentorSuggestionIdea) => void;
}

export const CommonsSuggestionCard: React.FC<CommonsSuggestionCardProps> = ({
  variantIndex,
  onTryIdea,
}) => {
  const ideas =
    variantIndex === 0
      ? AI_MENTOR_IDEAS.slice(0, 3)
      : AI_MENTOR_IDEAS.slice(3, 6);

  return (
    <section className="cm-c cm-sug" aria-label="AI Mentor post ideas">
      <div className="cm-sgh">
        <b>✨ AI Mentor ideas</b>
        <small>Only you can see this unless you share it</small>
      </div>
      <div className="cm-sgr">
        {ideas.map((idea) => (
          <div key={idea.title} className="cm-sgc">
            <span className="cm-e" aria-hidden="true">
              {idea.emoji}
            </span>
            <b>{idea.title}</b>
            <small>{idea.subtitle}</small>
            <button type="button" onClick={() => onTryIdea(idea)}>
              Try it
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};

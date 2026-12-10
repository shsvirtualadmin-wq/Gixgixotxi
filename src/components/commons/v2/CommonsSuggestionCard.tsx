import React from 'react';
import type { MentorSuggestionIdea } from './commonsDailyMentorIdeas';

interface CommonsSuggestionCardProps {
  ideas: readonly MentorSuggestionIdea[];
  onTryIdea: (idea: MentorSuggestionIdea) => void;
}

export const CommonsSuggestionCard: React.FC<CommonsSuggestionCardProps> = ({
  ideas,
  onTryIdea,
}) => {
  return (
    <section className="cm-c cm-sug" aria-label="AI Mentor post ideas">
      <div className="cm-sgh">
        <b>✨ AI Mentor ideas</b>
        <small>Fresh daily · Only you can see this unless you share it</small>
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

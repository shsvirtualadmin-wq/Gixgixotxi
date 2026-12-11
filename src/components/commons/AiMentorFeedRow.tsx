import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, EyeOff, X } from 'lucide-react';
import { AI_MENTORS } from '@/utils/aiMentorsLogic';
import { MentorAvatar } from '@/components/ai/MentorAvatar';
import { getMentorSamplePrompt, type PostSubjectTheme } from '@/utils/subjectDetector';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';

export const AI_MENTOR_ROW_DISMISSED_KEY = 'boardly:commons:ai_mentor_row_dismissed';

export function isAiMentorRowDismissedForSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(AI_MENTOR_ROW_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissAiMentorRowForSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(AI_MENTOR_ROW_DISMISSED_KEY, '1');
  } catch {
    // ignore storage restrictions
  }
}

interface AiMentorFeedRowProps {
  /** 0-based insertion index in the feed (rotates which mentors lead on each insertion) */
  insertionIndex: number;
  /** Dominant subject detected from the active filter or surrounding feed posts */
  feedSubject: PostSubjectTheme;
  onDismiss: () => void;
}

export const AiMentorFeedRow: React.FC<AiMentorFeedRowProps> = React.memo(
  ({ insertionIndex, feedSubject, onDismiss }) => {
    const navigate = useNavigate();
    const { user, isGuest } = useAuth();
    const { requireAuth } = useAuthGate();

    // Rotate which mentors appear first on each insertion (2-step stride across the 6 mentors)
    const rotatedMentors = useMemo(() => {
      const total = AI_MENTORS.length;
      if (total === 0) return [];
      const offset = (insertionIndex * 2) % total;
      return [...AI_MENTORS.slice(offset), ...AI_MENTORS.slice(0, offset)];
    }, [insertionIndex]);

    const handleTryMentor = (mentorSlug: string, samplePrompt: string) => {
      const targetUrl = `/dashboard/ai?mentor=${encodeURIComponent(
        mentorSlug
      )}&prompt=${encodeURIComponent(samplePrompt)}`;
      if (!user || isGuest || user.uid.startsWith('guest_')) {
        requireAuth('chat with Boardly AI Mentors', () => {
          navigate(targetUrl);
        }, targetUrl);
        return;
      }
      navigate(targetUrl);
    };

    return (
      <section
        aria-label="Ask our AI Mentors"
        className="glass-card rounded-[28px] p-4 sm:p-5 w-full max-w-full min-w-0 box-border overflow-hidden border border-[var(--border)]"
      >
        {/* Header row: title + "Only you can see this" + dismiss X */}
        <div className="flex items-start justify-between gap-3 mb-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#D71921]/15 border border-[#D71921]/35 text-[#D71921] shrink-0">
                <AiMentorIcon size={16} monochrome />
              </span>
              <h3
                className="text-[15px] sm:text-base font-bold text-primary tracking-tight truncate"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                Ask our AI Mentors
              </h3>
            </div>
            <p className="inline-flex items-center gap-1.5 text-[11px] text-muted mt-1">
              <EyeOff size={11} className="shrink-0 opacity-80" />
              <span>Only you can see this · Tap any mentor to start with a ready prompt</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide AI Mentors suggestions for this session"
            title="Hide for this session"
            className="w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-primary hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Horizontally scrollable row of all 6 real Boardly AI Mentors */}
        <div
          data-ignore-chrome-scroll="true"
          className="flex gap-3 overflow-x-auto pb-1.5 -mx-1 px-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {rotatedMentors.map((mentor) => {
            const samplePrompt = getMentorSamplePrompt(mentor.slug, feedSubject);
            return (
              <div
                key={mentor.id}
                className="snap-start shrink-0 w-[238px] sm:w-[258px] rounded-[22px] border border-[var(--border)] bg-[var(--surface-muted)]/60 dark:bg-white/[0.035] p-3.5 flex flex-col justify-between gap-3 transition-colors hover:border-[#D71921]/45"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MentorAvatar mentorId={mentor.id} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[14px] font-bold text-primary truncate">
                          {mentor.name}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#D71921]/12 text-[#D71921] border border-[#D71921]/25 shrink-0 truncate max-w-[105px]">
                          {mentor.role}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted line-clamp-2 mt-0.5 leading-snug">
                        {mentor.description}
                      </p>
                    </div>
                  </div>

                  {/* Contextual sample prompt preview */}
                  <div className="rounded-2xl bg-[var(--bg)]/70 dark:bg-black/25 border border-[var(--border)] px-3 py-2 text-[11.5px] leading-snug text-secondary line-clamp-2">
                    “{samplePrompt}”
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleTryMentor(mentor.slug, samplePrompt)}
                  className="w-full h-9 px-3 rounded-full bg-[#D71921] hover:bg-[#b9151c] active:scale-[0.98] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
                >
                  <span>Try it</span>
                  <ArrowUpRight size={14} strokeWidth={2.4} />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  }
);

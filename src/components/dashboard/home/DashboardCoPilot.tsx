import { memo, useEffect, useMemo, useState } from 'react';
import { prefersReducedMotion } from './DashboardIcons';
import type { D1WeakChapterItem } from '@/services/universityMcqService';

interface DashboardCoPilotProps {
  displayName: string;
  streak: number;
  didStudyToday: boolean;
  weakChapters: D1WeakChapterItem[];
  liveBanksCount: number;
  questionsSolved: number;
}

const BOT_CELLS = Array.from({ length: 12 }, (_, idx) => {
  const row = Math.floor(idx / 4);
  const col = idx % 4;
  const isEye = row === 0 && (col === 0 || col === 3);
  const isMouth = row === 2 && col > 0 && col < 3;
  return {
    key: `${row}-${col}`,
    cls: isEye ? 'db-e' : isMouth ? 'db-m' : 'db-o',
    delay: `${col * 0.15}s`,
  };
});

export const DashboardCoPilot = memo(function DashboardCoPilot({
  displayName,
  streak,
  didStudyToday,
  weakChapters,
  liveBanksCount,
  questionsSolved,
}: DashboardCoPilotProps) {
  const messages = useMemo(() => {
    const hour = new Date().getHours();
    const greeting =
      hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const namePart = displayName ? `, ${displayName}` : '';

    const list: string[] = [
      `${greeting}${namePart}! Ready to practice today?`,
    ];

    if (!didStudyToday) {
      list.push(
        questionsSolved > 0
          ? 'I missed you today. Shall we do 10 MCQs?'
          : 'Start your first practice set. Shall we do 10 MCQs?'
      );
    } else {
      list.push('Strong momentum today. Ready for 10 more MCQs?');
    }

    if (streak <= 0) {
      list.push('Your streak is at 0 days. Start one today.');
    } else {
      list.push(
        `Your streak is at ${streak} ${streak === 1 ? 'day' : 'days'}. Keep it going!`
      );
    }

    if (weakChapters.length > 0 && weakChapters[0]?.topic) {
      list.push(`Weak chapter waiting: ${weakChapters[0].topic}.`);
    } else if (liveBanksCount > 0) {
      list.push(
        `${liveBanksCount} live university ${liveBanksCount === 1 ? 'bank' : 'banks'} ready to practice.`
      );
    }

    return list;
  }, [displayName, streak, didStudyToday, weakChapters, liveBanksCount, questionsSolved]);

  const [msgIndex, setMsgIndex] = useState(0);
  const [typedText, setTypedText] = useState(() => messages[0] || '');

  // Keep msgIndex in bounds if message list length changes
  const activeMessage = messages[msgIndex % messages.length] || messages[0] || '';

  // Cycle messages every 6.5s
  useEffect(() => {
    if (messages.length <= 1) return;
    const cycleTimer = window.setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % messages.length);
    }, 6500);
    return () => window.clearInterval(cycleTimer);
  }, [messages.length]);

  // Typewriter effect at 28ms per character (instant on prefers-reduced-motion)
  useEffect(() => {
    if (prefersReducedMotion()) {
      setTypedText(activeMessage);
      return;
    }

    let charIdx = 0;
    setTypedText('');
    const typer = window.setInterval(() => {
      charIdx += 1;
      setTypedText(activeMessage.slice(0, charIdx));
      if (charIdx >= activeMessage.length) {
        window.clearInterval(typer);
      }
    }, 28);

    return () => window.clearInterval(typer);
  }, [activeMessage]);

  return (
    <section
      className="db-c db-cp db-in"
      style={{ '--db-i': 0 } as React.CSSProperties}
      aria-label="Boardly Co-Pilot"
    >
      <div className="db-bot" aria-hidden="true">
        {BOT_CELLS.map((cell) => (
          <i
            key={cell.key}
            className={cell.cls}
            style={{ animationDelay: cell.delay }}
          />
        ))}
      </div>
      <div className="db-t">
        <div className="db-eb">
          <span className="db-dt" aria-hidden="true" />
          BOARDLY CO-PILOT · LIVE
        </div>
        <p aria-live="polite">{typedText}</p>
      </div>
    </section>
  );
});

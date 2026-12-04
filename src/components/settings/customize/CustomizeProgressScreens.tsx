import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Copy,
  Flame,
  Gift,
  Plus,
  Share2,
  Trash2,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { SettingsPage } from '../SettingsPage';
import { SettingsGroup } from '../SettingsGroup';
import { SettingsRow } from '../SettingsRow';
import { SettingsToggleRow } from '../SettingsToggleRow';
import { SettingsSheet } from '../SettingsSheet';
import { STREAK_MILESTONES, type StreakStateDoc } from '@/services/boardlyStreakService';
import type { D1WeakChapterItem } from '@/services/universityMcqService';
import type {
  CustomWeakTopicItem,
  SavedMcqItem,
  StudentCustomizePrefs,
} from '@/services/customizePreferencesService';

// ─────────────────────────────────────────────────────────────────────────────
// WEAK TOPICS SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface WeakTopicsScreenProps {
  prefs: StudentCustomizePrefs;
  autoWeakTopics: D1WeakChapterItem[];
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  scrollContainer: 'window' | 'self';
}

export const WeakTopicsScreen: React.FC<WeakTopicsScreenProps> = ({
  prefs,
  autoWeakTopics,
  onUpdate,
  onBack,
  onNavigate,
  scrollContainer,
}) => {
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState('Physics');
  const [topicDraft, setTopicDraft] = useState('');

  const handleAddCustomWeak = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = topicDraft.trim();
    if (!cleaned) return;
    const item: CustomWeakTopicItem = {
      id: `wt-${Date.now()}`,
      subject: subjectDraft.trim() || 'General',
      topic: cleaned,
      accuracy: 45,
    };
    onUpdate((prev) => ({
      ...prev,
      customWeakTopics: [item, ...prev.customWeakTopics],
    }));
    setTopicDraft('');
    setAddSheetOpen(false);
  };

  const removeCustomWeak = (id: string) => {
    onUpdate((prev) => ({
      ...prev,
      customWeakTopics: prev.customWeakTopics.filter((item) => item.id !== id),
    }));
  };

  const launchPractice = (subject: string, topic: string) => {
    const qs = new URLSearchParams({
      subject,
      topic,
    }).toString();
    onNavigate(`/dashboard/practice?${qs}`);
  };

  const combinedCount = autoWeakTopics.length + prefs.customWeakTopics.length;

  return (
    <SettingsPage
      title="Weak Topics"
      onBack={onBack}
      scrollContainer={scrollContainer}
      rightAction={{
        icon: <Plus className="h-5 w-5" strokeWidth={2} />,
        label: 'Pin weak topic',
        onClick: () => setAddSheetOpen(true),
      }}
    >
      <div className="mb-5 px-1">
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Chapters with low accuracy from your MCQ drills appear here automatically so you can fix them fast.
        </p>
      </div>

      {combinedCount === 0 ? (
        <div
          className="mb-6 rounded-[28px] px-5 py-8 text-center"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          <AlertTriangle className="mx-auto h-6 w-6" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-2.5 text-[15px] font-medium" style={{ color: 'var(--text)' }}>
            No weak topics detected yet
          </p>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Complete a quick practice test or pin a chapter you want to improve.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard/practice')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[14px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Practice now
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAddSheetOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[14px] font-medium cursor-pointer"
              style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
            >
              Pin a topic
            </button>
          </div>
        </div>
      ) : (
        <div className="mb-6 space-y-3">
          {autoWeakTopics.map((item) => {
            const pct = Math.max(0, Math.min(100, Math.round(item.accuracy)));
            return (
              <div
                key={item.id}
                className="rounded-[24px] p-4"
                style={{
                  backgroundColor: 'var(--card)',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--settings-card-shadow)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-start">
                    <p className="text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                      {item.topic}
                    </p>
                    <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {item.subject} · {item.universityName} · {item.answered} answered
                    </p>
                  </div>
                  <span
                    className="shrink-0 text-[15px] font-bold tabular-nums"
                    style={{ color: 'var(--accent)' }}
                  >
                    {pct}%
                  </span>
                </div>

                <div
                  className="mt-3 h-1.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--border)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
                  />
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => launchPractice(item.subject, item.topic)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white transition-opacity active:opacity-80 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Practice now
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {prefs.customWeakTopics.map((item) => (
            <div
              key={item.id}
              className="rounded-[24px] p-4"
              style={{
                backgroundColor: 'var(--card)',
                border: '1px solid var(--border)',
                boxShadow: 'var(--settings-card-shadow)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 text-start">
                  <p className="text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                    {item.topic}
                  </p>
                  <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {item.subject} · Pinned by you
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeCustomWeak(item.id)}
                  aria-label={`Remove ${item.topic}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--settings-row-hover)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => launchPractice(item.subject, item.topic)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white transition-opacity active:opacity-80 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Practice now
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <SettingsSheet
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Pin a weak topic"
        showCloseButton
      >
        <form onSubmit={handleAddCustomWeak} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Subject
            </label>
            <input
              type="text"
              value={subjectDraft}
              onChange={(e) => setSubjectDraft(e.target.value)}
              placeholder="e.g. Chemistry"
              className="h-[48px] w-full rounded-2xl px-4 text-[15px] outline-none"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Chapter or topic
            </label>
            <input
              type="text"
              value={topicDraft}
              onChange={(e) => setTopicDraft(e.target.value)}
              placeholder="e.g. Organic Reaction Mechanisms"
              maxLength={80}
              className="h-[48px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <button
            type="submit"
            disabled={!topicDraft.trim()}
            className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Pin weak topic
          </button>
        </form>
      </SettingsSheet>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SAVED QUESTIONS & MISTAKES NOTEBOOK SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface SavedQuestionsScreenProps {
  prefs: StudentCustomizePrefs;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  scrollContainer: 'window' | 'self';
}

export const SavedQuestionsScreen: React.FC<SavedQuestionsScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  onNavigate,
  scrollContainer,
}) => {
  const [tab, setTab] = useState<'bookmark' | 'mistake'>('bookmark');
  const [addOpen, setAddOpen] = useState(false);
  const [questionDraft, setQuestionDraft] = useState('');
  const [subjectDraft, setSubjectDraft] = useState('Physics');
  const [answerDraft, setAnswerDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');

  const bookmarks = useMemo(
    () => prefs.savedQuestions.filter((q) => q.kind === 'bookmark'),
    [prefs.savedQuestions]
  );
  const mistakes = useMemo(
    () => prefs.savedQuestions.filter((q) => q.kind === 'mistake'),
    [prefs.savedQuestions]
  );
  const activeList = tab === 'bookmark' ? bookmarks : mistakes;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const q = questionDraft.trim();
    if (!q) return;
    const item: SavedMcqItem = {
      id: `sq-${Date.now()}`,
      question: q,
      subject: subjectDraft.trim() || 'General',
      topic: tab === 'mistake' ? 'Mistake review' : 'Saved MCQ',
      correctOption: answerDraft.trim() || 'Review solution',
      note: noteDraft.trim() || undefined,
      kind: tab,
      mastered: false,
      savedAt: new Date().toISOString(),
    };
    onUpdate((prev) => ({
      ...prev,
      savedQuestions: [item, ...prev.savedQuestions],
    }));
    setQuestionDraft('');
    setAnswerDraft('');
    setNoteDraft('');
    setAddOpen(false);
  };

  const toggleMastered = (id: string) => {
    onUpdate((prev) => ({
      ...prev,
      savedQuestions: prev.savedQuestions.map((item) =>
        item.id === id ? { ...item, mastered: !item.mastered } : item
      ),
    }));
  };

  const deleteSaved = (id: string) => {
    onUpdate((prev) => ({
      ...prev,
      savedQuestions: prev.savedQuestions.filter((item) => item.id !== id),
    }));
  };

  return (
    <SettingsPage
      title="Saved Questions"
      onBack={onBack}
      scrollContainer={scrollContainer}
      rightAction={{
        icon: <Plus className="h-5 w-5" strokeWidth={2} />,
        label: 'Add question or mistake',
        onClick: () => setAddOpen(true),
      }}
    >
      {/* Segmented switcher */}
      <div
        className="mb-5 grid grid-cols-2 gap-1.5 rounded-[24px] p-1.5"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setTab('bookmark')}
          className="min-h-[44px] rounded-[18px] text-[14px] font-semibold transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'bookmark' ? 'var(--accent)' : 'transparent',
            color: tab === 'bookmark' ? '#ffffff' : 'var(--text-muted)',
          }}
        >
          Bookmarked ({bookmarks.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('mistake')}
          className="min-h-[44px] rounded-[18px] text-[14px] font-semibold transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'mistake' ? 'var(--accent)' : 'transparent',
            color: tab === 'mistake' ? '#ffffff' : 'var(--text-muted)',
          }}
        >
          Mistakes ({mistakes.length})
        </button>
      </div>

      {activeList.length === 0 ? (
        <div
          className="mb-6 rounded-[28px] px-5 py-8 text-center"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <Bookmark className="mx-auto h-6 w-6" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-2.5 text-[15px] font-medium" style={{ color: 'var(--text)' }}>
            {tab === 'bookmark' ? 'No bookmarked MCQs yet' : 'Your mistakes notebook is clean'}
          </p>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {tab === 'bookmark'
              ? 'Save tricky MCQs here for rapid revision before exam day.'
              : 'Log wrong MCQs and why they tripped you up so you never miss them twice.'}
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[14px] font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="h-4 w-4" />
            {tab === 'bookmark' ? 'Add bookmarked MCQ' : 'Log a mistake'}
          </button>
        </div>
      ) : (
        <div className="mb-6 space-y-3">
          {activeList.map((item) => (
            <div
              key={item.id}
              className="rounded-[24px] p-4"
              style={{
                backgroundColor: 'var(--card)',
                border: '1px solid var(--border)',
                boxShadow: 'var(--settings-card-shadow)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`text-[15px] font-medium leading-snug ${item.mastered ? 'line-through opacity-60' : ''}`}
                  style={{ color: 'var(--text)' }}
                >
                  {item.question}
                </p>
                <button
                  type="button"
                  onClick={() => deleteSaved(item.id)}
                  aria-label="Delete item"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--settings-row-hover)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-1.5 text-[13px]" style={{ color: 'var(--accent)' }}>
                Answer: {item.correctOption}
              </p>

              {item.note && (
                <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Note: {item.note}
                </p>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 pt-2.5" style={{ borderTop: '1px solid var(--border)' }}>
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {item.subject}
                </span>
                {item.kind === 'mistake' && (
                  <button
                    type="button"
                    onClick={() => toggleMastered(item.id)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: item.mastered ? 'var(--accent-soft)' : 'var(--bg)',
                      border: `1px solid ${item.mastered ? 'var(--accent)' : 'var(--border)'}`,
                      color: item.mastered ? 'var(--accent)' : 'var(--text)',
                    }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {item.mastered ? 'Mastered' : 'Mark mastered'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <SettingsGroup label="All saved items">
        <SettingsRow
          icon={<BookOpen />}
          label="Open Saved Formulas & Posts"
          subtitle="View your full Boardly Bookmarks library"
          onClick={() => onNavigate('/bookmarks')}
        />
      </SettingsGroup>

      <SettingsSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={tab === 'bookmark' ? 'Save an MCQ' : 'Add to Mistakes Notebook'}
        showCloseButton
      >
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Subject
            </label>
            <input
              type="text"
              value={subjectDraft}
              onChange={(e) => setSubjectDraft(e.target.value)}
              className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Question
            </label>
            <textarea
              rows={3}
              value={questionDraft}
              onChange={(e) => setQuestionDraft(e.target.value)}
              placeholder="Paste or type the MCQ stem..."
              maxLength={320}
              className="w-full rounded-2xl px-4 py-3 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Correct answer
            </label>
            <input
              type="text"
              value={answerDraft}
              onChange={(e) => setAnswerDraft(e.target.value)}
              placeholder="e.g. Option B — 9.8 m/s²"
              maxLength={120}
              className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Why it matters / trap note (optional)
            </label>
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="e.g. Watch out for cm vs m conversion"
              maxLength={180}
              className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
            />
          </div>
          <button
            type="submit"
            disabled={!questionDraft.trim()}
            className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Save
          </button>
        </form>
      </SettingsSheet>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// ACHIEVEMENTS SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface AchievementsScreenProps {
  prefs: StudentCustomizePrefs;
  streakState: StreakStateDoc | null;
  questionsSolved: number;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  scrollContainer: 'window' | 'self';
}

export const AchievementsScreen: React.FC<AchievementsScreenProps> = ({
  prefs,
  streakState,
  questionsSolved,
  onUpdate,
  onBack,
  onNavigate,
  scrollContainer,
}) => {
  const currentStreak = streakState?.current ?? 0;
  const bestStreak = streakState?.best ?? 0;
  const unlockedDays = useMemo(() => new Set(streakState?.unlocked || []), [streakState?.unlocked]);

  const ach = prefs.achievements;
  const weeklyHoursDone = +(ach.loggedStudyMinutesThisWeek / 60).toFixed(1);
  const totalHoursDone = +(ach.totalStudyMinutes / 60).toFixed(1);
  const weeklyPct = Math.min(100, Math.round((weeklyHoursDone / Math.max(1, ach.weeklyHoursGoal)) * 100));

  const logMinutes = (mins: number) => {
    onUpdate((prev) => ({
      ...prev,
      achievements: {
        ...prev.achievements,
        loggedStudyMinutesThisWeek: prev.achievements.loggedStudyMinutesThisWeek + mins,
        totalStudyMinutes: prev.achievements.totalStudyMinutes + mins,
      },
    }));
  };

  return (
    <SettingsPage title="Achievements" onBack={onBack} scrollContainer={scrollContainer}>
      {/* Top 3-metric summary card */}
      <section
        className="mb-6 grid grid-cols-3 divide-x divide-[var(--border)] rounded-[28px] py-4 text-center"
        style={{
          backgroundColor: 'var(--card)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--settings-card-shadow)',
        }}
      >
        <div className="px-2">
          <div className="text-[22px] font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
            {currentStreak}d
          </div>
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Streak
          </div>
        </div>
        <div className="px-2">
          <div className="text-[22px] font-bold tabular-nums" style={{ color: 'var(--text)' }}>
            {unlockedDays.size}/{STREAK_MILESTONES.length}
          </div>
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Badges
          </div>
        </div>
        <div className="px-2">
          <div className="text-[22px] font-bold tabular-nums" style={{ color: 'var(--text)' }}>
            {totalHoursDone}h
          </div>
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Study hours
          </div>
        </div>
      </section>

      {/* Weekly Study Hours Card */}
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Study hours
        </h2>
        <div
          className="rounded-[28px] p-5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[15px] font-medium" style={{ color: 'var(--text)' }}>
              <Clock className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              This week
            </span>
            <span className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {weeklyHoursDone}h / {ach.weeklyHoursGoal}h
            </span>
          </div>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${weeklyPct}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => logMinutes(30)}
                className="min-h-[38px] rounded-full px-3.5 text-[13px] font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                +30 min
              </button>
              <button
                type="button"
                onClick={() => logMinutes(60)}
                className="min-h-[38px] rounded-full px-3.5 text-[13px] font-medium cursor-pointer"
                style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
              >
                +1 hour
              </button>
            </div>
            <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              <span>Goal:</span>
              {[8, 12, 18, 25].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() =>
                    onUpdate((prev) => ({
                      ...prev,
                      achievements: { ...prev.achievements, weeklyHoursGoal: h },
                    }))
                  }
                  className="min-h-[30px] rounded-lg px-2 font-semibold tabular-nums cursor-pointer"
                  style={{
                    backgroundColor: ach.weeklyHoursGoal === h ? 'var(--accent-soft)' : 'var(--bg)',
                    color: ach.weeklyHoursGoal === h ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Streak Milestones / Badges */}
      <section className="mb-6">
        <div className="mb-2 flex items-center justify-between px-4">
          <h2 className="text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Badges
          </h2>
          <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            Best: {bestStreak}d · {questionsSolved} MCQs
          </span>
        </div>
        <div
          className="grid grid-cols-2 gap-2.5 rounded-[28px] p-3.5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          {STREAK_MILESTONES.map((ms) => {
            const isUnlocked = unlockedDays.has(ms.days) || bestStreak >= ms.days;
            return (
              <div
                key={ms.days}
                className="flex items-center gap-3 rounded-2xl px-3.5 py-3"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: `1px solid ${isUnlocked ? 'var(--accent)' : 'var(--border)'}`,
                  opacity: isUnlocked ? 1 : 0.6,
                }}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: isUnlocked ? 'var(--accent-soft)' : 'var(--card)',
                    color: isUnlocked ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Award className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 text-start">
                  <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                    {ms.name}
                  </p>
                  <p className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {ms.days}d · {isUnlocked ? 'Unlocked' : 'Locked'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <SettingsGroup label="Explore">
        <SettingsRow
          icon={<Flame />}
          label="Open Streak Tracker"
          value={`${currentStreak}d`}
          onClick={() => onNavigate('/dashboard/streaks')}
        />
        <SettingsRow
          icon={<Gift />}
          label="Rewards & Milestones"
          onClick={() => onNavigate('/rewards')}
        />
        <SettingsRow
          icon={<Trophy />}
          label="Leaderboard"
          onClick={() => onNavigate('/leaderboard')}
        />
      </SettingsGroup>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// STUDY BUDDY SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface StudyBuddyScreenProps {
  prefs: StudentCustomizePrefs;
  streakCurrent: number;
  weakTopicCount: number;
  studentName: string;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  scrollContainer: 'window' | 'self';
}

export const StudyBuddyScreen: React.FC<StudyBuddyScreenProps> = ({
  prefs,
  streakCurrent,
  weakTopicCount,
  studentName,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const sb = prefs.studyBuddy;
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const patchBuddy = (patch: Partial<typeof sb>) => {
    onUpdate((prev) => ({
      ...prev,
      studyBuddy: {
        ...prev.studyBuddy,
        ...patch,
      },
    }));
  };

  const handleCopySummary = async () => {
    const lines = [
      `Boardly Study Update — ${studentName || 'Student'}`,
      prefs.targetTest.primaryTest
        ? `Target: ${prefs.targetTest.primaryTest} (${prefs.targetTest.targetScore}/${prefs.targetTest.maxScore})`
        : null,
      sb.shareStreak ? `Current streak: ${streakCurrent} day${streakCurrent === 1 ? '' : 's'}` : null,
      sb.shareStudyHours
        ? `Study hours this week: ${(prefs.achievements.loggedStudyMinutesThisWeek / 60).toFixed(1)}h / ${prefs.achievements.weeklyHoursGoal}h`
        : null,
      sb.shareWeakTopics ? `Weak topics being drilled: ${weakTopicCount}` : null,
      `Buddy Code: ${sb.inviteCode}`,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(sb.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <SettingsPage title="Study Buddy" onBack={onBack} scrollContainer={scrollContainer}>
      <SettingsGroup
        label="Progress sharing"
        helperText="Sharing is completely optional. You control exactly what a friend, parent, or mentor can see."
      >
        <SettingsToggleRow
          icon={<Users />}
          label="Share progress with a Study Buddy"
          subtitle={sb.sharingEnabled ? 'Enabled — opt-in summary active' : 'Private — only visible to you'}
          checked={sb.sharingEnabled}
          onChange={(val) => patchBuddy({ sharingEnabled: val })}
        />
      </SettingsGroup>

      {sb.sharingEnabled && (
        <>
          <section className="mb-6">
            <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Who are you sharing with?
            </h2>
            <div
              className="rounded-[28px] p-4 space-y-4"
              style={{
                backgroundColor: 'var(--card)',
                border: '1px solid var(--border)',
                boxShadow: 'var(--settings-card-shadow)',
              }}
            >
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl p-1" style={{ backgroundColor: 'var(--bg)' }}>
                {(
                  [
                    { value: 'friend', label: 'Friend' },
                    { value: 'parent', label: 'Parent' },
                    { value: 'mentor', label: 'Mentor' },
                  ] as const
                ).map((opt) => {
                  const active = sb.partnerType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => patchBuddy({ partnerType: opt.value })}
                      className="min-h-[40px] rounded-xl text-[13px] font-semibold transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'transparent',
                        color: active ? '#ffffff' : 'var(--text-muted)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Partner name
                  </label>
                  <input
                    type="text"
                    value={sb.partnerName}
                    onChange={(e) => patchBuddy({ partnerName: e.target.value })}
                    placeholder={sb.partnerType === 'parent' ? 'e.g. Ammi / Baba' : 'e.g. Bilal'}
                    maxLength={40}
                    className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Email, WhatsApp, or @username (optional)
                  </label>
                  <input
                    type="text"
                    value={sb.partnerContact}
                    onChange={(e) => patchBuddy({ partnerContact: e.target.value })}
                    placeholder="e.g. @bilal_net or parent@email.com"
                    maxLength={64}
                    className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                </div>
              </div>
            </div>
          </section>

          <SettingsGroup label="What to share">
            <SettingsToggleRow
              icon={<Flame />}
              label="Daily streak"
              checked={sb.shareStreak}
              onChange={(val) => patchBuddy({ shareStreak: val })}
            />
            <SettingsToggleRow
              icon={<Trophy />}
              label="Mock test scores"
              checked={sb.shareTestScores}
              onChange={(val) => patchBuddy({ shareTestScores: val })}
            />
            <SettingsToggleRow
              icon={<Clock />}
              label="Weekly study hours"
              checked={sb.shareStudyHours}
              onChange={(val) => patchBuddy({ shareStudyHours: val })}
            />
            <SettingsToggleRow
              icon={<AlertTriangle />}
              label="Weak topics list"
              checked={sb.shareWeakTopics}
              onChange={(val) => patchBuddy({ shareWeakTopics: val })}
            />
            <SettingsToggleRow
              icon={<UserCheck />}
              label="Weekly Sunday digest"
              checked={sb.weeklyDigest}
              onChange={(val) => patchBuddy({ weeklyDigest: val })}
            />
          </SettingsGroup>

          <section
            className="mb-6 rounded-[28px] p-4 space-y-3"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
              boxShadow: 'var(--settings-card-shadow)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Your Buddy Code
                </p>
                <p className="text-[17px] font-bold tracking-wider tabular-nums" style={{ color: 'var(--text)' }}>
                  {sb.inviteCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-medium cursor-pointer"
                style={{ border: '1px solid var(--border)', color: copiedCode ? 'var(--accent)' : 'var(--text)' }}
              >
                {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedCode ? 'Copied' : 'Copy code'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {copiedSummary ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              {copiedSummary ? 'Progress summary copied' : 'Copy progress summary'}
            </button>
          </section>
        </>
      )}
    </SettingsPage>
  );
};

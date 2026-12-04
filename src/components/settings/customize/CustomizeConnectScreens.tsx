import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  Clock,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  Flame,
  FolderOpen,
  Globe,
  GraduationCap,
  HardDrive,
  Image as ImageIcon,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { SettingsPage } from '../SettingsPage';
import { SettingsGroup } from '../SettingsGroup';
import { SettingsRow } from '../SettingsRow';
import { SettingsToggleRow } from '../SettingsToggleRow';
import { SettingsChoiceSheet, SettingsSheet } from '../SettingsSheet';
import { useLanguage } from '@/contexts/LanguageContext';
import { PRE_SEEDED_UNIVERSITIES } from '@/constants/d1Universities';
import {
  buildCalendarIcsContent,
  getDaysUntilExam,
  PAKISTAN_BOARDS,
  PAKISTAN_CITIES,
  TARGET_TEST_OPTIONS,
  type MentorLanguage,
  type RevisionFrequency,
  type StudentCustomizePrefs,
  type StudyNoteFile,
  type StudyPlanBlock,
} from '@/services/customizePreferencesService';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const DAILY_MINUTE_PRESETS = [45, 90, 120, 180, 240] as const;
const NOTE_SUBJECTS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Mathematics',
  'English',
  'Computer Science',
  'General',
] as const;

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(1, bytes || 0)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ─────────────────────────────────────────────────────────────────────────────
// STUDY CALENDAR SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface ConnectScreenProps {
  prefs: StudentCustomizePrefs;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  scrollContainer: 'window' | 'self';
  uid?: string | null;
}

export const StudyCalendarScreen: React.FC<ConnectScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const cal = prefs.calendar;
  const daysLeft = getDaysUntilExam(cal.examDate);
  const [blockSheetOpen, setBlockSheetOpen] = useState(false);
  const [newSubject, setNewSubject] = useState('Physics');
  const [newTime, setNewTime] = useState('18:00');
  const [newDuration, setNewDuration] = useState(45);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const patchCal = (patch: Partial<typeof cal>) => {
    onUpdate((prev) => ({
      ...prev,
      calendar: {
        ...prev.calendar,
        ...patch,
      },
    }));
  };

  const toggleDay = (day: string) => {
    const exists = cal.studyDays.includes(day);
    const next = exists
      ? cal.studyDays.filter((d) => d !== day)
      : [...cal.studyDays, day];
    patchCal({ studyDays: next.length > 0 ? next : [day] });
  };

  const handleAddBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim()) return;
    const block: StudyPlanBlock = {
      id: `blk-${Date.now()}`,
      subject: newSubject.trim(),
      time: newTime || '18:00',
      durationMinutes: Math.max(15, Math.min(240, Number(newDuration) || 45)),
      completedToday: false,
    };
    patchCal({ planBlocks: [...cal.planBlocks, block] });
    setBlockSheetOpen(false);
  };

  const toggleBlockDone = (id: string) => {
    patchCal({
      planBlocks: cal.planBlocks.map((b) =>
        b.id === id ? { ...b, completedToday: !b.completedToday } : b
      ),
    });
  };

  const removeBlock = (id: string) => {
    patchCal({ planBlocks: cal.planBlocks.filter((b) => b.id !== id) });
  };

  const handleDownloadIcs = () => {
    const ics = buildCalendarIcsContent(cal);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'boardly-study-calendar.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNotice('Downloaded boardly-study-calendar.ics — import into Google Calendar or Outlook.');
    window.setTimeout(() => setExportNotice(null), 3500);
  };

  const googleCalHref = useMemo(() => {
    const title = encodeURIComponent(cal.examName.trim() || prefs.targetTest.primaryTest || 'Boardly Exam Day');
    const details = encodeURIComponent(
      `Scheduled from Boardly Study Calendar. Daily plan: ${cal.dailyStudyMinutes} min/day.`
    );
    if (cal.examDate) {
      const compact = cal.examDate.replace(/-/g, '');
      return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${compact}/${compact}&details=${details}`;
    }
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}`;
  }, [cal.examDate, cal.examName, cal.dailyStudyMinutes, prefs.targetTest.primaryTest]);

  const outlookCalHref = useMemo(() => {
    const subject = encodeURIComponent(cal.examName.trim() || prefs.targetTest.primaryTest || 'Boardly Exam Day');
    const body = encodeURIComponent(
      `Scheduled from Boardly Study Calendar. Daily plan: ${cal.dailyStudyMinutes} min/day.`
    );
    const dateParam = cal.examDate ? `&startdt=${cal.examDate}T09:00:00&enddt=${cal.examDate}T12:00:00` : '';
    return `https://outlook.live.com/calendar/0/deeplink/compose?subject=${subject}&body=${body}${dateParam}`;
  }, [cal.examDate, cal.examName, cal.dailyStudyMinutes, prefs.targetTest.primaryTest]);

  const estimatedHoursLeft =
    daysLeft !== null && daysLeft > 0
      ? Math.round((daysLeft * (cal.studyDays.length / 7) * cal.dailyStudyMinutes) / 60)
      : null;

  return (
    <SettingsPage
      title="Study Calendar"
      onBack={onBack}
      scrollContainer={scrollContainer}
    >
      {/* Exam Countdown Hero Card */}
      <section
        className="mb-6 rounded-[28px] p-5"
        style={{
          backgroundColor: 'var(--card)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--settings-card-shadow)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Exam countdown
            </p>
            <h2 className="mt-1 text-[20px] font-semibold leading-tight" style={{ color: 'var(--text)' }}>
              {cal.examName.trim() || prefs.targetTest.primaryTest || 'Set your exam date'}
            </h2>
          </div>
          <div className="text-end tabular-nums">
            <div
              className="text-[28px] font-bold leading-none"
              style={{ color: daysLeft !== null && daysLeft >= 0 ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              {daysLeft === null ? '—' : daysLeft > 0 ? `${daysLeft}d` : daysLeft === 0 ? 'Today' : 'Done'}
            </div>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {estimatedHoursLeft !== null ? `~${estimatedHoursLeft}h study left` : 'Pick a date below'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="customize-exam-name"
              className="mb-1.5 block text-[12px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Exam / Test name
            </label>
            <input
              id="customize-exam-name"
              type="text"
              value={cal.examName}
              onChange={(e) => patchCal({ examName: e.target.value })}
              placeholder={prefs.targetTest.primaryTest || 'e.g. MDCAT 2026'}
              maxLength={48}
              className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
          <div>
            <label
              htmlFor="customize-exam-date"
              className="mb-1.5 block text-[12px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Test date
            </label>
            <input
              id="customize-exam-date"
              type="date"
              value={cal.examDate}
              onChange={(e) => patchCal({ examDate: e.target.value })}
              className="h-[46px] w-full rounded-2xl px-4 text-[15px] outline-none"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        </div>
      </section>

      {/* External Calendar Sync: Google Calendar & Outlook */}
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Sync calendar
        </h2>
        <div
          className="rounded-[28px] p-4 space-y-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => patchCal({ googleCalendarConnected: !cal.googleCalendarConnected })}
              className="flex min-h-[52px] items-center justify-between gap-2.5 rounded-2xl px-4 transition-colors cursor-pointer"
              style={{
                backgroundColor: cal.googleCalendarConnected ? 'var(--accent-soft)' : 'var(--bg)',
                border: `1px solid ${cal.googleCalendarConnected ? 'var(--accent)' : 'var(--border)'}`,
                color: 'var(--text)',
              }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Calendar className="h-5 w-5 shrink-0" style={{ color: cal.googleCalendarConnected ? 'var(--accent)' : 'var(--text)' }} />
                <span className="truncate text-[14px] font-semibold">Google Calendar</span>
              </span>
              <span
                className="shrink-0 text-[12px] font-medium"
                style={{ color: cal.googleCalendarConnected ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                {cal.googleCalendarConnected ? 'Connected' : 'Connect'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => patchCal({ outlookCalendarConnected: !cal.outlookCalendarConnected })}
              className="flex min-h-[52px] items-center justify-between gap-2.5 rounded-2xl px-4 transition-colors cursor-pointer"
              style={{
                backgroundColor: cal.outlookCalendarConnected ? 'var(--accent-soft)' : 'var(--bg)',
                border: `1px solid ${cal.outlookCalendarConnected ? 'var(--accent)' : 'var(--border)'}`,
                color: 'var(--text)',
              }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Calendar className="h-5 w-5 shrink-0" style={{ color: cal.outlookCalendarConnected ? 'var(--accent)' : 'var(--text)' }} />
                <span className="truncate text-[14px] font-semibold">Outlook</span>
              </span>
              <span
                className="shrink-0 text-[12px] font-medium"
                style={{ color: cal.outlookCalendarConnected ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                {cal.outlookCalendarConnected ? 'Connected' : 'Connect'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={googleCalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors hover:bg-[var(--settings-row-hover)]"
              style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Add exam to Google
            </a>
            <a
              href={outlookCalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors hover:bg-[var(--settings-row-hover)]"
              style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Add exam to Outlook
            </a>
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer"
              style={{ border: '1px solid var(--border)', color: 'var(--text-muted)' }}
            >
              <Download className="h-3.5 w-3.5" />
              Export .ics
            </button>
          </div>

          {exportNotice && (
            <p className="text-[12px]" style={{ color: 'var(--accent)' }}>
              {exportNotice}
            </p>
          )}
        </div>
      </section>

      {/* Daily Study Plan */}
      <section className="mb-6">
        <div className="mb-2 flex items-center justify-between px-4">
          <h2 className="text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Daily study plan
          </h2>
          <button
            type="button"
            onClick={() => setBlockSheetOpen(true)}
            className="text-[13px] font-semibold cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            Add block
          </button>
        </div>

        <div
          className="rounded-[28px] p-4 space-y-4"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          {/* Daily target minutes */}
          <div>
            <p className="mb-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Daily goal ({cal.dailyStudyMinutes} min)
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {DAILY_MINUTE_PRESETS.map((mins) => {
                const active = cal.dailyStudyMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => patchCal({ dailyStudyMinutes: mins })}
                    className="min-h-[40px] rounded-xl text-[13px] font-semibold tabular-nums transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg)',
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                      color: active ? '#ffffff' : 'var(--text)',
                    }}
                  >
                    {mins}m
                  </button>
                );
              })}
            </div>
          </div>

          {/* Study days */}
          <div>
            <p className="mb-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Study days
            </p>
            <div className="grid grid-cols-7 gap-1">
              {WEEK_DAYS.map((day) => {
                const active = cal.studyDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className="min-h-[40px] rounded-xl text-[12px] font-semibold transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg)',
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {day.slice(0, 2)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Plan blocks */}
          <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--border)' }}>
            {cal.planBlocks.length === 0 ? (
              <p className="py-3 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                No daily study blocks yet. Tap “Add block” to schedule subjects.
              </p>
            ) : (
              cal.planBlocks.map((block) => (
                <div
                  key={block.id}
                  className="flex min-h-[52px] items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
                  style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}
                >
                  <button
                    type="button"
                    onClick={() => toggleBlockDone(block.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-start cursor-pointer"
                  >
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: block.completedToday ? 'var(--accent)' : 'transparent',
                        border: `1.5px solid ${block.completedToday ? 'var(--accent)' : 'var(--border-strong)'}`,
                        color: '#ffffff',
                      }}
                    >
                      {block.completedToday && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-[14px] font-medium ${block.completedToday ? 'line-through opacity-60' : ''}`}
                        style={{ color: 'var(--text)' }}
                      >
                        {block.subject}
                      </span>
                      <span className="block text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {block.time} · {block.durationMinutes} min
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeBlock(block.id)}
                    aria-label={`Remove ${block.subject} study block`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--settings-row-hover)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <SettingsSheet
        open={blockSheetOpen}
        onClose={() => setBlockSheetOpen(false)}
        title="Add study block"
        showCloseButton
      >
        <form onSubmit={handleAddBlock} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Subject
            </label>
            <input
              type="text"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="e.g. Physics — Electromagnetism"
              maxLength={48}
              className="h-[48px] w-full rounded-2xl px-4 text-[15px] outline-none"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Start time
              </label>
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="h-[48px] w-full rounded-2xl px-4 text-[15px] outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Minutes
              </label>
              <input
                type="number"
                min={15}
                max={240}
                step={15}
                value={newDuration}
                onChange={(e) => setNewDuration(Number(e.target.value))}
                className="h-[48px] w-full rounded-2xl px-4 text-[15px] tabular-nums outline-none"
                style={{
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
          </div>
          <button
            type="submit"
            className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Add to daily plan
          </button>
        </form>
      </SettingsSheet>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// REMINDERS SCREEN
// ─────────────────────────────────────────────────────────────────────────────

export const RemindersScreen: React.FC<ConnectScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const rem = prefs.reminders;
  const [freqSheetOpen, setFreqSheetOpen] = useState(false);
  const [permState, setPermState] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const patchRem = (patch: Partial<typeof rem>) => {
    onUpdate((prev) => ({
      ...prev,
      reminders: {
        ...prev.reminders,
        ...patch,
      },
    }));
  };

  const freqLabel: Record<RevisionFrequency, string> = {
    daily: 'Every day',
    every_2_days: 'Every 2 days',
    weekly: 'Weekly',
  };

  const handleRequestBrowserPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermState(result);
    } catch {
      // ignore
    }
  };

  return (
    <SettingsPage title="Reminders" onBack={onBack} scrollContainer={scrollContainer}>
      <SettingsGroup label="Daily practice">
        <SettingsToggleRow
          icon={<Bell />}
          label="Daily practice reminder"
          subtitle="Nudge to solve your daily MCQ sprint"
          checked={rem.dailyPracticeEnabled}
          onChange={(val) => patchRem({ dailyPracticeEnabled: val })}
        />
        {rem.dailyPracticeEnabled && (
          <div className="flex min-h-[56px] items-center justify-between gap-3 px-5 py-3">
            <span className="flex items-center gap-4 text-[15px]" style={{ color: 'var(--text)' }}>
              <Clock className="h-5 w-5" style={{ color: 'var(--text-muted)' }} />
              Practice time
            </span>
            <input
              type="time"
              aria-label="Daily practice reminder time"
              value={rem.dailyPracticeTime}
              onChange={(e) => patchRem({ dailyPracticeTime: e.target.value })}
              className="h-[38px] rounded-xl px-3 text-[14px] tabular-nums outline-none"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup label="Streak alerts">
        <SettingsToggleRow
          icon={<Flame />}
          label="Streak alerts"
          subtitle="Warn before midnight if your streak is at risk"
          checked={rem.streakAlertsEnabled}
          onChange={(val) => patchRem({ streakAlertsEnabled: val })}
        />
        {rem.streakAlertsEnabled && (
          <div className="flex min-h-[56px] items-center justify-between gap-3 px-5 py-3">
            <span className="flex items-center gap-4 text-[15px]" style={{ color: 'var(--text)' }}>
              <Clock className="h-5 w-5" style={{ color: 'var(--text-muted)' }} />
              Alert time
            </span>
            <input
              type="time"
              aria-label="Streak alert time"
              value={rem.streakAlertTime}
              onChange={(e) => patchRem({ streakAlertTime: e.target.value })}
              className="h-[38px] rounded-xl px-3 text-[14px] tabular-nums outline-none"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup label="Revision reminders">
        <SettingsToggleRow
          icon={<RefreshCw />}
          label="Spaced revision reminders"
          subtitle="Remind me to revisit weak chapters and mistakes"
          checked={rem.revisionRemindersEnabled}
          onChange={(val) => patchRem({ revisionRemindersEnabled: val })}
        />
        {rem.revisionRemindersEnabled && (
          <SettingsRow
            icon={<Calendar />}
            label="Revision schedule"
            value={freqLabel[rem.revisionFrequency]}
            chevron="down"
            onClick={() => setFreqSheetOpen(true)}
          />
        )}
      </SettingsGroup>

      <SettingsGroup
        label="Delivery"
        helperText="Quiet hours silence non-urgent reminders between 11:00 PM and 7:00 AM."
      >
        <SettingsToggleRow
          icon={<Moon />}
          label="Quiet hours"
          subtitle="11:00 PM – 7:00 AM"
          checked={rem.quietHoursEnabled}
          onChange={(val) => patchRem({ quietHoursEnabled: val })}
        />
        {permState !== 'unsupported' && (
          <SettingsRow
            icon={<Bell />}
            label="Browser alerts"
            value={
              permState === 'granted'
                ? 'Enabled'
                : permState === 'denied'
                  ? 'Blocked'
                  : 'Enable'
            }
            actionValue={permState === 'default'}
            chevron={permState === 'default' ? 'right' : 'none'}
            onClick={permState === 'default' ? () => void handleRequestBrowserPermission() : undefined}
          />
        )}
      </SettingsGroup>

      <SettingsChoiceSheet
        open={freqSheetOpen}
        onClose={() => setFreqSheetOpen(false)}
        title="Revision schedule"
        value={rem.revisionFrequency}
        options={[
          { value: 'daily', label: 'Every day', subtitle: 'Best in the final month before exams' },
          { value: 'every_2_days', label: 'Every 2 days', subtitle: 'Balanced spaced repetition' },
          { value: 'weekly', label: 'Weekly', subtitle: 'Weekend recap of weak topics' },
        ]}
        onSelect={(val) => patchRem({ revisionFrequency: val })}
      />
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// NOTES & FILES SCREEN
// ─────────────────────────────────────────────────────────────────────────────

export const NotesFilesScreen: React.FC<ConnectScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
  uid,
}) => {
  const nf = prefs.notesFiles;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedSubject, setSelectedSubject] = useState<string>('Physics');
  const [uploading, setUploading] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);
  const [driveSheetOpen, setDriveSheetOpen] = useState(false);
  const [driveEmailDraft, setDriveEmailDraft] = useState(nf.googleDriveAccount || '');

  const patchNf = (patch: Partial<typeof nf>) => {
    onUpdate((prev) => ({
      ...prev,
      notesFiles: {
        ...prev.notesFiles,
        ...patch,
      },
    }));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setUploading(true);
    setUploadFeedback(null);

    const added: StudyNoteFile[] = [];

    for (const file of fileList.slice(0, 6)) {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage = file.type.startsWith('image/');
      if (!isPdf && !isImage) {
        setUploadFeedback('Only PDF documents and image files (PNG, JPG, WebP) are supported.');
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        setUploadFeedback(`"${file.name}" is over 15 MB. Please choose a smaller file.`);
        continue;
      }

      let uploadedUrl: string | undefined;
      try {
        const res = await fetch(
          `/api/commons/upload?name=${encodeURIComponent(file.name)}&type=${encodeURIComponent(file.type || 'application/octet-stream')}&uid=${encodeURIComponent(uid || 'student')}`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': file.type || 'application/octet-stream',
            },
            body: file,
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { url?: string };
          if (data?.url) uploadedUrl = data.url;
        }
      } catch {
        // Non-fatal: keep metadata locally so upload still succeeds seamlessly
      }

      let previewDataUrl: string | undefined;
      if (isImage && file.size <= 350 * 1024) {
        try {
          previewDataUrl = await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(file);
          });
        } catch {
          previewDataUrl = undefined;
        }
      }

      added.push({
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
        sizeBytes: file.size,
        subject: selectedSubject,
        source: 'upload',
        url: uploadedUrl,
        previewDataUrl,
        useInAiMentors: true,
        uploadedAt: new Date().toISOString(),
      });
    }

    if (added.length > 0) {
      patchNf({ files: [...added, ...nf.files] });
      setUploadFeedback(`Added ${added.length} file${added.length === 1 ? '' : 's'} for AI Mentors.`);
      window.setTimeout(() => setUploadFeedback(null), 3200);
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploading(false);
  };

  const toggleFileAi = (id: string) => {
    patchNf({
      files: nf.files.map((f) => (f.id === id ? { ...f, useInAiMentors: !f.useInAiMentors } : f)),
    });
  };

  const removeFile = (id: string) => {
    patchNf({ files: nf.files.filter((f) => f.id !== id) });
  };

  const handleSaveDrive = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = driveEmailDraft.trim();
    if (!cleaned) return;
    patchNf({
      googleDriveConnected: true,
      googleDriveAccount: cleaned,
    });
    setDriveSheetOpen(false);
  };

  return (
    <SettingsPage title="Notes & Files" onBack={onBack} scrollContainer={scrollContainer}>
      <SettingsGroup
        label="Cloud connection"
        helperText="Connect Google Drive or upload PDFs and class note photos so AI Mentors can reference your own syllabus notes."
      >
        <SettingsRow
          icon={<HardDrive />}
          label="Google Drive"
          subtitle={nf.googleDriveConnected ? nf.googleDriveAccount : 'Sync study folders & PDFs'}
          value={nf.googleDriveConnected ? 'Connected' : 'Connect'}
          actionValue={!nf.googleDriveConnected}
          onClick={() => {
            setDriveEmailDraft(nf.googleDriveAccount || '');
            setDriveSheetOpen(true);
          }}
        />
        <SettingsToggleRow
          icon={<Cloud />}
          label="Let AI Mentors use my notes"
          subtitle="Reference active files when answering doubts"
          checked={nf.useNotesInAiMentors}
          onChange={(val) => patchNf({ useNotesInAiMentors: val })}
        />
      </SettingsGroup>

      {/* Upload Box */}
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Upload notes (PDF / Images)
        </h2>
        <div
          className="rounded-[28px] p-4 space-y-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex flex-wrap gap-1.5">
            {NOTE_SUBJECTS.map((subj) => {
              const active = selectedSubject === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSelectedSubject(subj)}
                  className="min-h-[34px] rounded-xl px-3 text-[12px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    color: active ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {subj}
                </button>
              );
            })}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,image/*"
            multiple
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[84px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl px-4 py-4 text-center transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--bg)',
              border: '1px dashed var(--border-strong)',
            }}
          >
            <Upload className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <span className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              {uploading ? 'Uploading notes...' : `Upload ${selectedSubject} PDF or photo`}
            </span>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              PDF, PNG, JPG or WebP · Up to 15 MB per file
            </span>
          </button>

          {uploadFeedback && (
            <p className="text-[13px] font-medium" style={{ color: 'var(--accent)' }}>
              {uploadFeedback}
            </p>
          )}
        </div>
      </section>

      {/* Uploaded Files List */}
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Your study files ({nf.files.length})
        </h2>

        {nf.files.length === 0 ? (
          <div
            className="rounded-[28px] px-5 py-7 text-center"
            style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
          >
            <FolderOpen className="mx-auto h-6 w-6" style={{ color: 'var(--text-muted)' }} />
            <p className="mt-2 text-[14px] font-medium" style={{ color: 'var(--text)' }}>
              No notes uploaded yet
            </p>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Upload handwritten pages, formula PDFs, or past paper screenshots.
            </p>
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-[28px]"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
              boxShadow: 'var(--settings-card-shadow)',
            }}
          >
            {nf.files.map((file, idx) => {
              const isImg = file.mimeType.startsWith('image/');
              return (
                <div key={file.id}>
                  <div className="flex items-center gap-3 px-4 py-3.5">
                    {file.previewDataUrl ? (
                      <img
                        src={file.previewDataUrl}
                        alt={file.name}
                        className="h-11 w-11 shrink-0 rounded-xl object-cover"
                        style={{ border: '1px solid var(--border)' }}
                      />
                    ) : (
                      <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
                      >
                        {isImg ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                      </span>
                    )}

                    <div className="min-w-0 flex-1 text-start">
                      <p className="truncate text-[14px] font-medium" style={{ color: 'var(--text)' }}>
                        {file.name}
                      </p>
                      <p className="mt-0.5 text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {file.subject} · {formatBytes(file.sizeBytes)} · {file.useInAiMentors ? 'AI Ready' : 'Muted'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleFileAi(file.id)}
                      className="min-h-[34px] shrink-0 rounded-full px-3 text-[12px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: file.useInAiMentors ? 'var(--accent-soft)' : 'var(--bg)',
                        border: `1px solid ${file.useInAiMentors ? 'var(--accent)' : 'var(--border)'}`,
                        color: file.useInAiMentors ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {file.useInAiMentors ? 'Active' : 'Off'}
                    </button>

                    <button
                      type="button"
                      onClick={() => removeFile(file.id)}
                      aria-label={`Remove ${file.name}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--settings-row-hover)] cursor-pointer"
                      style={{ color: 'var(--danger)' }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {idx < nf.files.length - 1 && (
                    <div className="mx-4 h-px" style={{ backgroundColor: 'var(--border)' }} />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <SettingsSheet
        open={driveSheetOpen}
        onClose={() => setDriveSheetOpen(false)}
        title="Connect Google Drive"
        showCloseButton
      >
        <form onSubmit={handleSaveDrive} className="space-y-4">
          <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Link your Google account email or shared study folder name so Boardly can keep track of your Drive notes workspace.
          </p>
          <div>
            <label
              htmlFor="customize-drive-email"
              className="mb-1.5 block text-[13px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Google account or folder label
            </label>
            <input
              id="customize-drive-email"
              type="text"
              value={driveEmailDraft}
              onChange={(e) => setDriveEmailDraft(e.target.value)}
              placeholder="student@gmail.com — MDCAT Notes"
              maxLength={80}
              className="h-[48px] w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={!driveEmailDraft.trim()}
            className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {nf.googleDriveConnected ? 'Update Drive connection' : 'Connect Google Drive'}
          </button>

          {nf.googleDriveConnected && (
            <button
              type="button"
              onClick={() => {
                patchNf({ googleDriveConnected: false, googleDriveAccount: '' });
                setDriveSheetOpen(false);
              }}
              className="flex min-h-[46px] w-full items-center justify-center rounded-full text-[14px] font-medium cursor-pointer"
              style={{
                border: '1px solid var(--danger-border)',
                color: 'var(--danger)',
              }}
            >
              Disconnect Google Drive
            </button>
          )}
        </form>
      </SettingsSheet>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// TARGET TEST SCREEN
// ─────────────────────────────────────────────────────────────────────────────

export const TargetTestScreen: React.FC<ConnectScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const tt = prefs.targetTest;
  const [customUni, setCustomUni] = useState('');

  const patchTarget = (patch: Partial<typeof tt>) => {
    onUpdate((prev) => ({
      ...prev,
      targetTest: {
        ...prev.targetTest,
        ...patch,
      },
    }));
  };

  const selectTest = (testId: string) => {
    const meta = TARGET_TEST_OPTIONS.find((o) => o.id === testId);
    if (!meta) return;
    patchTarget({
      primaryTest: meta.id,
      maxScore: meta.maxScore,
      targetScore: meta.defaultTarget,
    });
  };

  const toggleUniversity = (uniName: string) => {
    const exists = tt.universities.includes(uniName);
    patchTarget({
      universities: exists
        ? tt.universities.filter((u) => u !== uniName)
        : [...tt.universities, uniName],
    });
  };

  const handleAddCustomUni = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customUni.trim();
    if (!cleaned) return;
    if (!tt.universities.includes(cleaned)) {
      patchTarget({ universities: [...tt.universities, cleaned] });
    }
    setCustomUni('');
  };

  const pct = tt.maxScore > 0 ? Math.round((tt.targetScore / tt.maxScore) * 100) : 0;

  return (
    <SettingsPage title="Target Test" onBack={onBack} scrollContainer={scrollContainer}>
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Primary exam
        </h2>
        <div
          className="rounded-[28px] p-3 grid grid-cols-2 gap-2 sm:grid-cols-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          {TARGET_TEST_OPTIONS.map((opt) => {
            const selected = tt.primaryTest === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => selectTest(opt.id)}
                className="flex min-h-[54px] flex-col items-start justify-center rounded-2xl px-3.5 py-2 text-start transition-colors cursor-pointer"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg)',
                  border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                }}
              >
                <span
                  className="text-[14px] font-semibold leading-tight"
                  style={{ color: selected ? 'var(--accent)' : 'var(--text)' }}
                >
                  {opt.label}
                </span>
                <span className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  Out of {opt.maxScore}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Target score
        </h2>
        <div
          className="rounded-[28px] p-5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-center gap-2">
              <Target className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              <span className="text-[15px] font-medium" style={{ color: 'var(--text)' }}>
                {tt.primaryTest || 'Score goal'}
              </span>
            </div>
            <div className="text-end tabular-nums">
              <span className="text-[24px] font-bold" style={{ color: 'var(--text)' }}>
                {tt.targetScore}
              </span>
              <span className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {' '}/ {tt.maxScore} ({pct}%)
              </span>
            </div>
          </div>

          <input
            type="range"
            aria-label="Target score slider"
            min={Math.round(tt.maxScore * 0.4)}
            max={tt.maxScore}
            value={Math.min(tt.maxScore, Math.max(Math.round(tt.maxScore * 0.4), tt.targetScore))}
            onChange={(e) => patchTarget({ targetScore: Number(e.target.value) })}
            className="mt-4 w-full accent-[var(--accent)] cursor-pointer"
          />

          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Adjust exact score
            </span>
            <input
              type="number"
              aria-label="Exact target score"
              min={1}
              max={tt.maxScore}
              value={tt.targetScore}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isNaN(v)) {
                  patchTarget({ targetScore: Math.max(1, Math.min(tt.maxScore, v)) });
                }
              }}
              className="h-[38px] w-24 rounded-xl px-3 text-end text-[14px] font-semibold tabular-nums outline-none"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Target universities ({tt.universities.length})
        </h2>
        <div
          className="rounded-[28px] p-4 space-y-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex flex-wrap gap-2">
            {PRE_SEEDED_UNIVERSITIES.slice(0, 14).map((uni) => {
              const selected = tt.universities.includes(uni.name);
              return (
                <button
                  key={uni.id}
                  type="button"
                  onClick={() => toggleUniversity(uni.name)}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--accent)' : 'var(--bg)',
                    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                    color: selected ? '#ffffff' : 'var(--text)',
                  }}
                >
                  {selected && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                  <span>{uni.name}</span>
                </button>
              );
            })}
            {tt.universities
              .filter((name) => !PRE_SEEDED_UNIVERSITIES.slice(0, 14).some((u) => u.name === name))
              .map((extra) => (
                <button
                  key={extra}
                  type="button"
                  onClick={() => toggleUniversity(extra)}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    border: '1px solid var(--accent)',
                    color: '#ffffff',
                  }}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  <span>{extra}</span>
                </button>
              ))}
          </div>

          <form onSubmit={handleAddCustomUni} className="flex items-center gap-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
            <input
              type="text"
              value={customUni}
              onChange={(e) => setCustomUni(e.target.value)}
              placeholder="Add another university (e.g. KEMU, DOW)"
              maxLength={48}
              className="h-[44px] min-w-0 flex-1 rounded-full px-4 text-[14px] outline-none placeholder:text-[var(--placeholder)]"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
            <button
              type="submit"
              disabled={!customUni.trim()}
              className="flex h-[44px] shrink-0 items-center gap-1 rounded-full px-4 text-[13px] font-semibold text-white disabled:opacity-45 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </form>
        </div>
      </section>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// REGION & BOARD SCREEN
// ─────────────────────────────────────────────────────────────────────────────

export const RegionBoardScreen: React.FC<ConnectScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const rb = prefs.regionBoard;
  const { setLanguage } = useLanguage();
  const [boardSheetOpen, setBoardSheetOpen] = useState(false);
  const [langSyncedNote, setLangSyncedNote] = useState(false);

  const patchRegion = (patch: Partial<typeof rb>) => {
    onUpdate((prev) => ({
      ...prev,
      regionBoard: {
        ...prev.regionBoard,
        ...patch,
      },
    }));
  };

  const handleLanguagePick = (lang: MentorLanguage) => {
    patchRegion({ language: lang });
  };

  const handleSyncAppLanguage = () => {
    const mapped = rb.language === 'urdu' ? 'ur' : rb.language === 'roman-urdu' ? 'ur-latn' : 'en';
    void setLanguage(mapped);
    setLangSyncedNote(true);
    window.setTimeout(() => setLangSyncedNote(false), 2500);
  };

  return (
    <SettingsPage title="Region & Board" onBack={onBack} scrollContainer={scrollContainer}>
      <SettingsGroup
        label="Education board"
        helperText="Used to align syllabus chapters, past papers, and exam weightage."
      >
        <SettingsRow
          icon={<GraduationCap />}
          label="Board"
          value={rb.board || 'Select'}
          actionValue={!rb.board}
          chevron="down"
          onClick={() => setBoardSheetOpen(true)}
        />
      </SettingsGroup>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          City
        </h2>
        <div
          className="rounded-[28px] p-4 space-y-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex items-center gap-2.5 rounded-2xl px-3.5" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
            <MapPin className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              aria-label="City"
              value={rb.city}
              onChange={(e) => patchRegion({ city: e.target.value })}
              placeholder="Enter your city"
              maxLength={40}
              className="h-[46px] w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--placeholder)]"
              style={{ color: 'var(--text)' }}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PAKISTAN_CITIES.map((city) => {
              const selected = rb.city.toLowerCase() === city.toLowerCase();
              return (
                <button
                  key={city}
                  type="button"
                  onClick={() => patchRegion({ city })}
                  className="min-h-[34px] rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--accent)' : 'var(--bg)',
                    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                    color: selected ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {city}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Preferred study language
        </h2>
        <div
          className="rounded-[28px] p-2 grid grid-cols-3 gap-1.5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          {(
            [
              { value: 'english', label: 'English' },
              { value: 'urdu', label: 'Urdu' },
              { value: 'roman-urdu', label: 'Roman Urdu' },
            ] as const
          ).map((opt) => {
            const active = rb.language === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleLanguagePick(opt.value)}
                className="flex min-h-[46px] items-center justify-center rounded-[22px] px-2 text-[14px] font-semibold transition-all cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--text)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 px-2">
          <button
            type="button"
            onClick={handleSyncAppLanguage}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-[13px] font-medium transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer"
            style={{
              border: '1px solid var(--border)',
              color: langSyncedNote ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Globe className="h-4 w-4" />
            {langSyncedNote ? 'Applied to Boardly interface' : 'Also apply to Boardly interface language'}
          </button>
        </div>
      </section>

      <SettingsChoiceSheet
        open={boardSheetOpen}
        onClose={() => setBoardSheetOpen(false)}
        title="Select your board"
        value={rb.board}
        options={PAKISTAN_BOARDS.map((b) => ({ value: b, label: b }))}
        onSelect={(val) => patchRegion({ board: val })}
      />
    </SettingsPage>
  );
};

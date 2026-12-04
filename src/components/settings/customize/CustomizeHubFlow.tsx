import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  Brain,
  Calendar,
  Crown,
  FolderOpen,
  MapPin,
  Palette,
  Sparkles,
  Target,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import { SettingsPage } from '../SettingsPage';
import { SettingsGroup } from '../SettingsGroup';
import { SettingsRow } from '../SettingsRow';
import { SettingsToggleRow } from '../SettingsToggleRow';
import { SettingsChoiceSheet } from '../SettingsSheet';
import { CustomizeCapIcon } from '../CustomizeCapIcon';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ThemeSetting } from '@/hooks/useTheme';
import { DEFAULT_D1_UNIVERSITIES } from '@/constants/d1Universities';
import {
  computeD1CockpitStats,
  type D1WeakChapterItem,
} from '@/services/universityMcqService';
import {
  subscribeUserStreak,
  type StreakStateDoc,
} from '@/services/boardlyStreakService';
import {
  formatMentorStyleStatus,
  getDaysUntilExam,
  loadCustomizePrefsFromFirestore,
  readLocalCustomizePrefs,
  saveCustomizePrefs,
  type StudentCustomizePrefs,
} from '@/services/customizePreferencesService';
import {
  MemoryScreen,
  MentorStyleScreen,
  StudyToolsScreen,
} from './CustomizeStudySetupScreens';
import {
  NotesFilesScreen,
  RegionBoardScreen,
  RemindersScreen,
  StudyCalendarScreen,
  TargetTestScreen,
} from './CustomizeConnectScreens';
import {
  AchievementsScreen,
  SavedQuestionsScreen,
  StudyBuddyScreen,
  WeakTopicsScreen,
} from './CustomizeProgressScreens';

export type CustomizeSubSectionId =
  | 'customize'
  | 'customize-study-tools'
  | 'customize-memory'
  | 'customize-mentor-style'
  | 'customize-study-calendar'
  | 'customize-reminders'
  | 'customize-notes-files'
  | 'customize-target-test'
  | 'customize-region-board'
  | 'customize-weak-topics'
  | 'customize-saved-questions'
  | 'customize-achievements'
  | 'customize-study-buddy';

export const CUSTOMIZE_HUB_SECTIONS: ReadonlySet<string> = new Set<CustomizeSubSectionId>([
  'customize',
  'customize-study-tools',
  'customize-memory',
  'customize-mentor-style',
  'customize-study-calendar',
  'customize-reminders',
  'customize-notes-files',
  'customize-target-test',
  'customize-region-board',
  'customize-weak-topics',
  'customize-saved-questions',
  'customize-achievements',
  'customize-study-buddy',
]);

export function isCustomizeHubSection(section: string): section is CustomizeSubSectionId {
  return CUSTOMIZE_HUB_SECTIONS.has(section);
}

interface CustomizeHubFlowProps {
  activeSection: CustomizeSubSectionId;
  onSelectSection: (
    next: CustomizeSubSectionId | 'customize-koban' | 'customize-pro-badge' | 'customize-plus-badge'
  ) => void;
  onBackToMain: () => void;
  onNavigate: (path: string) => void;
  scrollContainer: 'window' | 'self';
  uid?: string | null;
  isGuest: boolean;
  studentName: string;
  isPro: boolean;
  isPlus: boolean;
  themeSetting: ThemeSetting;
  appearanceLabels: Record<ThemeSetting, string>;
  onSelectTheme: (next: ThemeSetting) => void;
  smoothMode: boolean;
  onToggleSmoothMode: (next: boolean) => void;
}

export const CustomizeHubFlow: React.FC<CustomizeHubFlowProps> = ({
  activeSection,
  onSelectSection,
  onBackToMain,
  onNavigate,
  scrollContainer,
  uid,
  isGuest,
  studentName,
  isPro,
  isPlus,
  themeSetting,
  appearanceLabels,
  onSelectTheme,
  smoothMode,
  onToggleSmoothMode,
}) => {
  const { t } = useLanguage();
  const [prefs, setPrefs] = useState<StudentCustomizePrefs>(() => readLocalCustomizePrefs(uid));
  const [appearanceSheetOpen, setAppearanceSheetOpen] = useState(false);
  const [streakState, setStreakState] = useState<StreakStateDoc | null>(null);
  const [autoWeakTopics, setAutoWeakTopics] = useState<D1WeakChapterItem[]>([]);
  const [questionsSolved, setQuestionsSolved] = useState(0);

  const saveTimerRef = useRef<number | null>(null);

  // Sync local + Firestore preferences when user identity changes
  useEffect(() => {
    setPrefs(readLocalCustomizePrefs(uid));
    if (!uid || isGuest) return;

    let cancelled = false;
    void loadCustomizePrefsFromFirestore(uid).then((remote) => {
      if (!cancelled && remote) {
        setPrefs(remote);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uid, isGuest]);

  // Clean up any pending debounced save on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  // Load real weak topics & solved MCQ counts from university MCQ attempts
  useEffect(() => {
    try {
      const stats = computeD1CockpitStats(uid || undefined, DEFAULT_D1_UNIVERSITIES);
      setAutoWeakTopics(stats.weakChapters || []);
      setQuestionsSolved(stats.questionsSolved || 0);
    } catch {
      setAutoWeakTopics([]);
      setQuestionsSolved(0);
    }
  }, [uid, activeSection]);

  // Subscribe to real Boardly streak state when signed in
  useEffect(() => {
    if (!uid || isGuest) {
      setStreakState(null);
      return;
    }
    const unsub = subscribeUserStreak(uid, (snap) => {
      setStreakState(snap.state || null);
    });
    return unsub;
  }, [uid, isGuest]);

  const updatePrefs = useCallback(
    (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => {
      setPrefs((prev) => {
        const next = updater(prev);
        if (typeof window !== 'undefined') {
          if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
          }
          saveTimerRef.current = window.setTimeout(() => {
            void saveCustomizePrefs(uid, isGuest, next);
          }, 220);
        } else {
          void saveCustomizePrefs(uid, isGuest, next);
        }
        return next;
      });
    },
    [uid, isGuest]
  );

  // ─── Derived right-side status labels for the Customize hub rows ───────────

  const studyToolsStatus = useMemo(() => {
    const count = prefs.studyTools.length;
    return count > 0 ? `${count} added` : 'Add';
  }, [prefs.studyTools.length]);

  const memoryStatus = useMemo(() => {
    if (!prefs.memoryEnabled) return 'Off';
    const count = prefs.memoryItems.length;
    return count > 0 ? `${count} saved` : 'On';
  }, [prefs.memoryEnabled, prefs.memoryItems.length]);

  const mentorStyleStatus = useMemo(
    () => formatMentorStyleStatus(prefs.mentorStyle),
    [prefs.mentorStyle]
  );

  const calendarStatus = useMemo(() => {
    const daysLeft = getDaysUntilExam(prefs.calendar.examDate);
    if (daysLeft !== null && daysLeft >= 0) {
      return daysLeft === 0 ? 'Exam today' : `${daysLeft}d left`;
    }
    if (prefs.calendar.googleCalendarConnected || prefs.calendar.outlookCalendarConnected) {
      return 'Connected';
    }
    return 'Connect';
  }, [
    prefs.calendar.examDate,
    prefs.calendar.googleCalendarConnected,
    prefs.calendar.outlookCalendarConnected,
  ]);

  const remindersStatus = useMemo(() => {
    const r = prefs.reminders;
    const active =
      (r.dailyPracticeEnabled ? 1 : 0) +
      (r.streakAlertsEnabled ? 1 : 0) +
      (r.revisionRemindersEnabled ? 1 : 0);
    return active > 0 ? `${active} active` : 'Off';
  }, [prefs.reminders]);

  const notesFilesStatus = useMemo(() => {
    const fileCount = prefs.notesFiles.files.length;
    if (fileCount > 0) return `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`;
    if (prefs.notesFiles.googleDriveConnected) return 'Drive linked';
    return 'Connect';
  }, [prefs.notesFiles.files.length, prefs.notesFiles.googleDriveConnected]);

  const targetTestStatus = useMemo(() => {
    const tt = prefs.targetTest;
    if (!tt.primaryTest) return 'Set target';
    return `${tt.primaryTest} · ${tt.targetScore}/${tt.maxScore}`;
  }, [prefs.targetTest]);

  const regionBoardStatus = useMemo(() => {
    const rb = prefs.regionBoard;
    const shortBoard = rb.board.split(' (')[0] || rb.board;
    if (shortBoard && rb.city) return `${shortBoard} · ${rb.city}`;
    if (shortBoard) return shortBoard;
    return 'Set up';
  }, [prefs.regionBoard]);

  const totalWeakTopics = autoWeakTopics.length + prefs.customWeakTopics.length;
  const weakTopicsStatus = totalWeakTopics > 0 ? `${totalWeakTopics} topics` : 'All strong';

  const savedQuestionsCount = prefs.savedQuestions.length;
  const savedQuestionsStatus =
    savedQuestionsCount > 0 ? `${savedQuestionsCount} saved` : 'Notebook';

  const currentStreak = streakState?.current ?? 0;
  const unlockedBadgesCount = streakState?.unlocked?.length ?? 0;
  const achievementsStatus = useMemo(() => {
    if (currentStreak > 0) return `${currentStreak}d streak`;
    if (unlockedBadgesCount > 0) return `${unlockedBadgesCount} badges`;
    const hours = +(prefs.achievements.loggedStudyMinutesThisWeek / 60).toFixed(1);
    return hours > 0 ? `${hours}h this wk` : 'View';
  }, [currentStreak, unlockedBadgesCount, prefs.achievements.loggedStudyMinutesThisWeek]);

  const studyBuddyStatus = useMemo(() => {
    const sb = prefs.studyBuddy;
    if (!sb.sharingEnabled) return 'Off';
    const roleLabel =
      sb.partnerType === 'parent' ? 'Parent' : sb.partnerType === 'mentor' ? 'Mentor' : 'Friend';
    return sb.partnerName.trim() ? sb.partnerName.trim() : roleLabel;
  }, [prefs.studyBuddy]);

  const detectedWeakForMemory = useMemo(
    () =>
      autoWeakTopics.map((w) => ({
        subject: w.subject,
        topic: w.topic,
        accuracy: w.accuracy,
      })),
    [autoWeakTopics]
  );

  const handleBackToCustomize = useCallback(() => {
    onSelectSection('customize');
  }, [onSelectSection]);

  // ─── Sub-screens (with lightweight mobile-first fade/slide transition) ─────

  const renderContent = () => {
    switch (activeSection) {
      case 'customize-study-tools':
        return (
          <StudyToolsScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            onNavigate={onNavigate}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize-memory':
        return (
          <MemoryScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            detectedWeakTopics={detectedWeakForMemory}
          />
        );
      case 'customize-mentor-style':
        return (
          <MentorStyleScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize-study-calendar':
        return (
          <StudyCalendarScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            uid={uid}
          />
        );
      case 'customize-reminders':
        return (
          <RemindersScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            uid={uid}
          />
        );
      case 'customize-notes-files':
        return (
          <NotesFilesScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            uid={uid}
          />
        );
      case 'customize-target-test':
        return (
          <TargetTestScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            uid={uid}
          />
        );
      case 'customize-region-board':
        return (
          <RegionBoardScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
            uid={uid}
          />
        );
      case 'customize-weak-topics':
        return (
          <WeakTopicsScreen
            prefs={prefs}
            autoWeakTopics={autoWeakTopics}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            onNavigate={onNavigate}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize-saved-questions':
        return (
          <SavedQuestionsScreen
            prefs={prefs}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            onNavigate={onNavigate}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize-achievements':
        return (
          <AchievementsScreen
            prefs={prefs}
            streakState={streakState}
            questionsSolved={questionsSolved}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            onNavigate={onNavigate}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize-study-buddy':
        return (
          <StudyBuddyScreen
            prefs={prefs}
            streakCurrent={currentStreak}
            weakTopicCount={totalWeakTopics}
            studentName={studentName}
            onUpdate={updatePrefs}
            onBack={handleBackToCustomize}
            scrollContainer={scrollContainer}
          />
        );
      case 'customize':
      default:
        return (
          <SettingsPage
            title={t('settings.customize')}
            titleIcon={<CustomizeCapIcon />}
            onBack={onBackToMain}
            scrollContainer={scrollContainer}
          >
            {/* GROUP 1: STUDY SETUP */}
            <SettingsGroup label="Study Setup">
              <SettingsRow
                icon={<Wrench />}
                label="Study Tools"
                value={studyToolsStatus}
                actionValue={prefs.studyTools.length === 0}
                onClick={() => onSelectSection('customize-study-tools')}
              />
              <SettingsRow
                icon={<Brain />}
                label="Memory"
                value={memoryStatus}
                onClick={() => onSelectSection('customize-memory')}
              />
              <SettingsRow
                icon={<Sparkles />}
                label="Mentor Style"
                value={mentorStyleStatus}
                onClick={() => onSelectSection('customize-mentor-style')}
              />
            </SettingsGroup>

            {/* GROUP 2: CONNECT */}
            <SettingsGroup label="Connect">
              <SettingsRow
                icon={<Calendar />}
                label="Study Calendar"
                value={calendarStatus}
                actionValue={calendarStatus === 'Connect'}
                onClick={() => onSelectSection('customize-study-calendar')}
              />
              <SettingsRow
                icon={<Bell />}
                label="Reminders"
                value={remindersStatus}
                onClick={() => onSelectSection('customize-reminders')}
              />
              <SettingsRow
                icon={<FolderOpen />}
                label="Notes & Files"
                value={notesFilesStatus}
                actionValue={notesFilesStatus === 'Connect'}
                onClick={() => onSelectSection('customize-notes-files')}
              />
              <SettingsRow
                icon={<Target />}
                label="Target Test"
                value={targetTestStatus}
                actionValue={!prefs.targetTest.primaryTest}
                onClick={() => onSelectSection('customize-target-test')}
              />
              <SettingsRow
                icon={<MapPin />}
                label="Region & Board"
                value={regionBoardStatus}
                onClick={() => onSelectSection('customize-region-board')}
              />
            </SettingsGroup>

            {/* GROUP 3: PROGRESS */}
            <SettingsGroup label="Progress">
              <SettingsRow
                icon={<AlertTriangle />}
                label="Weak Topics"
                value={weakTopicsStatus}
                dot={totalWeakTopics > 0}
                onClick={() => onSelectSection('customize-weak-topics')}
              />
              <SettingsRow
                icon={<Bookmark />}
                label="Saved Questions"
                value={savedQuestionsStatus}
                onClick={() => onSelectSection('customize-saved-questions')}
              />
              <SettingsRow
                icon={<Trophy />}
                label="Achievements"
                value={achievementsStatus}
                onClick={() => onSelectSection('customize-achievements')}
              />
              <SettingsRow
                icon={<Users />}
                label="Study Buddy"
                value={studyBuddyStatus}
                onClick={() => onSelectSection('customize-study-buddy')}
              />
            </SettingsGroup>

            {/* PRESERVED EXISTING CUSTOMIZE OPTIONS (Appearance, Badges, Kobans, Smooth Mode) */}
            <SettingsGroup label="Appearance & Badges" helperText={t('settings.smoothModeSub')}>
              <SettingsRow
                icon={<Palette />}
                label={t('settings.appearance')}
                value={appearanceLabels[themeSetting]}
                chevron="down"
                onClick={() => setAppearanceSheetOpen(true)}
              />
              {isPlus && (
                <SettingsRow
                  icon={<Crown />}
                  label="Boardly Plus"
                  subtitle={t('profile.badges')}
                  onClick={() => onSelectSection('customize-plus-badge')}
                />
              )}
              {isPro && !isPlus && (
                <SettingsRow
                  icon={<Crown />}
                  label="Boardly Pro"
                  subtitle={t('profile.badges')}
                  onClick={() => onSelectSection('customize-pro-badge')}
                />
              )}
              <SettingsRow
                leadingElement={<KobanIcon size={24} decorative />}
                label="Kobans"
                subtitle={t('settings.customize')}
                onClick={() => onSelectSection('customize-koban')}
              />
              <SettingsToggleRow
                icon={<Sparkles />}
                label={t('settings.smoothMode')}
                checked={smoothMode}
                onChange={onToggleSmoothMode}
                isLast
              />
            </SettingsGroup>

            <SettingsChoiceSheet
              open={appearanceSheetOpen}
              onClose={() => setAppearanceSheetOpen(false)}
              title={t('settings.appearance')}
              value={themeSetting}
              options={[
                { value: 'light', label: t('settings.themeLight') },
                { value: 'dark', label: t('settings.themeDark') },
                { value: 'system', label: t('settings.themeSystem') },
              ]}
              onSelect={onSelectTheme}
            />
          </SettingsPage>
        );
    }
  };

  return (
    <div
      key={activeSection}
      className="motion-safe:animate-[customizeSlideIn_190ms_cubic-bezier(0.16,1,0.3,1)]"
    >
      {renderContent()}
    </div>
  );
};

import React, { useState } from 'react';
import {
  BookMarked,
  Brain,
  Calculator,
  Check,
  FileText,
  Languages,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Sigma,
  Smile,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { SettingsPage } from '../SettingsPage';
import { SettingsGroup } from '../SettingsGroup';
import { SettingsRow } from '../SettingsRow';
import { SettingsToggleRow } from '../SettingsToggleRow';
import { SettingsConfirmSheet, SettingsSheet } from '../SettingsSheet';
import {
  DEFAULT_MENTOR_STYLE,
  STUDY_TOOLS_CATALOG,
  type MemoryCategory,
  type MentorDepth,
  type MentorLanguage,
  type MentorStylePrefs,
  type MentorTone,
  type StudentCustomizePrefs,
  type StudyMemoryItem,
  type StudyToolId,
} from '@/services/customizePreferencesService';

const TOOL_ICON_MAP: Record<StudyToolId, React.ReactNode> = {
  formula_sheet: <Sigma />,
  scientific_calculator: <Calculator />,
  dictionary: <BookMarked />,
  past_papers: <FileText />,
  focus_timer: <Timer />,
  flashcards: <Layers />,
};

interface StudyToolsScreenProps {
  prefs: StudentCustomizePrefs;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  scrollContainer: 'window' | 'self';
}

export const StudyToolsScreen: React.FC<StudyToolsScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  onNavigate,
  scrollContainer,
}) => {
  const toggleTool = (toolId: StudyToolId) => {
    onUpdate((prev) => {
      const exists = prev.studyTools.includes(toolId);
      return {
        ...prev,
        studyTools: exists
          ? prev.studyTools.filter((id) => id !== toolId)
          : [...prev.studyTools, toolId],
      };
    });
  };

  const addedCount = prefs.studyTools.length;

  return (
    <SettingsPage
      title="Study Tools"
      onBack={onBack}
      scrollContainer={scrollContainer}
    >
      <div className="mb-5 px-1">
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Pick which study tools appear in your exam prep toolkit and AI Mentor sessions.{' '}
          <span className="font-medium tabular-nums" style={{ color: 'var(--text)' }}>
            {addedCount} of {STUDY_TOOLS_CATALOG.length} active
          </span>
        </p>
      </div>

      <SettingsGroup label="Available tools" helperText="Changes sync automatically to your study workspace.">
        {STUDY_TOOLS_CATALOG.map((tool) => {
          const active = prefs.studyTools.includes(tool.id);
          return (
            <SettingsToggleRow
              key={tool.id}
              icon={TOOL_ICON_MAP[tool.id]}
              label={tool.name}
              subtitle={tool.description}
              checked={active}
              onChange={() => toggleTool(tool.id)}
            />
          );
        })}
      </SettingsGroup>

      <SettingsGroup label="Quick open">
        <SettingsRow
          icon={<Sigma />}
          label="Open Formula Vault"
          value={prefs.studyTools.includes('formula_sheet') ? 'Pinned' : 'View'}
          onClick={() => onNavigate('/formulas')}
        />
        <SettingsRow
          icon={<FileText />}
          label="Browse Past Papers"
          value={prefs.studyTools.includes('past_papers') ? 'Pinned' : 'View'}
          onClick={() => onNavigate('/material')}
        />
      </SettingsGroup>
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// MEMORY SCREEN
// ─────────────────────────────────────────────────────────────────────────────

const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  weak_topic: 'Weak topic',
  target_test: 'Target test',
  study_level: 'Study level',
  preference: 'Study note',
};

interface MemoryScreenProps {
  prefs: StudentCustomizePrefs;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  scrollContainer: 'window' | 'self';
  detectedWeakTopics?: Array<{ subject: string; topic: string; accuracy: number }>;
}

export const MemoryScreen: React.FC<MemoryScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
  detectedWeakTopics = [],
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StudyMemoryItem | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftCategory, setDraftCategory] = useState<MemoryCategory>('weak_topic');
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const openAdd = () => {
    setEditingItem(null);
    setDraftText('');
    setDraftCategory('weak_topic');
    setEditorOpen(true);
  };

  const openEdit = (item: StudyMemoryItem) => {
    setEditingItem(item);
    setDraftText(item.text);
    setDraftCategory(item.category);
    setEditorOpen(true);
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftText.trim();
    if (!cleaned) return;
    const nowIso = new Date().toISOString();

    onUpdate((prev) => {
      if (editingItem) {
        return {
          ...prev,
          memoryItems: prev.memoryItems.map((m) =>
            m.id === editingItem.id
              ? { ...m, text: cleaned, category: draftCategory, updatedAt: nowIso }
              : m
          ),
        };
      }
      const nextItem: StudyMemoryItem = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: draftCategory,
        text: cleaned,
        source: 'student',
        updatedAt: nowIso,
      };
      return {
        ...prev,
        memoryItems: [nextItem, ...prev.memoryItems],
      };
    });

    setEditorOpen(false);
    setEditingItem(null);
    setDraftText('');
  };

  const handleDeleteItem = (id: string) => {
    onUpdate((prev) => ({
      ...prev,
      memoryItems: prev.memoryItems.filter((m) => m.id !== id),
    }));
  };

  const handleSyncFromProfile = () => {
    const additions: StudyMemoryItem[] = [];
    const existingLower = new Set(prefs.memoryItems.map((m) => m.text.toLowerCase()));
    const nowIso = new Date().toISOString();

    if (prefs.targetTest.primaryTest) {
      const targetText = `Targeting ${prefs.targetTest.primaryTest} (${prefs.targetTest.targetScore}/${prefs.targetTest.maxScore})`;
      if (!existingLower.has(targetText.toLowerCase())) {
        additions.push({
          id: `mem-sync-test-${Date.now()}`,
          category: 'target_test',
          text: targetText,
          source: 'auto',
          updatedAt: nowIso,
        });
      }
    }

    if (prefs.regionBoard.board) {
      const boardText = `Studying under ${prefs.regionBoard.board}${prefs.regionBoard.city ? ` (${prefs.regionBoard.city})` : ''}`;
      if (!existingLower.has(boardText.toLowerCase())) {
        additions.push({
          id: `mem-sync-board-${Date.now()}`,
          category: 'study_level',
          text: boardText,
          source: 'auto',
          updatedAt: nowIso,
        });
      }
    }

    for (const wt of detectedWeakTopics.slice(0, 3)) {
      const text = `Needs practice in ${wt.subject}: ${wt.topic} (${wt.accuracy}% accuracy)`;
      if (!existingLower.has(text.toLowerCase())) {
        additions.push({
          id: `mem-sync-wt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          category: 'weak_topic',
          text,
          source: 'auto',
          updatedAt: nowIso,
        });
      }
    }

    if (additions.length === 0) {
      setSyncNotice('Memory is already up to date with your target test and practice stats.');
    } else {
      onUpdate((prev) => ({
        ...prev,
        memoryItems: [...additions, ...prev.memoryItems],
      }));
      setSyncNotice(`Added ${additions.length} item${additions.length === 1 ? '' : 's'} to Memory.`);
    }
    window.setTimeout(() => setSyncNotice(null), 3200);
  };

  return (
    <SettingsPage
      title="Memory"
      onBack={onBack}
      scrollContainer={scrollContainer}
      rightAction={{
        icon: <Plus className="h-5 w-5" strokeWidth={2} />,
        label: 'Add memory item',
        onClick: openAdd,
      }}
    >
      <SettingsGroup
        label="Study memory"
        helperText="Boardly remembers your weak topics, target test, and study level so practice and AI Mentors stay tailored to you."
      >
        <SettingsToggleRow
          icon={<Brain />}
          label="Use study memory"
          subtitle={prefs.memoryEnabled ? 'Active across mentors and drills' : 'Paused'}
          checked={prefs.memoryEnabled}
          onChange={(val) => onUpdate((prev) => ({ ...prev, memoryEnabled: val }))}
        />
        <SettingsToggleRow
          icon={<Sparkles />}
          label="Auto-remember weak topics"
          subtitle="Save chapters below 70% accuracy after tests"
          checked={prefs.autoCaptureWeakTopics}
          disabled={!prefs.memoryEnabled}
          onChange={(val) => onUpdate((prev) => ({ ...prev, autoCaptureWeakTopics: val }))}
        />
      </SettingsGroup>

      <div className="mb-3 flex items-center justify-between gap-2 px-4">
        <h2 className="text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Saved memories ({prefs.memoryItems.length})
        </h2>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleSyncFromProfile}
            className="text-[13px] font-medium transition-opacity hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            Sync stats
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="text-[13px] font-semibold transition-opacity hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            Add item
          </button>
        </div>
      </div>

      {syncNotice && (
        <p className="mb-3 px-4 text-[13px]" style={{ color: 'var(--accent)' }}>
          {syncNotice}
        </p>
      )}

      {prefs.memoryItems.length === 0 ? (
        <div
          className="mb-6 rounded-[28px] px-5 py-8 text-center"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          <p className="text-[15px] font-medium" style={{ color: 'var(--text)' }}>
            No memories saved yet
          </p>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Add your target exam, study level, or tricky chapters so mentors remember them.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[14px] font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="h-4 w-4" />
            Add memory
          </button>
        </div>
      ) : (
        <div
          className="mb-6 overflow-hidden rounded-[28px]"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          {prefs.memoryItems.map((item, idx) => (
            <div key={item.id} className="relative">
              <div className="flex items-start justify-between gap-3 px-5 py-4">
                <div className="min-w-0 flex-1 text-start">
                  <p className="text-[15px] leading-snug break-words" style={{ color: 'var(--text)' }}>
                    {item.text}
                  </p>
                  <p className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {MEMORY_CATEGORY_LABELS[item.category]} · {item.source === 'auto' ? 'Auto' : 'Added by you'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label="Edit memory"
                    className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(item.id)}
                    aria-label="Delete memory"
                    className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer"
                    style={{ color: 'var(--danger)' }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {idx < prefs.memoryItems.length - 1 && (
                <div
                  aria-hidden="true"
                  className="mx-5 h-px"
                  style={{ backgroundColor: 'var(--border)' }}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {prefs.memoryItems.length > 0 && (
        <SettingsGroup danger>
          <SettingsRow
            icon={<Trash2 />}
            label="Clear all memories"
            tone="danger"
            chevron="none"
            onClick={() => setClearAllOpen(true)}
          />
        </SettingsGroup>
      )}

      <SettingsSheet
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingItem ? 'Edit memory' : 'Add to memory'}
        showCloseButton
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div>
            <label className="mb-2 block text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Category
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((cat) => {
                const selected = draftCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDraftCategory(cat)}
                    className="flex min-h-[44px] items-center justify-center rounded-2xl px-3 text-[14px] font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg)',
                      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                      color: selected ? 'var(--accent)' : 'var(--text)',
                    }}
                  >
                    {MEMORY_CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="customize-memory-text"
              className="mb-2 block text-[13px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              What should Boardly remember?
            </label>
            <textarea
              id="customize-memory-text"
              rows={3}
              maxLength={240}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="e.g. I struggle with Organic Chemistry reaction mechanisms and am preparing for MDCAT 2026."
              className="w-full rounded-2xl px-4 py-3 text-[15px] leading-relaxed outline-none placeholder:text-[var(--placeholder)]"
              style={{
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={!draftText.trim()}
            className="flex min-h-[50px] w-full items-center justify-center rounded-full text-[15px] font-semibold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {editingItem ? 'Save changes' : 'Save to memory'}
          </button>
        </form>
      </SettingsSheet>

      <SettingsConfirmSheet
        open={clearAllOpen}
        onClose={() => setClearAllOpen(false)}
        title="Clear all memories?"
        description="This removes every saved item from Study Memory. Your test history and account data stay untouched."
        confirmLabel="Clear all"
        tone="danger"
        onConfirm={() => {
          onUpdate((prev) => ({ ...prev, memoryItems: [] }));
          setClearAllOpen(false);
        }}
      />
    </SettingsPage>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// MENTOR STYLE SCREEN
// ─────────────────────────────────────────────────────────────────────────────

interface MentorStyleScreenProps {
  prefs: StudentCustomizePrefs;
  onUpdate: (updater: (prev: StudentCustomizePrefs) => StudentCustomizePrefs) => void;
  onBack: () => void;
  scrollContainer: 'window' | 'self';
}

const TONE_OPTIONS: Array<{ value: MentorTone; label: string; desc: string }> = [
  { value: 'friendly', label: 'Friendly', desc: 'Warm, encouraging, easy to follow' },
  { value: 'strict', label: 'Strict', desc: 'Exam-focused, direct, no fluff' },
  { value: 'simple', label: 'Simple', desc: 'Plain words and everyday analogies' },
];

const DEPTH_OPTIONS: Array<{ value: MentorDepth; label: string; desc: string }> = [
  { value: 'short', label: 'Short', desc: 'Quick formula & final answer first' },
  { value: 'step-by-step', label: 'Step-by-step', desc: 'Full derivation and trap breakdown' },
];

const LANGUAGE_OPTIONS: Array<{ value: MentorLanguage; label: string }> = [
  { value: 'english', label: 'English' },
  { value: 'urdu', label: 'Urdu' },
  { value: 'roman-urdu', label: 'Roman Urdu' },
];

const INSTRUCTION_SUGGESTIONS = [
  'Always point out common MDCAT/ECAT MCQ traps.',
  'Give a 1-line memory trick at the end of every answer.',
  'Use SI units and highlight key formulas clearly.',
];

export const MentorStyleScreen: React.FC<MentorStyleScreenProps> = ({
  prefs,
  onUpdate,
  onBack,
  scrollContainer,
}) => {
  const style = prefs.mentorStyle;
  const [savedToast, setSavedToast] = useState(false);

  const patchStyle = (patch: Partial<MentorStylePrefs>) => {
    onUpdate((prev) => ({
      ...prev,
      mentorStyle: {
        ...prev.mentorStyle,
        ...patch,
      },
    }));
  };

  const resetDefaults = () => {
    onUpdate((prev) => ({
      ...prev,
      mentorStyle: { ...DEFAULT_MENTOR_STYLE },
    }));
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  return (
    <SettingsPage
      title="Mentor Style"
      onBack={onBack}
      scrollContainer={scrollContainer}
      rightAction={{
        icon: <RotateCcw className="h-4 w-4" strokeWidth={2} />,
        label: 'Reset to default',
        onClick: resetDefaults,
      }}
    >
      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Tone
        </h2>
        <div
          className="rounded-[28px] p-2 grid grid-cols-3 gap-1.5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          {TONE_OPTIONS.map((opt) => {
            const active = style.tone === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => patchStyle({ tone: opt.value })}
                className="flex min-h-[48px] flex-col items-center justify-center rounded-[22px] px-2 py-2.5 text-center transition-all cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--text)',
                }}
              >
                <span className="text-[14px] font-semibold leading-tight">{opt.label}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 ps-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          {TONE_OPTIONS.find((o) => o.value === style.tone)?.desc}
        </p>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Explanation depth
        </h2>
        <div
          className="rounded-[28px] p-2 grid grid-cols-2 gap-1.5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          {DEPTH_OPTIONS.map((opt) => {
            const active = style.depth === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => patchStyle({ depth: opt.value })}
                className="flex min-h-[48px] flex-col items-center justify-center rounded-[22px] px-3 py-2.5 text-center transition-all cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--text)',
                }}
              >
                <span className="text-[14px] font-semibold leading-tight">{opt.label}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 ps-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          {DEPTH_OPTIONS.find((o) => o.value === style.depth)?.desc}
        </p>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 ps-4 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Mentor language
        </h2>
        <div
          className="rounded-[28px] p-2 grid grid-cols-3 gap-1.5"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = style.language === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => patchStyle({ language: opt.value })}
                className="flex min-h-[46px] items-center justify-center rounded-[22px] px-2 text-[14px] font-semibold transition-all cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--text)',
                }}
              >
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <SettingsGroup label="Formatting">
        <SettingsToggleRow
          icon={<Smile />}
          label="Use emoji"
          subtitle="Include subtle study emojis in explanations"
          checked={style.useEmoji}
          onChange={(val) => patchStyle({ useEmoji: val })}
        />
        <SettingsToggleRow
          icon={<ListChecks />}
          label="Headers & lists"
          subtitle="Break solutions into clean headings and bullet steps"
          checked={style.useHeadersLists}
          onChange={(val) => patchStyle({ useHeadersLists: val })}
        />
      </SettingsGroup>

      <section className="mb-6">
        <div className="mb-2 flex items-center justify-between px-4">
          <label
            htmlFor="customize-mentor-instructions"
            className="text-[14px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            Custom instructions
          </label>
          <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {style.customInstructions.length}/600
          </span>
        </div>

        <div
          className="rounded-[28px] p-4"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <textarea
            id="customize-mentor-instructions"
            rows={4}
            maxLength={600}
            value={style.customInstructions}
            onChange={(e) => patchStyle({ customInstructions: e.target.value })}
            placeholder="Tell AI Mentors how you like to learn — e.g. quiz me with 1 follow-up MCQ after every concept, or explain Physics formulas with real-life examples."
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-[var(--placeholder)]"
            style={{ color: 'var(--text)' }}
          />

          <div className="mt-3 flex flex-wrap gap-2 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            {INSTRUCTION_SUGGESTIONS.map((snippet) => {
              const alreadyAdded = style.customInstructions.includes(snippet);
              return (
                <button
                  key={snippet}
                  type="button"
                  onClick={() => {
                    if (alreadyAdded) return;
                    const sep = style.customInstructions.trim() ? '\n' : '';
                    patchStyle({
                      customInstructions: `${style.customInstructions.trim()}${sep}${snippet}`.slice(0, 600),
                    });
                  }}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-start text-[12px] transition-colors cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    color: alreadyAdded ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {alreadyAdded ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Plus className="h-3.5 w-3.5 shrink-0" />}
                  <span>{snippet}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {savedToast && (
        <div
          className="mb-4 flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-[13px] font-medium"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            color: 'var(--accent)',
          }}
        >
          <Languages className="h-4 w-4" />
          Mentor Style reset to Default
        </div>
      )}

      <div className="px-2">
        <button
          type="button"
          onClick={resetDefaults}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full text-[14px] font-medium transition-colors hover:bg-[var(--settings-row-hover)] cursor-pointer"
          style={{
            border: '1px solid var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <X className="h-4 w-4" />
          Reset Mentor Style to Default
        </button>
      </div>
    </SettingsPage>
  );
};

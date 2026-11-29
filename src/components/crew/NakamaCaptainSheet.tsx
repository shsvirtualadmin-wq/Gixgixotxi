import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CREW_TRACKS, type CrewTrack } from '@/services/boardlyCrewService';

const CLASS_LEVEL_OPTIONS = [
  'Class 9–10 (Matric)',
  'Class 11–12 (FSc / ICS)',
  'O / A Levels',
  'Entry Tests (NET / MDCAT / ECAT)',
  'University',
];

export interface NajamaCaptainApplicationInput {
  displayName: string;
  subjects: string;
  classLevel: string;
  track: CrewTrack;
  pitch: string;
  sampleQuizIdea: string;
}

interface NakamaCaptainSheetProps {
  open: boolean;
  defaultName?: string;
  defaultTrack?: CrewTrack;
  onClose: () => void;
  onSubmit: (params: NajamaCaptainApplicationInput) => Promise<void>;
}

export const NakamaCaptainSheet: React.FC<NakamaCaptainSheetProps> = ({
  open,
  defaultName = '',
  defaultTrack = 'FSC',
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(defaultName);
  const [subjects, setSubjects] = useState('');
  const [classLevel, setClassLevel] = useState(CLASS_LEVEL_OPTIONS[1]);
  const [track, setTrack] = useState<CrewTrack>(defaultTrack);
  const [intro, setIntro] = useState('');
  const [sampleQuizIdea, setSampleQuizIdea] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(defaultName);
      setSubjects('');
      setClassLevel(
        defaultTrack === 'Matric'
          ? CLASS_LEVEL_OPTIONS[0]
          : defaultTrack === 'Entry tests'
          ? CLASS_LEVEL_OPTIONS[3]
          : defaultTrack === 'University'
          ? CLASS_LEVEL_OPTIONS[4]
          : CLASS_LEVEL_OPTIONS[1]
      );
      setTrack(defaultTrack);
      setIntro('');
      setSampleQuizIdea('');
      setError(null);
    }
  }, [open, defaultName, defaultTrack]);

  if (!open) return null;

  const canSubmit =
    name.trim().length >= 2 &&
    subjects.trim().length >= 2 &&
    classLevel.trim().length >= 2 &&
    intro.trim().length >= 10 &&
    intro.trim().length <= 600 &&
    sampleQuizIdea.trim().length >= 10 &&
    !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        displayName: name.trim(),
        subjects: subjects.trim(),
        classLevel: classLevel.trim(),
        track,
        pitch: intro.trim(),
        sampleQuizIdea: sampleQuizIdea.trim(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit application.');
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div
      className="crw-portal crw-ov"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        className="crw-sheet"
        style={{ maxHeight: '90dvh', overflowY: 'auto' }}
        role="dialog"
        aria-modal="true"
        aria-label="Apply as Najama Captain"
        onSubmit={handleSubmit}
      >
        <div className="crw-grab" />
        <h2>Apply as Najama Captain</h2>
        <p className="crw-note" style={{ margin: 0 }}>
          Become a Najama Captain: create live quizzes and earn up to 5000 kobans per month.
          Captains host live quizzes in Grand Line — separate from owning or joining a study crew.
        </p>

        <div className="crw-lb">Full name *</div>
        <input
          type="text"
          className="crw-fi"
          maxLength={80}
          placeholder="Your name"
          aria-label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div className="crw-lb">Subject(s) *</div>
        <input
          type="text"
          className="crw-fi"
          maxLength={140}
          placeholder="e.g. Physics, Mathematics, Biology"
          aria-label="Subjects"
          value={subjects}
          onChange={(e) => setSubjects(e.target.value)}
        />

        <div className="crw-lb">Class level *</div>
        <div className="crw-chs" role="group" aria-label="Class level">
          {CLASS_LEVEL_OPTIONS.map((lvl, idx) => (
            <button
              key={lvl}
              type="button"
              className="crw-ch"
              aria-pressed={classLevel === lvl}
              onClick={() => {
                setClassLevel(lvl);
                setTrack(
                  idx === 0
                    ? 'Matric'
                    : idx === 3
                    ? 'Entry tests'
                    : idx === 4
                    ? 'University'
                    : CREW_TRACKS[1]
                );
              }}
            >
              {lvl}
            </button>
          ))}
        </div>

        <div className="crw-lb">Short intro *</div>
        <textarea
          className="crw-ta"
          maxLength={600}
          placeholder="Tell us about your teaching or quiz-making experience (min 10 characters)"
          aria-label="Short intro"
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
        />
        <div className="crw-cc">{intro.length} / 600</div>

        <div className="crw-lb">Sample quiz idea *</div>
        <textarea
          className="crw-ta"
          maxLength={400}
          placeholder="Describe a live Grand Line quiz you would host (topic, number of MCQs, timer)"
          aria-label="Sample quiz idea"
          value={sampleQuizIdea}
          onChange={(e) => setSampleQuizIdea(e.target.value)}
        />
        <div className="crw-cc">{sampleQuizIdea.length} / 400</div>

        {error ? (
          <p style={{ color: 'var(--crw-red)', fontSize: 13, fontWeight: 600, marginTop: 6 }}>
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          className="crw-pb"
          style={{ width: '100%', marginTop: 14 }}
          disabled={!canSubmit}
        >
          {submitting ? 'Sending application...' : 'Submit Captain Application'}
        </button>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default NakamaCaptainSheet;
